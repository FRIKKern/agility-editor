import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS, TIER1_SURFACES } from '../model/surface-id.js';
import { readingOrder } from './derive.js';
import { computeSurfaceGrid } from './surface-grid.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {import('../model/types.js').Area} Edges Zero-based [top, left, bottom, right]. */
/** @typedef {{ id: string, x: number, y: number, width: number, height: number }} Box */
/** @typedef {{ width?: number, height?: number | null, boxes?: readonly Readonly<Box>[] }} SurfaceOptions */
/** @typedef {{ surfaces?: Readonly<Partial<Record<SurfaceInput, Readonly<SurfaceOptions>>>> }} Options */
/** @typedef {{ id: string, fields: readonly string[] }} Block */
/** @typedef {import('../model/types.js').Finding & { surface: Surface, blockIds: readonly string[],
 *   phase: 'input' | 'snap' | 'projection' }} AlignmentFinding */

const PIXELS_PER_ROW = 48;
const MAX = Number.MAX_SAFE_INTEGER;
const { freeze, getOwnPropertyDescriptor: descriptor } = Object;

/** @param {unknown} value @param {string} path */
function record(value, path) {
  if (!isDataRecord(value) || Array.isArray(value)) throw new TypeError(`${path} must be a plain data record`);
  return value;
}

/** @param {object} value @param {PropertyKey} key @returns {unknown} */
function own(value, key) {
  const entry = descriptor(value, key);
  if (entry && !Object.hasOwn(entry, 'value')) throw new TypeError(`${String(key)} must be a data property`);
  return entry?.value;
}

/** @param {unknown} value @param {string} path @returns {unknown[]} */
function list(value, path) {
  const message = `${path} must be a dense standard array`;
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError(message);
  const length = /** @type {number} */ (own(value, 'length'));
  if (length && (!Object.hasOwn(value, 0) || !Object.hasOwn(value, length - 1))) throw new TypeError(message);
  // Count actual keys before processing slots.
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys[length] !== 'length') throw new TypeError(message);
  keys.pop();
  return keys.map((key, i) => {
    if (key !== String(i)) throw new TypeError(message);
    return own(value, key);
  });
}

/** @param {unknown} value @param {string} path */
function number(value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX) {
    throw new RangeError(`${path} must be a finite, safe coordinate`);
  }
  return value === 0 ? 0 : value;
}

/** @param {unknown} value @returns {Block[]} */
function authoredBlocks(value) {
  const state = record(value, 'docState');
  const section = own(state, 'section');
  const blocks = list(own(section === undefined ? state : record(section, 'section'), 'blocks'), 'blocks');
  if (!blocks.length) throw new TypeError('blocks must contain at least one authored block');
  const ids = new Set();
  return blocks.map((value) => {
    const block = record(value, 'block'), id = own(block, 'id');
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new TypeError('blocks need unique, nonempty IDs');
    ids.add(id);
    const binding = own(block, 'binding'), intent = own(block, 'intent'), slots = own(block, 'slots');
    const refs = [own(block, 'boundFieldRefs'), intent === undefined ? undefined
      : own(record(intent, 'intent'), 'boundFieldRefs')].flatMap((refs) =>
      refs === undefined ? [] : list(refs, 'boundFieldRefs'));
    const readBinding = (value) => { if (value !== undefined) refs.push(own(record(value, 'binding'), 'field')); };
    readBinding(binding);
    if (slots !== undefined) {
      const entries = record(slots, 'slots');
      for (const key of Reflect.ownKeys(entries)) readBinding(own(record(own(entries, key), 'slot'), 'binding'));
    }
    const fields = refs.map((ref) => {
      const parts = fieldPath(ref);
      if (!parts) throw new TypeError('a binding needs a safe field path');
      return parts.join('.');
    });
    return { id, fields: freeze([...new Set(fields)].sort()) };
  });
}

