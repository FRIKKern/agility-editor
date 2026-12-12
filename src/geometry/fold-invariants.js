import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS, toLegacySurfaceId } from '../model/surface-id.js';
import { computeSurfaceGrid } from './surface-grid.js';

/** @import {Tier1SurfaceId, SurfaceIdInput} from '../model/surface-id.js' */
/** @typedef {Omit<import('./fold-budget.js').FoldBlock, 'type'> & {clipped?: boolean}} Box */
/** @typedef {{layouts?: Partial<Record<SurfaceIdInput, Record<number, readonly Box[]>>>, width?: number}} Options */
/** @typedef {'headline' | 'cta'} Role */

const PREVIEWS = { web: [[1280, 720], [375, 667]], email: [[600, 480]], tui: [[80, 24], [120, 40]] };
const ROLES = /** @type {const} */ (['headline', 'cta']);
const ACTIONS = new Set(['action', 'button', 'link', 'cta']);
const text = (value) => typeof value === 'string' && /[^\s\p{C}]/u.test(value);
const { freeze, hasOwn, getOwnPropertyDescriptor } = Object;
const empty = freeze({});

function record(value) {
  if (Array.isArray(value) || !isDataRecord(value)) throw new TypeError('expected a plain record');
  return value;
}

function own(value, key) {
  const entry = value && getOwnPropertyDescriptor(value, key);
  if (entry && !hasOwn(entry, 'value')) throw new TypeError('expected a data property');
  return entry?.value;
}

// Check density before copying.
function list(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError('standard array');
  const length = own(value, 'length');
  const sparse = () => new TypeError('expected a dense array');
  if (length && (!hasOwn(value, 0) || !hasOwn(value, length - 1))) throw sparse();
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length') throw sparse();
  return keys.map((key, index) => {
    if (key !== String(index)) throw sparse();
    return own(value, key);
  });
}

function optional(input, key, fallback = empty) {
  const value = own(input, key);
  return record(value === undefined ? fallback : value);
}

function surfaceMap(input) {
  const entries = new Map();
  if (hasOwn(input, 'mail') && hasOwn(input, 'email')) throw new TypeError('Both mail and email');
  for (const key of Reflect.ownKeys(input)) entries.set(normalizeSurfaceId(key), own(input, key));
  return entries;
}

function flag(input, key) {
  const value = own(input, key);
  if (value !== undefined && typeof value !== 'boolean') throw new TypeError('expected a boolean flag');
  return value;
}

function bound(binding, fields) {
  if (binding === undefined) return;
  const data = record(binding), parts = fieldPath(own(data, 'field'));
  if (!parts) throw new TypeError('invalid field path');
  const live = parts.reduce((node, key) => node == null ? undefined : own(record(node), key), fields);
  const value = live ?? own(data, 'fallback');
  if (value != null && typeof value !== 'string') throw new TypeError('invalid primary field value');
  return value;
}

function hasCopy(block, role, fields) {
  const slots = optional(block, 'slots');
  const authored = role === 'headline' ? own(slots, 'title') ?? own(block, 'title')
    : own(slots, 'action') ?? own(slots, 'cta') ?? own(block, 'action');
  const slot = authored === undefined || typeof authored === 'string' ? empty : record(authored);
  const live = bound(own(slot, 'binding') ?? own(block, 'binding'), fields);
  const value = typeof authored === 'string' ? authored : own(slot, 'value');
  const copy = role === 'headline' ? live ?? value ?? own(block, 'heading') ?? own(block, 'text')
    : own(slot, 'label') ?? own(block, 'label') ?? own(block, 'text') ?? live ?? value;
  return text(copy ?? own(block, 'content'));
}

