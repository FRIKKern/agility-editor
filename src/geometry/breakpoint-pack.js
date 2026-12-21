// Tier-1 responsive geometry: a section packed at eight canonical viewports, and aspect-ratio kinship among them.
// Inputs are read once per call as own data (breakpoint-pack-read.js), with built-ins taken at load.
import { validateSection } from '../model/place.js';
import {
  among, at, isSafeInteger, keysOf, listAt, listCopy, mapGetValue, mapHasValue, mapSetValue, MAX_SAFE, max, min,
  newMap, newReads, newSet, num, push, put, readOwn, round, SavedRangeError, SavedTypeError, setAddValue, setHasValue,
  sortedLines, trim, within,
} from './breakpoint-pack-read.js';
import { ASPECT_KINSHIP, frameIssues, kinship } from './breakpoint-kinship.js';
import { areaToRect, gridSnapshot, selectFrame } from './breakpoints.js';
import { computeSurfaceGrid } from './surface-grid.js';
import { measureTextBlock } from './text-fit.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./breakpoint-kinship.js').Issue} Issue */
/** @typedef {import('./surface-grid.js').Bounds} Bounds */
/** @typedef {import('./surface-grid.js').Insets} Insets */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {{ id: string, surface: Surface, width: number, height?: number }} Tier1Viewport */
/** @typedef {{ surface: Surface | 'mail', width: number, height?: number, insets?: Readonly<Insets> }} Viewport */
/** @typedef {{ id: string, area: Area, x: number, width: number, collapsedSpan: boolean, requiredWidth: number,
 *   requiredHeight: number, touch: number, focal?: [number, number], z?: number, y: number, height: number }} Box */
/** @typedef {{ viewport: Tier1Viewport, bounds: Bounds, cols: number, unit: string, boxes: Box[],
 *   contentHeight: number, readingOrder: string[], issues: Issue[], ok: boolean }} PackedFrame */

export { ASPECT_KINSHIP };

/** @type {readonly Readonly<Tier1Viewport>[]} */
export const TIER1_VIEWPORTS = Object.freeze([
  { id: 'web-1280', surface: 'web', width: 1280, height: 800 },
  { id: 'web-768', surface: 'web', width: 768, height: 700 },
  { id: 'web-360', surface: 'web', width: 360, height: 640 },
  { id: 'email-600', surface: 'email', width: 600 },
  { id: 'email-375', surface: 'email', width: 375 },
  { id: 'tui-160x48', surface: 'tui', width: 160, height: 48 },
  { id: 'tui-100x32', surface: 'tui', width: 100, height: 32 },
  { id: 'tui-80x24', surface: 'tui', width: 80, height: 24 },
].map((viewport) => Object.freeze(/** @type {Tier1Viewport} */ (viewport))));

/** @type {Readonly<Record<string, number>>} */
const ROW_HEIGHTS = { __proto__: null, 'token:row.s': 32, 'token:row.m': 48, 'token:row.l': 64 };
/** @type {Readonly<Record<string, boolean>>} */
const INTERACTIVE = { __proto__: null, action: true, button: true, link: true };
const TEXT_KEYS = Object.freeze(['text', 'content', 'caption', 'alt', 'label']);

/** @param {unknown} section a copy */
function referenceFrame(section) {
  const blocks = listAt(at(section, 'blocks'));
  if (!blocks.length) throw new SavedTypeError('expected section blocks');
  const ids = newSet();
  for (let i = 0; i < blocks.length; i++) {
    const id = at(blocks[i], 'id');
    if (typeof id !== 'string' || !trim(id) || setHasValue(ids, id)) {
      throw new SavedTypeError('blocks need unique, nonempty ids');
    }
    setAddValue(ids, id);
  }
  const findings = validateSection(/** @type {Section} */ (section));
  if (findings.length) throw new SavedTypeError(`${findings[0].path}: ${findings[0].message}`);
  const frames = at(at(section, 'layout'), 'frames'), names = keysOf(frames);
  for (let i = 0; i < names.length; i++) if (at(at(frames, names[i]), 'ref')) return at(frames, names[i]);
  return undefined;
}

/** A viewport's own height budget; Object.prototype gives none. @param {Tier1Viewport} viewport */
const heightOf = (viewport) => /** @type {number | undefined} */ (at(viewport, 'height'));

