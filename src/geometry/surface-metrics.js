import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS, toLegacySurfaceId } from '../model/surface-id.js';
import { evaluateFoldBudget, TIER1_FOLD_VIEWPORTS } from './fold-budget.js';
import { measureTextBlock } from './text-fit.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('./fold-budget.js').FoldBlock} FoldBlock */
/** @typedef {import('../model/types.js').Finding & {surface: Surface, blockId?: string}} Finding */

const EMAIL_WIDTH = 600;
const TUI_WIDTHS = [80, 120];
const MAX_BLOCKS = 4096;
const RATIOS = /** @type {const} */ (['columnOccupancy', 'foldUtilization', 'textDensity']);

/** @param {unknown} value @param {string} path */
function record(value, path) {
  if (Array.isArray(value) || !isDataRecord(value)) throw new TypeError(`${path} must be a plain object`);
  return value;
}

/** @param {object} object @param {string | number | symbol} key @param {unknown} [fallback] @returns {unknown} */
function own(object, key, fallback) {
  const slot = Object.getOwnPropertyDescriptor(object, key);
  if (!slot) return fallback;
  if (!Object.hasOwn(slot, 'value')) throw new TypeError(`${String(key)} must be an own data property`);
  return slot.value === undefined ? fallback : slot.value;
}

/** @param {unknown} value @param {string} key @param {boolean} [cells] @param {number} [min] */
function size(value, key, cells = false, min = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > Number.MAX_SAFE_INTEGER
    || (cells && !Number.isSafeInteger(value))) throw new RangeError(`invalid ${key}`);
  return value === 0 ? 0 : value;
}

/** @param {unknown} value @param {string} key */
function ratio(value, key) {
  const n = size(value, key);
  if (n > 1) throw new RangeError(`${key} must be within 0 and 1`);
  return n;
}

/** @param {unknown} input @param {string} path */
function surfaceMap(input, path) {
  const obj = record(input, path);
  /** @type {Map<Surface, Record<string, unknown>>} */
  const result = new Map();
  for (const key of Reflect.ownKeys(obj)) {
    const surface = normalizeSurfaceId(key);
    if (result.has(surface)) throw new RangeError(`${path} contains conflicting mail and email keys`);
    result.set(surface, record(own(obj, key), `${path}.${surface}`));
  }
  return result;
}

/** @param {unknown} value @param {boolean} cells */
function readBlocks(value, cells) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    throw new TypeError('blocks must be a standard array');
  }
  const length = /** @type {number} */ (own(value, 'length'));
  if (length > MAX_BLOCKS || Reflect.ownKeys(value).length !== length + 1) {
    throw new RangeError(`blocks must be dense and contain at most ${MAX_BLOCKS} entries`);
  }
  const ids = new Set();
  return Array.from({ length }, (_, index) => {
    const block = record(own(value, index), `blocks[${index}]`);
    const id = own(block, 'id'), type = own(block, 'type');
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) throw new TypeError('blocks need unique, nonempty ids');
    if (typeof type !== 'string' || !type.trim()) throw new TypeError('blocks need a nonempty type');
    ids.add(id);
    const x = size(own(block, 'x'), 'block x', cells, -Number.MAX_SAFE_INTEGER);
    const y = size(own(block, 'y'), 'block y', cells, -Number.MAX_SAFE_INTEGER);
    const width = size(own(block, 'width'), 'block width', cells);
    const height = size(own(block, 'height'), 'block height', cells);
    size(x + width, 'block right edge', cells, -Number.MAX_SAFE_INTEGER);
    size(y + height, 'block bottom edge', cells, -Number.MAX_SAFE_INTEGER);
    const visible = own(block, 'visible', true);
    const heading = own(block, 'heading'), text = own(block, 'text'), content = own(block, 'content');
    if (typeof visible !== 'boolean') throw new TypeError('visible must be a boolean');
    if ([heading, text].some((field) => field !== undefined && typeof field !== 'string')) {
      throw new TypeError('heading and text must be strings');
    }
    return { id, type, x, y, width, height, visible, heading, text, content };
  });
}

