// Project a Web section into terminal cells while retaining the source. Each public call reads its caller's section,
// options, surface or panes once, through one reader of its own (tui-transform-read.js): own data alone, every
// object described once, every read counted, and every built-in taken at load. Budgets, each MAX_STEPS and never
// pooled: the integrity check reads its surface under one and checks it under a second; the projection reads its
// section under one, then runs that check on its own surface, so what it returns passes the check as it is or cloned.
// Past a budget or MAX_DEPTH the projection and the focus order throw a RangeError with code read-steps or
// read-depth, and the integrity check returns that one finding.
import {
  at, cellArea, compareStart, focusOrder, intersectsColumns, MIN_PANE_COLS, regionOf, validArea,
} from './tui-transform-cells.js';
import { describe } from './tui-transform-node.js';
import { wrapTitle } from './tui-title.js';
import {
  apply, charge, copy, fail, field, hasOwn, isArray, isInteger, isRecord, isSafeInteger, items, keysOf, max, push,
  put, reader, remove, sameData, SKIP, stopThrown, stopWords, trimmed, within,
} from './tui-transform-read.js';

export { computeTuiFocusOrder } from './tui-transform-cells.js';

/** @import { Reads } from './tui-transform-read.js' */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/types.js').PlaceLayout} PlaceLayout */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {{ type: 'section', id: string, layout?: PlaceLayout, [key: string]: unknown }} SectionData */
/** @typedef {SectionData & { blocks: Block[] }} WebSection */
/** @typedef {{ cols?: number, frame?: string, readOnly?: boolean }} Options */
/** @typedef {{ id: string, area: Area }} Region */
/** @typedef {Region & ReturnType<typeof describe> & { type: string, block: Block, titleLines: string[] }} TuiNode */

const MIN_COLS = 40;

/** @param {unknown} n @returns {n is number} */
const validCols = (n) => typeof n === 'number' && isInteger(n) && isSafeInteger(n + 1) && n >= MIN_COLS;
/** @param {unknown} section */
const framesOf = (section) => field(field(section, 'layout'), 'frames');
/** @param {unknown} frame @param {unknown} id */
const placeFor = (frame, id) => typeof id === 'string' ? field(field(frame, 'places'), id) : undefined;

/** The frame to project: the requested one when it has places of its own, else the reference frame.
 * @param {Reads} reads @param {unknown} section @param {unknown} requested @returns {string | null} */
function sourceFrame(reads, section, requested) {
  const frames = field(field(section, 'layout'), 'mode') === 'place' ? framesOf(section) : undefined;
  if (!isRecord(frames)) return null;
  const names = apply(keysOf, undefined, [frames]);
  charge(reads, names.length + 1);
  /** @type {string | null} */ let ref = null;
  for (let i = 0; i < names.length && ref === null; i += 1) if (field(frames[names[i]], 'ref') === true) ref = names[i];
  if (typeof requested === 'string' && requested && apply(hasOwn, undefined, [frames, requested])
    && isRecord(field(frames[requested], 'places'))) return requested;
  // A derived Web frame has no places of its own. Project the reference tracks directly into cells.
  return ref;
}

/**
 * Use the model's one-based, end-exclusive grid lines, with one terminal cell per projected track.
 * Pass the Web blocks with their current values, including any resolved Document Field content.
 * @param {WebSection} section @param {Options} [options]
 */
export function transformWebToTui(section, options) {
  const reads = reader();
  const surface = within(reads, () => project(reads, section, options), stopThrown);
  // The finished surface is checked as verifyTuiSurfaceIntegrity checks it, under the same two budgets, so a surface
  // this returns never stops that check: one it would stop throws here instead, with that stop's code.
  const check = reader();
  within(check, () => verify(check, surface), stopThrown);
  return surface;
}