/** @param {unknown} request a copy */
function resolveViewport(request) {
  const requested = at(request, 'surface'), width = at(request, 'width'), height = at(request, 'height');
  const surface = requested === 'mail' ? 'email' : requested;
  /** @type {Readonly<Tier1Viewport> | undefined} */ let canonical;
  for (let i = 0; i < TIER1_VIEWPORTS.length && !canonical; i++) {
    const item = TIER1_VIEWPORTS[i];
    if (item.surface === surface && item.width === width) canonical = item;
  }
  if (!canonical || (surface === 'tui' && height !== undefined && height !== at(canonical, 'height'))) {
    throw new SavedRangeError('expected a Tier-1 viewport');
  }
  /** @type {Tier1Viewport} */
  const viewport = { ...canonical, ...(height === undefined ? {} : { height: /** @type {number} */ (height) }) };
  const grid = computeSurfaceGrid({ surface: viewport.surface === 'email' ? 'mail' : viewport.surface,
    width: viewport.width, height: heightOf(viewport), insets: /** @type {Insets} */ (at(request, 'insets')) });
  return { viewport, grid };
}

/** @param {unknown} block a copy */
function textFields(block) {
  let text;
  for (let i = 0; i < TEXT_KEYS.length && text === undefined; i++) {
    if (typeof at(block, TEXT_KEYS[i]) === 'string') text = at(block, TEXT_KEYS[i]);
  }
  return /** @type {Parameters<typeof measureTextBlock>[0]} */ ({ type: at(block, 'type'),
    heading: at(block, 'heading'), text });
}

/** @param {unknown} section @param {unknown} reference @param {unknown} request copies @returns {PackedFrame} */
function packFrame(section, reference, request) {
  const { viewport, grid } = resolveViewport(request);
  const wide = among(ASPECT_KINSHIP.wide, viewport.id), compact = among(ASPECT_KINSHIP.compact, viewport.id);
  const preferred = viewport.surface === 'web' ? selectFrame(viewport.width) : compact ? 'compact' : 'wide';
  const layout = at(section, 'layout'), source = at(at(layout, 'frames'), preferred);
  const frame = at(source, 'places') ? source : reference;
  const bounds = /** @type {Bounds} */ (viewport.id === 'web-768'
    ? at(computeSurfaceGrid({ surface: 'mail', width: viewport.width, height: heightOf(viewport),
      insets: /** @type {Insets} */ (at(request, 'insets')) }), 'sheet')
    : at(grid, 'sheet') ?? at(grid, 'safeArea'));
  const cols = num(grid, 'cols'), touchSize = at(grid, 'minTouchSize'), tui = viewport.surface === 'tui';
  const row = at(at(layout, 'grid'), 'row');
  const rowHeight = tui ? 1 : (typeof row === 'string' && ROW_HEIGHTS[row]) || 48;
  const tracks = gridSnapshot({ width: num(bounds, 'width'), cols, rowHeight, left: num(bounds, 'x') });
  const places = at(frame, 'places'), frameCols = num(frame, 'cols'), names = keysOf(places);
  const edge = (/** @type {number} */ line) => round((line - 1) / frameCols * cols) + 1;
  let nextRow = 1;
  if (wide) for (let i = 0; i < names.length; i++) nextRow = max(nextRow, num(at(at(places, names[i]), 'area'), 2));
  const blocks = listAt(at(section, 'blocks'));
  /** @type {Omit<Box, 'y' | 'height'>[]} */ const plans = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i], id = /** @type {string} */ (at(block, 'id')), place = at(places, id);
    const given = at(place, 'area') ?? [1, 1, 2, frameCols + 1];
    const top = num(given, 0), start = num(given, 1), bottom = num(given, 2), end = num(given, 3);
    const keepPosition = wide && place !== undefined;
    const rowStart = keepPosition ? top : nextRow;
    const rowEnd = keepPosition ? bottom : (nextRow += bottom - top);
    if (!isSafeInteger(rowEnd)) throw new SavedRangeError('block rows exceed the grid line range');
    const colStart = keepPosition ? min(cols, edge(start)) : 1;
    const targetEnd = keepPosition ? edge(end) : cols + 1;
    /** @type {Area} */ const area = [rowStart, colStart, rowEnd, max(colStart + 1, targetEnd)];
    const rect = areaToRect(tracks, area), width = num(rect, 'width');
    const measured = measureTextBlock(textFields(block), { surface: tui ? 'tui' : 'web', width });
    const type = at(block, 'type');
    const touch = typeof type === 'string' && INTERACTIVE[type] && typeof touchSize === 'number' ? touchSize : 0;
    /** @type {Omit<Box, 'y' | 'height'>} */
    const plan = { id, area, x: num(rect, 'x'), width, collapsedSpan: keepPosition && edge(start) === targetEnd,
      requiredWidth: num(measured, 'maxTokenWidth'), requiredHeight: max(num(measured, 'requiredHeight'), touch),
      touch };
    const focal = at(place, 'focal'), z = at(place, 'z');
    if (focal) put(plan, 'focal', listCopy(listAt(focal)));
    if (z !== undefined) put(plan, 'z', z);
    push(plans, plan);
  }

  // Extend the final track of a span to fit its content, moving subsequent lines together.
  const lines = newMap(), offsets = newMap();
  /** @type {number[]} */ const order = [];
  for (let i = 0; i < plans.length; i++) {
    for (let k = 0; k < 4; k += 2) {
      const line = plans[i].area[k];
      if (!mapHasValue(lines, line)) (mapSetValue(lines, line, []), push(order, line));
    }
    push(/** @type {typeof plans} */ (mapGetValue(lines, plans[i].area[2])), plans[i]);
  }
  const sorted = sortedLines(order);
  let previous = 1, y = num(bounds, 'y');
  for (let i = 0; i < sorted.length; i++) {
    const line = sorted[i], ending = /** @type {typeof plans} */ (mapGetValue(lines, line));
    y += (line - previous) * rowHeight;
    for (let j = 0; j < ending.length; j++) {
      y = max(y, /** @type {number} */ (mapGetValue(offsets, ending[j].area[0])) + ending[j].requiredHeight);
    }
    if (y > MAX_SAFE) throw new SavedRangeError('block rows exceed the coordinate range');
    mapSetValue(offsets, line, y);
    previous = line;
  }

  /** @type {Box[]} */ const boxes = [];
  /** @type {string[]} */ const readingOrder = [];
  for (let i = 0; i < plans.length; i++) {
    const top = /** @type {number} */ (mapGetValue(offsets, plans[i].area[0]));
    push(boxes, { ...plans[i], y: top, height: /** @type {number} */ (mapGetValue(offsets, plans[i].area[2])) - top });
    push(readingOrder, plans[i].id);
  }
  const issues = frameIssues(viewport.id, bounds, boxes);
  return { viewport, bounds, cols, unit: /** @type {string} */ (at(grid, 'unit')), boxes,
    contentHeight: y - num(bounds, 'y'), readingOrder, issues, ok: issues.length === 0 };
}