/** @param {unknown} options */
function surfaceOptions(options) {
  const input = own(record(options, 'options'), 'surfaces');
  /** @type {Map<Surface, Record<string, unknown>>} */ const result = new Map();
  if (input === undefined) return result;
  const surfaces = record(input, 'surfaces');
  if (Object.hasOwn(surfaces, 'email') && Object.hasOwn(surfaces, 'mail')) {
    throw new TypeError('surfaces cannot contain both email and mail');
  }
  for (const key of Reflect.ownKeys(surfaces)) {
    const id = normalizeSurfaceId(key);
    result.set(id, record(own(surfaces, key), id));
  }
  return result;
}

/** @param {unknown} value @param {Block[]} blocks @returns {Edges[]} */
function measuredEdges(value, blocks) {
  const boxes = list(value, 'boxes');
  const index = new Map(blocks.map(({ id }, i) => [id, i]));
  if (boxes.length !== index.size) throw new TypeError('boxes must cover every authored sibling');
  /** @type {Edges[]} */ const ordered = [];
  for (const value of boxes) {
    const box = record(value, 'box'), id = own(box, 'id');
    const i = typeof id === 'string' ? index.get(id) : undefined;
    if (i === undefined || Object.hasOwn(ordered, i)) throw new TypeError('boxes need unique authored block IDs');
    const x = number(own(box, 'x'), 'box.x'), y = number(own(box, 'y'), 'box.y');
    const right = number(x + number(own(box, 'width'), 'box.width'), 'box right edge');
    const bottom = number(y + number(own(box, 'height'), 'box.height'), 'box bottom edge');
    if (right <= x || bottom <= y) throw new RangeError('box needs positive extents');
    ordered[i] = [y, x, bottom, right];
  }
  return ordered;
}

/** @param {Edges[]} edges @param {number} [width] @returns {Edges[]} */
function stack(edges, width) {
  let y = 0;
  return edges.map(([top, left, bottom, right]) => {
    const start = y;
    y = number(y + (bottom - top), 'stack bottom edge');
    return width === undefined ? [start, left, y, right] : [start, 0, y, width];
  });
}

/** @param {Edges} edges @param {number} width @param {number} cols @returns {Edges} */
function snap([top, left, bottom, right], width, cols) {
  const track = (x) => Math.round(Math.min(width, Math.max(0, x)) / width * cols);
  const start = Math.min(cols - 1, track(left));
  const end = Math.max(start + 1, track(right));
  const edge = (track) => width === cols ? track : width * (track / cols);
  const y = Math.min(MAX - 1, Math.max(0, Math.round(top)));
  return [y, edge(start), Math.max(y + 1, Math.round(bottom)), edge(end)];
}

/** @param {Edges[]} edges @param {Block[]} blocks @param {number} width @param {number | null} height
 * @param {(code: string, message: string, ...ids: string[]) => void} report */
function audit(edges, blocks, width, height, report) {
  const bandInput = edges.map((area, i) => /** @type {[string, Edges]} */ ([blocks[i].id, area]));
  const byTop = bandInput.slice().sort(([, a], [, b]) => a[0] - b[0]);
  let crossed = false;
  for (const [i, [id, [top, left, bottom, right]]] of byTop.entries()) {
    if (top < 0 || left < 0 || right > width || (height !== null && bottom > height)) {
      report('out-of-bounds', 'Box exceeds the frame bounds', id);
    }
    for (let j = i + 1; j < byTop.length && byTop[j][1][0] < bottom; j++) {
      const [other, [, start, , end]] = byTop[j];
      if (start < right && left < end) {
        report('sibling-overlap', 'Sibling boxes overlap', id, other);
        crossed = true;
      }
    }
  }
  const rank = new Map(blocks.map(({ id }, i) => [id, i]));
  let latest = -1;
  for (const [id] of readingOrder(byTop)) {
    const i = rank.get(id);
    if (i < latest) {
      report('reading-order-inversion', 'Visual order reverses authored sibling order', id, blocks[latest].id);
      crossed = true;
    }
    latest = Math.max(latest, i);
  }
  return crossed;
}

