import { computeSurfaceGrid } from './surface-grid.js';

/** @typedef {import('./surface-grid.js').Viewport & { height: number }} FoldViewport */
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** @typedef {Rect & {
 *   id: string, type: string, level?: number, primary?: boolean, visible?: boolean,
 *   interactive?: boolean, reading?: boolean
 * }} FoldBlock */
/** @typedef {{ left: number, right: number, top: number, bottom: number }} Edges */
/** @typedef {{ id: string, visibility: 'full' | 'clipped' | 'outside', visibleFraction: number }} Visibility */
/** @typedef {Visibility & { primary: boolean }} HeadingVisibility */
/** @typedef {HeadingVisibility & { reachable: boolean }} ActionVisibility */
/** @typedef {import('../model/types.js').Finding & { blockId?: string }} FoldFinding */

export const TIER1_FOLD_VIEWPORTS = Object.freeze([
  Object.freeze({ surface: 'web', width: 1280, height: 720 }),
  Object.freeze({ surface: 'web', width: 768, height: 1024 }),
  Object.freeze({ surface: 'web', width: 375, height: 667 }),
  Object.freeze({ surface: 'mail', width: 600, height: 480 }),
  Object.freeze({ surface: 'mail', width: 375, height: 667 }),
  Object.freeze({ surface: 'tui', width: 80, height: 24 }),
  Object.freeze({ surface: 'tui', width: 100, height: 32 }),
  Object.freeze({ surface: 'tui', width: 160, height: 48 }),
]);

// Saved at load, so a page that later replaces one cannot steer a fold budget.
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, hasOwn = Object.hasOwn;
const ownKeys = Reflect.ownKeys, apply = Reflect.apply, isArray = Array.isArray, max = Math.max, min = Math.min;
const finite = Number.isFinite, safeInteger = Number.isSafeInteger;
const trim = String.prototype.trim, sort = Array.prototype.sort;
const SavedMap = Map, mapHas = Map.prototype.has, mapSet = Map.prototype.set;
const TypeErr = TypeError, RangeErr = RangeError, EPSILON = Number.EPSILON;
const BAD = Symbol('unreadable'); // An accessor, a hidden key or a trap that throws: no data.

const ACTIONS = Object.freeze({ __proto__: null, action: true, link: true, button: true });
const PROSE = Object.freeze({ __proto__: null, heading: true, paragraph: true, text: true, 'rich-text': true,
  body: true, quote: true, callout: true, list: true, table: true });
const FLAGS = Object.freeze(['primary', 'visible', 'interactive', 'reading']);
const HERO_MINIMUM = 0.5;
const DENSITY_LIMIT = 0.75;
const PIXEL_EPSILON = 1e-7; // Fractional track boundaries can accumulate rounding error.

/** The own data at `key`: undefined with no own key, BAD with no readable data.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [hidden] */
function own(value, key, hidden = false) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = describe(value, key);
    if (entry === undefined) return undefined;
    return (hidden || entry.enumerable === true) && hasOwn(entry, 'value') ? entry.value : BAD;
  } catch {
    return BAD;
  }
}

/** Defines plain data: no prototype setter runs. @param {object} to @param {PropertyKey} key @param {unknown} value */
function put(to, key, value) {
  define(to, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true, writable: true,
    configurable: true }));
}

/** Each block read once as own data into a record with no prototype, then checked. A hole or an accessor in the
 * list holds no block (Array.prototype never fills one), so it has no id.
 * @param {unknown} list @param {boolean} cells */