function readBlocks(source, fields) {
  const blocks = new Map();
  if (source !== undefined) visit(own(record(source), 'blocks'), null, 0);
  return blocks;

  function visit(input, parent, depth) {
    if (depth > 128) throw new RangeError('blocks are nested too deeply');
    for (const item of list(input)) {
      const block = record(item), id = own(block, 'id'), type = own(block, 'type');
      if (!text(id) || !text(type) || blocks.has(id)) throw new TypeError('invalid or duplicate block');
      const intent = optional(block, 'intent'), role = own(intent, 'role') ?? own(block, 'role');
      const level = own(block, 'level'), primary = flag(block, 'primary');
      const priority = own(intent, 'priority') ?? 0, emphasis = own(intent, 'emphasis') ?? own(block, 'priority');
      if (!Number.isSafeInteger(priority) || priority < 0) throw new RangeError('invalid priority');
      if (level !== undefined && ![1, 2, 3, 4, 5, 6].includes(level)) throw new RangeError('invalid level');
      /** @type {Role | null} */
      const semantic = role === 'headline' || type === 'heading' || type === 'hero' ? 'headline'
        : role === 'cta' || ACTIONS.has(type) ? 'cta' : null;
      let preference = level === 1 || type === 'hero' ? 2 : 1;
      if (primary === true || emphasis === 'primary' || role === semantic) preference = 3;
      if (primary === false || emphasis === 'secondary' || emphasis === 'tertiary') preference = 0;
      blocks.set(id, { id, parent, role: semantic, priority, preference,
        copy: semantic && hasCopy(block, semantic, fields) });
      const children = own(block, 'blocks');
      if (children !== undefined) visit(children, id, depth + 1);
    }
  }
}

const intersect = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
const hasArea = (e, epsilon = 0) => e.right - e.left > epsilon && e.bottom - e.top > epsilon;
const edges = ({ x, y, width, height }) => ({ left: x, top: y, right: x + width, bottom: y + height });
const quote = (id) => JSON.stringify(id).replace(/[^ -~]/gu, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);

function readBox(input, cells) {
  const data = record(input);
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((key) => own(data, key));
  const valid = cells ? Number.isSafeInteger : Number.isFinite;
  if (![x, y, width, height].every(valid) || !valid(x + width) || !valid(y + height) || width < 0 || height < 0) {
    throw new RangeError('invalid box bounds');
  }
  return { ...edges({ x, y, width, height }), id: own(data, 'id'), visible: flag(data, 'visible'),
    clipped: flag(data, 'clipped'), interactive: flag(data, 'interactive') };
}

function measure(measurements, frame, blocks, cells) {
  const boxes = new Map(), visible = new Map(), frames = new Map([[null, edges(frame)]]);
  for (const entry of list(measurements)) {
    const box = readBox(entry, cells);
    if (!blocks.has(box.id) || boxes.has(box.id)) throw new TypeError('unknown or duplicate box ID');
    boxes.set(box.id, box);
  }
  const epsilon = cells ? 0 : 1e-7;
  for (const { id, parent } of blocks.values()) {
    const container = frames.get(parent), box = boxes.get(id);
    const clip = container && box && box.visible !== false ? intersect(container, box) : null;
    frames.set(id, box ? clip : container);
    if (!clip || !hasArea(clip)) continue;
    const full = !box.clipped && Object.keys(clip).every((edge) => Math.abs(clip[edge] - box[edge]) <= epsilon);
    visible.set(id, { clip, full, interactive: box.interactive });
  }
  return visible;
}

function context(state, options) {
  const doc = optional(record(state), 'doc');
  return { surfaces: surfaceMap(record(own(state, 'surfaces'))),
    layouts: surfaceMap(optional(record(options), 'layouts')), fields: optional(doc, 'fields', doc) };
}