/** Solve one authored sibling list (`docState.blocks` or `docState.section.blocks`). Optional surface boxes are
 * measured in sheet-local pixels or TUI cells. Unmeasured surfaces project from Web, with 48 pixels per TUI row.
 * Email uses one column. Web and TUI retain snapped positions until an overlap or inversion requires restacking.
 * Findings include the phase. Invalid data throws.
 * @param {unknown} docState @param {Readonly<Options>} [options] */
export function solveSpineAlignment(docState, options = {}) {
  const blocks = authoredBlocks(docState), settings = surfaceOptions(options);
  const canonical = freeze(blocks.map(({ id }) => id));
  /** @type {Readonly<AlignmentFinding>[]} */ const findings = [];
  /** @type {{ width: number, edges: Edges[] } | undefined} */ let web;
  const entries = TIER1_SURFACE_IDS.map((surface) => {
    const config = settings.get(surface) ?? {}, columns = surface === 'tui';
    const requested = own(config, 'width'), limit = own(config, 'height'), boxes = own(config, 'boxes');
    const width = requested === undefined ? (columns ? 80 : TIER1_SURFACES[surface].viewports[0].width)
      : number(requested, 'surface width');
    const height = limit == null ? null : number(limit, 'surface height');
    if (width <= 0 || (columns && width !== 80 && width !== 120)) throw new RangeError('invalid surface width');
    const grid = computeSurfaceGrid({ surface: TIER1_SURFACES[surface].legacyId, width, height: height ?? 1 });
    const sheet = (grid.sheet ?? grid.safeArea).width, { cols } = grid;
    if (sheet < Number.MIN_VALUE * cols) throw new RangeError('surface tracks need positive widths');
    /** @param {AlignmentFinding['phase']} phase */
    const at = (phase) => (code, message, ...ids) => findings.push(freeze({
      code, message, path: `surfaces.${surface}.boxes`, surface, phase, blockIds: freeze(ids),
    }));
    const measured = boxes === undefined ? undefined : measuredEdges(boxes, blocks);
    if (measured) audit(measured, blocks, sheet, height, at('input'));
    /** @type {Edges[]} */
    const seed = measured ?? (web === undefined ? blocks.map((_, i) => [i * PIXELS_PER_ROW, 0,
      (i + 1) * PIXELS_PER_ROW, sheet]) : surface === 'email' ? stack(web.edges, sheet)
      : web.edges.map(([y, x, bottom, right]) =>
        [y / PIXELS_PER_ROW, (x / web.width) * sheet, bottom / PIXELS_PER_ROW, (right / web.width) * sheet]));
    let aligned = seed.map((box) => snap(box, sheet, cols));
    if (audit(aligned, blocks, sheet, height, at('snap'))) {
      aligned = stack(aligned);
      audit(aligned, blocks, sheet, height, at('projection'));
    }
    if (surface === 'web') web = { width: sheet, edges: aligned };
    const projected = aligned.map(([y, x, bottom, right], i) => freeze({
      ...blocks[i], x, y, width: right - x, height: bottom - y,
    }));
    const frame = freeze({ surface, width: sheet, viewportWidth: width, height, cols, unit: grid.unit,
      readingOrder: canonical, boxes: freeze(projected) });
    return /** @type {const} */ ([surface, frame]);
  });
  const frames = freeze(/** @type {Record<Surface, typeof entries[number][1]>} */ (Object.fromEntries(entries)));
  return freeze({ ok: findings.length === 0, readingOrder: canonical, frames, findings: freeze(findings) });
}

/** Audit measurements and alignment. @param {unknown} docState
 * @param {Readonly<Options>} [options] */
export function verifyReadingOrderAlignment(docState, options) {
  const { ok, readingOrder, findings } = solveSpineAlignment(docState, options);
  return freeze({ ok, readingOrder, findings });
}

/** Return frames by canonical surface ID. @param {unknown} docState
 * @param {Readonly<Options>} [options] */
export function projectAlignedSurfaceFrames(docState, options) {
  return solveSpineAlignment(docState, options).frames;
}