function readBlocks(list, cells) {
  let keys = [];
  try {
    if (isArray(list)) keys = ownKeys(list);
  } catch {}
  const length = keys.length ? own(list, 'length', true) : 0;
  if (!safeInteger(length) || length < 1 || length > 0xffffffff) throw new TypeErr('expected at least one fold block');
  // Fewer own keys than the length means a hole: a long sparse list is refused before it is walked.
  if (keys.length <= length) throw new TypeErr('fold blocks need unique, nonempty ids');
  const known = new SavedMap();
  const repeat = (key) => apply(mapHas, known, [key]) || (apply(mapSet, known, [key, true]), false);
  /** @type {FoldBlock[]} */ const blocks = [];
  for (let i = 0; i < length; i++) {
    const item = own(list, i), id = own(item, 'id');
    // One object twice repeats its id, even when a proxy answers with another the second time.
    if ((typeof item === 'object' && item !== null && repeat(item)) || typeof id !== 'string'
      || !apply(trim, id, []) || repeat(id)) throw new TypeErr('fold blocks need unique, nonempty ids');
    const type = own(item, 'type');
    if (typeof type !== 'string' || !apply(trim, type, [])) throw new TypeErr('fold blocks need a type');
    const x = own(item, 'x'), y = own(item, 'y'), width = own(item, 'width'), height = own(item, 'height');
    const valid = cells ? safeInteger : finite;
    if (!valid(x) || !valid(y) || !valid(width) || !valid(height) || !valid(x + width) || !valid(y + height)
      || width < 0 || height < 0) {
      throw new RangeErr(`invalid fold block bounds in ${cells ? 'whole cells' : 'pixels'}`);
    }
    const block = { __proto__: null, id, type, x, y, width, height, level: own(item, 'level') };
    for (let f = 0; f < 4; f++) {
      const flag = FLAGS[f], value = own(item, flag);
      if (value !== undefined && typeof value !== 'boolean') throw new TypeErr(`${flag} must be a boolean`);
      block[flag] = value;
    }
    put(blocks, i, block);
  }
  return blocks;
}

/** Primary ids, as a record with no prototype, among the blocks `pick` keeps.
 * @param {FoldBlock[]} blocks @param {(block: FoldBlock) => boolean} pick @param {boolean} [preferH1] */
function primaryIds(blocks, pick, preferH1 = false) {
  const ids = { __proto__: null };
  let declared = false, first = null, firstH1 = null;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!pick(block)) continue;
    if (block.primary === true) declared = true, put(ids, block.id, true);
    if (block.primary === false) continue;
    first ??= block;
    if (block.level === 1) firstH1 ??= block;
  }
  const chosen = declared ? null : (preferH1 && firstH1) || first;
  if (chosen) put(ids, chosen.id, true);
  return ids;
}

/** @param {Readonly<FoldBlock>} block @param {Rect} screen @returns {Edges | null} */
function clipToScreen(block, screen) {
  if (block.visible === false) return null;
  const left = max(block.x, screen.x);
  const right = min(block.x + block.width, screen.x + screen.width);
  const top = max(block.y, screen.y);
  const bottom = min(block.y + block.height, screen.y + screen.height);
  return right > left && bottom > top ? { left, right, top, bottom } : null;
}

/** @param {Readonly<FoldBlock>} block @param {Edges | null} clip @param {number} epsilon @returns {Visibility} */
function blockVisibility(block, clip, epsilon) {
  if (!clip) return { id: block.id, visibility: 'outside', visibleFraction: 0 };
  const { left, right, top, bottom } = clip;
  const full = left - block.x <= epsilon && block.x + block.width - right <= epsilon
    && top - block.y <= epsilon && block.y + block.height - bottom <= epsilon;
  const fraction = min(1, (right - left) / block.width) * min(1, (bottom - top) / block.height);
  return { id: block.id, visibility: full ? 'full' : 'clipped', visibleFraction: full ? 1 : fraction };
}

/** Sweep vertical strips and merge their occupied intervals, counting overlaps once.
 * @param {Edges[]} rects @param {Rect} screen
 */
function readingDensity(rects, screen) {
  /** @type {number[]} */ const cuts = [];
  for (let i = 0; i < rects.length; i++) put(cuts, 2 * i, rects[i].left), put(cuts, 2 * i + 1, rects[i].right);
  apply(sort, cuts, [(a, b) => a - b]);
  apply(sort, rects, [(a, b) => a.top - b.top]);
  let ratio = 0;
  for (let i = 1, start = cuts[0]; i < cuts.length; i++) {
    const end = cuts[i];
    if (end === start) continue;
    let occupied = 0, lastBottom = screen.y;
    for (let r = 0; r < rects.length; r++) {
      const { left, right, top, bottom } = rects[r];
      if (left >= end || right <= start) continue;
      occupied += max(0, bottom - max(top, lastBottom));
      lastBottom = max(lastBottom, bottom);
    }
    ratio += ((end - start) / screen.width) * (occupied / screen.height);
    start = end;
  }
  return min(1, ratio);
}

