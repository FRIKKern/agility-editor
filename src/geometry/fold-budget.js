import { computeSurfaceGrid } from './surface-grid.js';

/** @typedef {import('./surface-grid.js').Viewport & { height: number }} FoldViewport */
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** @typedef {Rect & { id: string, type: string, level?: number, primary?: boolean, visible?: boolean,
 *   interactive?: boolean, reading?: boolean }} FoldBlock */
/** @typedef {{ left: number, right: number, top: number, bottom: number }} Edges */
/** @typedef {{ id: string, visibility: 'full' | 'clipped' | 'outside', visibleFraction: number }} Visibility */
/** @typedef {Visibility & { primary: boolean }} HeadingVisibility */
/** @typedef {HeadingVisibility & { reachable: boolean }} ActionVisibility */
/** @typedef {import('../model/types.js').Finding & { blockId?: string }} FoldFinding */

/** @param {'web' | 'mail' | 'tui'} surface @param {number} width @param {number} height */
const preset = (surface, width, height) => Object.freeze({ surface, width, height });
export const TIER1_FOLD_VIEWPORTS = Object.freeze([preset('web', 1280, 720), preset('web', 768, 1024),
  preset('web', 375, 667), preset('mail', 600, 480), preset('mail', 375, 667), preset('tui', 80, 24),
  preset('tui', 100, 32), preset('tui', 160, 48)]);

// Saved at load, so a page that later replaces one cannot steer a fold budget.
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, hasOwn = Object.hasOwn;
const ownKeys = Reflect.ownKeys, apply = Reflect.apply, isArray = Array.isArray, max = Math.max, min = Math.min;
const finite = Number.isFinite, safeInteger = Number.isSafeInteger, trim = String.prototype.trim;
const sort = Array.prototype.sort, TypeErr = TypeError, RangeErr = RangeError, EPSILON = Number.EPSILON;
const SavedMap = Map, mapGet = Map.prototype.get, mapHas = Map.prototype.has, mapSet = Map.prototype.set;
const BAD = Symbol('unreadable'); // An accessor, a hidden key or a throwing trap.
/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');

const ACTION = 2, KIND = { __proto__: null, action: ACTION, link: ACTION, button: ACTION, heading: 1, paragraph: 1,
  text: 1, 'rich-text': 1, body: 1, quote: 1, callout: 1, list: 1, table: 1 }; // Every kind reads by default.
const FLAGS = ['primary', 'visible', 'interactive', 'reading'];
const HERO_MINIMUM = 0.5;
const DENSITY_LIMIT = 0.75;
const PIXEL_EPSILON = 1e-7; // Fractional track boundaries can accumulate rounding error.

/** Own data, read once per object and key: undefined if not own, BAD if not readable data. */
function reader() {
  const cache = new SavedMap();
  return (/** @type {unknown} */ value, /** @type {PropertyKey} */ key) => {
    if (!isObject(value)) return undefined;
    let seen = apply(mapGet, cache, [value]);
    if (!seen) apply(mapSet, cache, [value, seen = { __proto__: null }]);
    if (hasOwn(seen, key)) return seen[key];
    let data = BAD;
    try {
      const entry = describe(value, key);
      data = !entry ? undefined : entry.enumerable === true && hasOwn(entry, 'value') ? entry.value : BAD;
    } catch {}
    put(seen, key, data);
    return data;
  };
}

/** Defines data that no prototype setter takes. @param {object} to */
function put(to, key, value) {
  define(to, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true, writable: true,
    configurable: true }));
}

/** Blocks read once as own data into records with no prototype, then checked; a hole has no id.
 * @param {ReturnType<typeof reader>} own @param {unknown} list @param {boolean} cells */