/** @param {Tier1SurfaceId} surface */
function inspect(input, surface, violations, previews = PREVIEWS[surface]) {
  const blocks = readBlocks(input.surfaces.get(surface), input.fields);
  const layouts = input.layouts.has(surface) ? record(input.layouts.get(surface)) : empty;
  const candidates = ROLES.map((role) => {
    const eligible = [...blocks.values()].filter((b) => b.role === role && b.preference > 0);
    const explicit = eligible.filter((b) => b.preference === 3);
    const preferred = eligible.find((b) => b.preference === 2) ?? eligible[0];
    return explicit.length || !preferred ? explicit : [preferred];
  });
  const primary = new Set(candidates.flat().map(({ id }) => id));
  const score = (id) => primary.has(id) ? ROLES.indexOf(blocks.get(id).role) : ROLES.length;
  const cells = surface === 'tui';
  return previews.map(([width, height]) => {
    const { safeArea, sheet } = computeSurfaceGrid({ surface: toLegacySurfaceId(surface), width, height,
      insets: { bottom: Number(cells) } });
    const firstScreen = freeze(sheet ?? safeArea), measured = hasOwn(layouts, width);
    const visible = measured ? measure(own(layouts, width), firstScreen, blocks, cells) : new Map();
    const shown = [...visible];
    const add = (code, role = null, blockId = null, siblingId = null) => {
      const ids = [blockId, siblingId].filter(Boolean).map(quote);
      const message = [`${surface} ${width}x${height}`, code, role, ...ids].filter(Boolean).join(' ');
      violations.push(freeze({ surface, width, height, code, role, blockId, siblingId, message }));
    };
    if (!measured) add('missing-layout');
    for (const [i, role] of ROLES.entries()) {
      if (!candidates[i].length) add('missing-primary', role);
      for (const { id, parent, copy } of candidates[i]) {
        if (!copy) add('missing-copy', role, id);
        if (!measured) continue;
        const view = visible.get(id);
        if (!view) { add('outside-fold', role, id); continue; }
        if (!view.full) add('clipped-primary', role, id);
        if (role === 'cta' && view.interactive === false) add('unreachable-primary', role, id);
        const peer = shown.find(([other, { clip }]) => other !== id && blocks.get(other).parent === parent
          && hasArea(intersect(view.clip, clip), cells ? 0 : 1e-7));
        if (peer) add('sibling-overlap', role, id, peer[0]);
      }
    }
    const ranking = shown.sort(([a, av], [b, bv]) => score(a) - score(b)
      || blocks.get(b).priority - blocks.get(a).priority || av.clip.top - bv.clip.top || av.clip.left - bv.clip.left)
      .map(([id, view]) => freeze({ id, role: primary.has(id) ? blocks.get(id).role : null,
        priority: blocks.get(id).priority, visibility: view.full ? 'full' : 'clipped' }));
    return freeze({ surface, width, height, firstScreen, ranking: freeze(ranking) });
  });
}

/** Compare `docState.surfaces[surface].blocks` against `options.layouts[surface][width]`.
 * Use viewport-relative content or hit bounds. TUI reserves its status row.
 * @param {unknown} docState @param {Options} [options] */
export function checkSpineFoldInvariants(docState, options = {}) {
  const input = context(docState, options), violations = [];
  const viewports = TIER1_SURFACE_IDS.flatMap((surface) => inspect(input, surface, violations));
  return freeze({ ok: !violations.length, viewports: freeze(viewports), violations: freeze(violations) });
}

/** Rank by primary role, intent priority, clipped position, then authored order.
 * @param {unknown} docState @param {SurfaceIdInput} surfaceId @param {Options} [options] */
export function rankAboveFoldBlocks(docState, surfaceId, options = {}) {
  const surface = normalizeSurfaceId(surfaceId), width = own(record(options), 'width');
  const preview = width === undefined ? PREVIEWS[surface][0] : PREVIEWS[surface].find(([w]) => w === width);
  if (!preview) throw new RangeError('unknown ranking preview width');
  return inspect(context(docState, options), surface, [], [preview])[0].ranking;
}

export function summarizeFoldViolations(verdict) {
  return list(own(record(verdict), 'violations')).map((entry) => {
    const message = own(record(entry), 'message');
    if (!text(message) || /[\p{C}\u2028\u2029]/u.test(message)) throw new TypeError('invalid violation message');
    return message;
  }).join('\n') || 'No fold violations.';
}