/**
 * Evaluate positioned blocks in reading order using viewport-relative pixels or terminal cells. Pass the
 * content bounds for headings and prose, the hit bounds for actions, and the overall bounds for heroes.
 * Insets reserve space for UI outside the content. Mail uses its centered sheet inside the safe area.
 *
 * Explicit primary marks win. Otherwise the first eligible level-one heading (or first eligible heading)
 * and the first eligible action, link or button are primary. `primary: false` opts a block out of selection.
 * A primary heading needs its full bounds in view. Actions also need to be interactive (the default).
 * Hero visibility needs at least half of its area in view. Findings follow input order.
 *
 * Density is the fraction of the first screen occupied by visible reading bounds, with overlaps counted once.
 * Headings, prose and actions count by default. Set `reading` to include or exclude a block explicitly.
 * Density above 75% adds a final finding.
 * @param {Readonly<FoldViewport>} viewport @param {readonly Readonly<FoldBlock>[]} blocks
 */
export function evaluateFoldBudget(viewport, blocks) {
  const { surface, unit, safeArea, sheet } = computeSurfaceGrid(viewport);
  const bounds = sheet ?? safeArea;
  if (bounds.height === null) throw new RangeErr('a fold budget needs a viewport height');
  const firstScreen = { ...bounds, height: bounds.height };
  const cells = unit === 'cell';
  const list = readBlocks(blocks, cells);
  const headingIds = primaryIds(list, (block) => block.type === 'heading', true);
  const actionIds = primaryIds(list, (block) => hasOwn(ACTIONS, block.type));

  /** @type {Visibility[]} */ const heroes = [];
  /** @type {HeadingVisibility[]} */ const headings = [];
  /** @type {ActionVisibility[]} */ const actions = [];
  /** @type {Edges[]} */ const reading = [];
  /** @type {FoldFinding[]} */ const findings = [];
  /** @param {unknown[]} target @param {unknown} value */
  const push = (target, value) => put(target, target.length, value);

  for (let index = 0; index < list.length; index++) {
    const block = list[index];
    const clip = clipToScreen(block, firstScreen);
    if (clip && (block.reading ?? (hasOwn(PROSE, block.type) || hasOwn(ACTIONS, block.type)))) push(reading, clip);
    const view = blockVisibility(block, clip, cells ? 0 : PIXEL_EPSILON);
    const shown = view.visibility === 'full';
    const add = (code, message) => push(findings, { code, message, path: `blocks[${index}]`, blockId: block.id });

    if (block.type === 'hero') {
      push(heroes, view);
      if (view.visibleFraction < HERO_MINIMUM) add('hero-visibility', 'Less than half of the hero is in view.');
    } else if (block.type === 'heading') {
      const primary = hasOwn(headingIds, block.id);
      push(headings, { ...view, primary });
      if (primary && !shown) add('buried-primary-heading', 'Show the full primary heading in the first screen.');
    } else if (hasOwn(ACTIONS, block.type)) {
      const primary = hasOwn(actionIds, block.id);
      const reachable = shown && block.interactive !== false;
      push(actions, { ...view, primary, reachable });
      if (primary && !reachable) {
        add('unreachable-primary-cta', 'Keep the full primary action available in the first screen.');
      }
    }
  }

  const density = { ratio: readingDensity(reading, firstScreen), limit: DENSITY_LIMIT };
  if (density.ratio - density.limit > EPSILON * 8) {
    push(findings, { code: 'overcrowded-first-screen', path: 'firstScreen',
      message: 'Reading content occupies more than 75% of the first screen.' });
  }
  return { surface, unit, firstScreen, foldY: firstScreen.y + firstScreen.height,
    heroes, headings, actions, density, findings };
}