/** @template T @param {T} output @returns {Readonly<T>} */
function freeze(output) {
  if (output && typeof output === 'object') {
    for (const child of Object.values(output)) freeze(child);
    Object.freeze(output);
  }
  return output;
}

/** @param {number} actual @param {number} limit @param {boolean} [exact] */
function exceeds(actual, limit, exact = false) {
  return actual - limit > (exact ? 0 : 4 * Number.EPSILON * Math.max(Math.abs(actual), Math.abs(limit)));
}

/** @param {Record<string, unknown>} projection @param {Surface} surface @param {Record<string, unknown>} spec */
function measure(projection, surface, spec) {
  const legacy = toLegacySurfaceId(surface);
  const preset = TIER1_FOLD_VIEWPORTS.find((entry) => entry.surface === legacy);
  const tui = surface === 'tui';
  const width = size(own(spec, 'width', preset.width), 'viewport width', tui, Number.MIN_VALUE);
  const height = size(own(spec, 'height', preset.height), 'viewport height', tui, Number.MIN_VALUE);
  const maxLineLength = size(own(spec, 'maxLineLength', tui ? 80 : 75), 'maxLineLength', true, 1);
  const viewport = { surface: legacy, width, height };
  const usableWidth = surface === 'email' ? Math.min(width, EMAIL_WIDTH) : width;
  const left = (width - usableWidth) / 2;
  /** @type {FoldBlock[]} */ const boxes = [];
  /** @type {FoldBlock[]} */ const copyBoxes = [];
  let requiredWidth = 0;
  let maxColumns = 0;
  let maxTextWidth = 0;
  const blocks = readBlocks(own(projection, 'blocks'), tui).filter((block) => block.visible).map((block) => {
    const { id, x, y, width, height, type, heading } = block;
    const box = { id, x, y, width, height, type: 'box', reading: true };
    boxes.push(box);
    const fit = measureTextBlock(block, { surface: tui ? 'tui' : 'web', width });
    const advance = tui ? 1 : measureTextBlock({ type, heading: typeof heading === 'string' ? 'M' : undefined,
      text: 'M' }).requiredWidth;
    const columns = fit.requiredWidth / advance;
    const span = Math.max(width, fit.requiredWidth);
    const right = x - left + span;
    maxColumns = Math.max(maxColumns, columns);
    maxTextWidth = Math.max(maxTextWidth, fit.requiredWidth);
    requiredWidth = Math.max(requiredWidth, span, right);
    copyBoxes.push({ ...box, width: Math.min(width, fit.requiredWidth), height: Math.min(height, fit.requiredHeight) });
    return { id, columns, lineCount: fit.lineCount,
      horizontalOverflow: x < left || exceeds(right, usableWidth, tui),
      verticalOverflow: y < 0 || exceeds(y + height, viewport.height, tui),
      textClipping: fit.horizontalOverflow || exceeds(fit.requiredHeight, height, tui) };
  });
  /** @param {FoldBlock[]} rects */
  const foldArea = (rects) => rects.length ? evaluateFoldBudget(viewport, rects).density.ratio : 0;
  const textDensity = foldArea(copyBoxes);
  const widthBudgets = (tui ? TUI_WIDTHS : surface === 'email' ? [EMAIL_WIDTH] : []).map((limit) => ({
    limit, overflow: exceeds(requiredWidth, limit, tui),
  }));
  return freeze({ surface, unit: tui ? /** @type {const} */ ('cell') : /** @type {const} */ ('px'),
    width, height, usableWidth, maxColumns, maxLineLength, columnOccupancy: Math.min(1, maxTextWidth / usableWidth),
    foldUtilization: foldArea(boxes), textDensity, whitespaceDensity: 1 - textDensity, widthBudgets,
    horizontalOverflow: blocks.some((entry) => entry.horizontalOverflow),
    verticalOverflow: blocks.some((entry) => entry.verticalOverflow),
    textClipping: blocks.some((entry) => entry.textClipping), blocks });
}