function readBlocks(own, list, cells) {
  let keys = [], length = 0;
  try {
    if (isArray(list)) keys = ownKeys(list), length = describe(list, 'length').value;
  } catch {}
  if (!safeInteger(length) || length < 1 || length > 0xffffffff) throw new TypeErr('expected at least one fold block');
  // Fewer own keys than its length is a hole: a sparse list is never walked.
  if (keys.length <= length) throw new TypeErr('fold blocks need unique, nonempty ids');
  const known = new SavedMap();
  const repeat = (key) => apply(mapHas, known, [key]) || (apply(mapSet, known, [key, true]), false);
  /** @type {FoldBlock[]} */ const blocks = [];
  for (let i = 0; i < length; i++) {
    const item = own(list, i);
    // One object twice is a repeated id.
    const id = isObject(item) && repeat(item) ? '' : own(item, 'id');
    if (typeof id !== 'string' || !apply(trim, id, []) || repeat(id)) {
      throw new TypeErr('fold blocks need unique, nonempty ids');
    }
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

/** Primary ids among the blocks `pick` keeps. @param {FoldBlock[]} blocks @param {(b: FoldBlock) => boolean} pick */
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
  const left = max(block.x, screen.x), right = min(block.x + block.width, screen.x + screen.width);
  const top = max(block.y, screen.y), bottom = min(block.y + block.height, screen.y + screen.height);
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
 * @param {Edges[]} rects @param {Rect} screen */
function readingDensity(rects, screen) {
  /** @type {number[]} */ const cuts = [];
  for (let i = 0; i < rects.length; i++) put(cuts, 2 * i, rects[i].left), put(cuts, 2 * i + 1, rects[i].right);
  apply(sort, cuts, [(a, b) => a - b]);
  apply(sort, rects, [(a, b) => a.top - b.top]);
  let ratio = 0;
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1], end = cuts[i];
    if (end === start) continue;
    let occupied = 0, lastBottom = screen.y;
    for (let r = 0; r < rects.length; r++) {
      const { left, right, top, bottom } = rects[r];
      if (left >= end || right <= start) continue;
      occupied += max(0, bottom - max(top, lastBottom));
      lastBottom = max(lastBottom, bottom);
    }
    ratio += ((end - start) / screen.width) * (occupied / screen.height);
  }
  return min(1, ratio);
}

/**
 * Evaluate positioned blocks in reading order, in pixels or terminal cells: content bounds for headings and prose,
 * hit bounds for actions, overall bounds for heroes. Insets reserve space; mail uses its sheet in the safe area.
 * Explicit primary marks win, else the first eligible level-one heading (or heading) and action, link or button;
 * `primary: false` opts out. A primary heading needs full bounds in view, a primary action also interactivity, a
 * hero half its area. Findings follow input order. Reading bounds (headings, prose, actions, or as `reading` says)
 * over 75% of the first screen, overlaps counted once, add a last one. All input is read once, as own data.
 * @param {Readonly<FoldViewport>} viewport @param {readonly Readonly<FoldBlock>[]} blocks
 */
export function evaluateFoldBudget(viewport, blocks) {
  const own = reader(), insets = own(viewport, 'insets');
  const edge = (key) => (insets === BAD ? BAD : own(insets, key));
  // Own data only, shared with a block that is the viewport.
  const copy = { __proto__: null, surface: own(viewport, 'surface'), width: own(viewport, 'width'),
    height: own(viewport, 'height'), insets: insets === BAD || isObject(insets)
      ? { __proto__: null, top: edge('top'), right: edge('right'), bottom: edge('bottom'), left: edge('left') }
      : insets };
  const { surface, unit, safeArea, sheet } = computeSurfaceGrid(/** @type {any} */ (copy));
  const bounds = sheet ?? safeArea;
  if (bounds.height === null) throw new RangeErr('a fold budget needs a viewport height');
  const firstScreen = { ...bounds, height: bounds.height };
  const cells = unit === 'cell';
  const list = readBlocks(own, blocks, cells);
  const headingIds = primaryIds(list, (block) => block.type === 'heading', true);
  const actionIds = primaryIds(list, (block) => KIND[block.type] === ACTION);

  /** @type {Visibility[]} */ const heroes = [];
  /** @type {HeadingVisibility[]} */ const headings = [];
  /** @type {ActionVisibility[]} */ const actions = [];
  /** @type {Edges[]} */ const reading = [];
  /** @type {FoldFinding[]} */ const findings = [];
  const push = (target, value) => put(target, target.length, value);

  for (let index = 0; index < list.length; index++) {
    const block = list[index];
    const clip = clipToScreen(block, firstScreen);
    if (clip && (block.reading ?? hasOwn(KIND, block.type))) push(reading, clip);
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
    } else if (KIND[block.type] === ACTION) {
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