/** @param {Reads} reads @param {unknown} section @param {unknown} options */
function project(reads, section, options) {
  // A callable, a list or unreadable options are no options; an accessor is no value.
  const opts = copy(reads, options), wanted = field(opts, 'cols'), lock = field(opts, 'readOnly');
  const cols = wanted === undefined ? 80 : wanted, readOnly = lock === undefined ? false : lock;
  if (!validCols(cols)) fail('range', 'terminal cols must be an integer >= 40');
  // One copy of the section's own data: a getter runs never, and a proxy is read once.
  const source = /** @type {SectionData} */ (copy(reads, section));
  if (/** @type {unknown} */ (source) === SKIP || source === null) fail('type', 'terminal section must be readable');
  const blocks = items(reads, field(source, 'blocks'), 0);
  /** @type {string[]} */ const order = [];
  /** @type {Record<string, true>} */ const seen = { __proto__: null };
  for (let i = 0; i < blocks.length; i += 1) {
    const id = field(blocks[i], 'id');
    if (typeof id !== 'string' || !trimmed(id) || apply(hasOwn, undefined, [seen, id]))
      fail('type', 'terminal blocks need unique, non-empty ids');
    put(seen, id, true);
    push(order, id);
  }
  if (typeof source === 'object') apply(remove, undefined, [source, 'blocks']);
  const frame = sourceFrame(reads, source, field(opts, 'frame'));
  const web = frame === null ? undefined : field(framesOf(source), frame);
  // As before, truthy options readOnly locks the surface and is kept as given.
  const locked = /** @type {boolean} */ (readOnly || field(source, 'readOnly') === true);
  /** @type {TuiNode[]} */ const nodes = [];
  let bottom = 1, floor = 1;
  for (let b = 0; b < blocks.length; b += 1) {
    const block = /** @type {Block} */ (blocks[b]), place = placeFor(web, order[b]);
    const meta = describe(reads, block, field(place, 'focal'), locked);
    const fit = cellArea(reads, field(place, 'area'), field(web, 'cols'), cols), area = fit && fit.cell;
    if (area) {
      const prev = nodes.length ? nodes[nodes.length - 1].area : undefined;
      area[0] = max(area[0], floor);
      if (prev && compareStart(area, prev) <= 0) area[0] = prev[0] + 1;
      charge(reads, nodes.length + 1);
      for (let n = 0; n < nodes.length; n += 1) {
        if (intersectsColumns(area, nodes[n].area)) area[0] = max(area[0], nodes[n].area[2]);
      }
    }
    /** @type {Area} */ const box = area ?? [bottom, 1, bottom + 1, cols + 1];
    const titleLines = wrapTitle(meta.title, box[3] - box[1]);
    box[2] = box[0] + max(fit ? fit.rows : 1, titleLines.length);
    if (!isSafeInteger(box[2])) fail('range', 'terminal rows exceed the grid line range');
    bottom = max(bottom, box[2]);
    if (!area) floor = bottom;
    push(nodes, { id: order[b], type: field(block, 'type'), block, area: box, ...meta, titleLines });
  }
  /** @type {{ id: unknown, start: unknown[] }[]} */ const regions = [];
  for (let n = 0; n < nodes.length; n += 1) push(regions, regionOf(nodes[n]));
  return { surface: /** @type {const} */ ('tui'), cols, rows: bottom - 1, frame, readOnly: locked, source,
    readingOrder: order, nodes, focusOrder: /** @type {string[]} */ (focusOrder(reads, regions)) };
}

/**
 * Verify bounds, pane separation, reading order and metadata.
 * @param {ReturnType<typeof transformWebToTui>} surface @returns {Finding[]}
 */
export function verifyTuiSurfaceIntegrity(surface) {
  const reads = reader();
  return within(reads, () => verify(reads, surface),
    (stopped) => [{ code: stopped.stop, path: '', message: stopWords(stopped) }]);
}