/** Compare block order, width shares and pairwise placement among the named kin.
 * @param {readonly PackedFrame[]} frames */
export function evaluateKinship(frames) {
  const reads = newReads();
  return within(reads, () => kinship(listAt(readOwn(frames, reads)), reads), () => kinship([], newReads()));
}

/** Pack a canonical Tier-1 width. Web and Email can supply a height budget. Email defaults to continuous flow.
 * @param {Section} section @param {Readonly<Viewport>} viewport */
export function packBreakpoint(section, viewport) {
  const reads = newReads(), copy = readOwn(section, reads);
  return packFrame(copy, referenceFrame(copy), readOwn(viewport, reads));
}

/** Pack the Stage 1 checkpoint and evaluate all aspect-ratio kinship groups.
 * The middle TUI viewport has its own fit checks.
 * @param {Section} section */
export function packBreakpoints(section) {
  const reads = newReads(), copy = readOwn(section, reads), reference = referenceFrame(copy);
  /** @type {PackedFrame[]} */ const frames = [];
  for (let i = 0; i < TIER1_VIEWPORTS.length; i++) push(frames, packFrame(copy, reference, TIER1_VIEWPORTS[i]));
  const groups = within(reads, () => kinship(frames, reads), () => {
    throw new SavedRangeError('blocks exceed the kinship budget');
  }), members = newSet();
  /** @type {Issue[]} */ const issues = [];
  for (let g = 0; g < groups.length; g++) {
    for (let m = 0; m < groups[g].members.length; m++) setAddValue(members, groups[g].members[m]);
    for (let i = 0; i < groups[g].issues.length; i++) push(issues, groups[g].issues[i]);
  }
  for (let f = 0; f < frames.length; f++) {
    if (setHasValue(members, frames[f].viewport.id)) continue;
    for (let i = 0; i < frames[f].issues.length; i++) push(issues, frames[f].issues[i]);
  }
  return { stage: 1, frames, kinship: groups, issues, ok: issues.length === 0 };
}