/**
 * Measure a positioned {blocks} projection, or select it from {surfaces} using options.surface (default web).
 * Width and height override the first fold preset. Bounds use viewport-relative pixels or whole cells.
 * Visible blocks supply copy via heading, text or string content. Column occupancy divides the longest fitted
 * line by usable width and caps at one. Fold utilization is the union of boxes within the first screen.
 * Text density unions the clipped footprints of the estimated text bounds. Whitespace is its complement.
 * Fixed width budgets check layout and text spans and their rightmost edge within the usable area.
 * @param {unknown} docState @param {unknown} [options]
 */
export function measureSurfaceMetrics(docState, options = {}) {
  const opts = record(options, 'options');
  const surface = normalizeSurfaceId(own(opts, 'surface', 'web'));
  const state = record(docState, 'docState');
  const input = own(state, 'surfaces');
  const projection = input === undefined ? state : surfaceMap(input, 'surfaces').get(surface);
  if (!projection) throw new TypeError(`missing ${surface} projection`);
  return measure(projection, surface, opts);
}

/** Signed deltas are target minus Web. Tolerance applies independently to each ratio (default 0.15).
 * @param {unknown} webMetrics @param {unknown} otherMetrics @param {unknown} [options]
 */
export function compareSurfaceDensity(webMetrics, otherMetrics, options = {}) {
  const web = record(webMetrics, 'web metrics');
  const other = record(otherMetrics, 'target metrics');
  const surface = normalizeSurfaceId(own(other, 'surface'));
  if (own(web, 'surface') !== 'web' || surface === 'web') throw new RangeError('expected Web and Email or TUI metrics');
  const tolerance = ratio(own(record(options, 'options'), 'tolerance', 0.15), 'tolerance');
  const deltas = Object.fromEntries(RATIOS.map((key) => [
    key, ratio(own(other, key), key) - ratio(own(web, key), key),
  ]));
  const withinTolerance = Object.values(deltas).every((delta) => !exceeds(Math.abs(delta), tolerance));
  return freeze({ surface, tolerance, deltas, withinTolerance });
}

/**
 * Audit all three projections. options.surfaces overrides width, height or maxLineLength per surface.
 * Line budgets default to 75 columns in pixels and 80 in TUI. options.tolerance applies to comparisons.
 * @param {unknown} docState @param {unknown} [options]
 */
export function auditSpineTypographyBudget(docState, options = {}) {
  const surfaces = surfaceMap(own(record(docState, 'docState'), 'surfaces'), 'surfaces');
  const opts = record(options, 'options');
  const specs = surfaceMap(own(opts, 'surfaces', {}), 'options.surfaces');
  const tolerance = ratio(own(opts, 'tolerance', 0.15), 'tolerance');
  const measured = TIER1_SURFACE_IDS.map((surface) => {
    const projection = surfaces.get(surface);
    if (!projection) throw new TypeError(`missing ${surface} projection`);
    return measure(projection, surface, specs.get(surface) ?? {});
  });
  /** @type {Finding[]} */
  const findings = [];
  for (const { surface, blocks, maxLineLength, widthBudgets } of measured) {
    for (const { id, columns, horizontalOverflow, textClipping } of blocks) {
      const path = `surfaces.${surface}.blocks`;
      if (columns > maxLineLength) findings.push({ surface, blockId: id, path, code: 'line-length',
        message: `Line length of ${columns} exceeds ${maxLineLength} display columns.` });
      if (horizontalOverflow) findings.push({ surface, blockId: id, path, code: 'horizontal-overflow',
        message: 'Layout or text exceeds the usable viewport width.' });
      if (textClipping) findings.push({ surface, blockId: id, path, code: 'text-clipping', message: 'Text clips.' });
    }
    for (const { limit, overflow } of widthBudgets) {
      if (overflow) findings.push({ surface, path: `surfaces.${surface}`, code: 'width-budget',
        message: `Content exceeds the ${limit}-unit width budget.` });
    }
  }
  const [web, email, tui] = measured;
  const comparisons = [email, tui].map((target) => compareSurfaceDensity(web, target, { tolerance }));
  return freeze({ ok: findings.length === 0, surfaces: { web, email, tui }, comparisons, findings });
}