/** @param {Reads} reads @param {unknown} surface @returns {Finding[]} */
function verify(reads, surface) {
  // Read as transformWebToTui reads a section: one copy of its own data.
  const ir = copy(reads, surface), nodes = field(ir, 'nodes'), cols = field(ir, 'cols'), source = field(ir, 'source');
  // Reading the surface and checking it have a budget each: the check starts at zero steps, and what the read left
  // unused does not carry over. MAX_DEPTH holds in both.
  reads.steps = 0;
  const readOnly = field(ir, 'readOnly'), frame = field(ir, 'frame');
  if (field(ir, 'surface') !== 'tui' || !validCols(cols) || !apply(isArray, undefined, [nodes]) || !source
    || typeof readOnly !== 'boolean') {
    return [{ code: 'surface', path: '', message: 'expected a terminal surface with a source and integer columns' }];
  }
  /** @type {Finding[]} */ const findings = [];
  const add = (/** @type {string} */ code, /** @type {string} */ path, /** @type {string} */ message) =>
    push(findings, { code, path, message });
  if (frame !== sourceFrame(reads, source, frame)) add('frame', 'frame', 'expected a source frame');
  const web = typeof frame === 'string' ? field(framesOf(source), frame) : undefined;
  /** @type {Record<string, true>} */ const seen = { __proto__: null };
  /** @type {string[]} */ const ids = [];
  /** @type {{ id: string, area: Area }[]} */ const placed = [];
  const list = /** @type {unknown[]} */ (nodes);
  charge(reads, list.length + 1, 1);
  for (let index = 0; index < list.length; index += 1) {
    const path = `nodes[${index}]`, node = at(list, index), block = field(node, 'block'), id = field(node, 'id');
    if (!block || typeof id !== 'string' || !trimmed(id) || apply(hasOwn, undefined, [seen, id])
      || id !== field(block, 'id') || field(node, 'type') !== field(block, 'type')) {
      add('block', path, 'each pane needs a unique id and its source block');
      continue;
    }
    put(seen, id, true);
    push(ids, id);
    const expected = describe(reads, block, field(placeFor(web, id), 'focal'), readOnly === true);
    const keys = apply(keysOf, undefined, [expected]);
    const want = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (expected));
    charge(reads, keys.length + 1);
    for (let k = 0; k < keys.length; k += 1) {
      const key = keys[k];
      if (!sameData(reads, field(node, key), want[key])) {
        add('metadata', `${path}.${key}`, 'does not match the source block');
      }
    }
    const area = validArea(reads, field(node, 'area'), cols);
    if (area === null || area[3] - area[1] < MIN_PANE_COLS) {
      add('area', `${path}.area`, 'pane bounds must fit the terminal and its minimum pane width');
      continue;
    }
    const lines = wrapTitle(expected.title, area[3] - area[1]);
    if (lines.length > area[2] - area[0] || !sameData(reads, lines, field(node, 'titleLines'))) {
      add('title', `${path}.titleLines`, 'the pane must fit the complete wrapped title');
    }
    charge(reads, placed.length + 1);
    let overlap = false;
    for (let p = 0; p < placed.length && !overlap; p += 1) {
      const prior = placed[p].area;
      overlap = intersectsColumns(prior, area) && prior[0] < area[2] && area[0] < prior[2];
    }
    if (overlap) add('overlap', `${path}.area`, 'panes cannot share cells');
    push(placed, { id, area });
  }
  let extent = 0;
  for (let p = 0; p < placed.length; p += 1) extent = max(extent, placed[p].area[2] - 1);
  if (field(ir, 'rows') !== extent) add('rows', 'rows', 'expected the last occupied cell row');
  /** @type {{ id: unknown, start: unknown[] }[]} */ const regions = [];
  for (let p = 0; p < placed.length; p += 1) push(regions, regionOf(placed[p]));
  const visual = focusOrder(reads, regions), reading = field(ir, 'readingOrder');
  if (!sameData(reads, reading, ids) || !sameData(reads, reading, visual))
    add('reading-order', 'readingOrder', 'source and visual reading order must agree');
  if (!sameData(reads, field(ir, 'focusOrder'), visual)) {
    add('focus-order', 'focusOrder', 'Tab order must follow the panes');
  }
  return findings;
}
