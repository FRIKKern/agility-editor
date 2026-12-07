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

const ACTIONS = new Set(['action', 'link', 'button']);
const READING = new Set([
  ...ACTIONS, 'heading', 'paragraph', 'text', 'rich-text', 'body', 'quote', 'callout', 'list', 'table',
]);
const HERO_MINIMUM = 0.5;
const DENSITY_LIMIT = 0.75;
const PIXEL_EPSILON = 1e-7; // Fractional track boundaries can accumulate rounding error.

/** @param {readonly Readonly<FoldBlock>[]} blocks @param {boolean} cells */
function checkBlocks(blocks, cells) {
  if (!Array.isArray(blocks) || !blocks.length) throw new TypeError('expected at least one fold block');
  const ids = new Set();
  for (const block of blocks) {
    if (typeof block?.id !== 'string' || !block.id.trim() || ids.has(block.id)) {
      throw new TypeError('fold blocks need unique, nonempty ids');
    }
    ids.add(block.id);
    const { type, x, y, width, height } = block;
    if (typeof type !== 'string' || !type.trim()) throw new TypeError('fold blocks need a type');
    const sizes = [x, y, width, height, x + width, y + height];
    const valid = cells ? Number.isSafeInteger : Number.isFinite;
    if (!sizes.every(valid) || width < 0 || height < 0) {
      throw new RangeError(`invalid fold block bounds in ${cells ? 'whole cells' : 'pixels'}`);
    }
    for (const flag of /** @type {const} */ (['primary', 'visible', 'interactive', 'reading'])) {
      if (block[flag] !== undefined && typeof block[flag] !== 'boolean') {
        throw new TypeError(`${flag} must be a boolean`);
      }
    }
  }
}

/** @param {readonly Readonly<FoldBlock>[]} blocks @param {boolean} [preferH1] */
function primaryIds(blocks, preferH1 = false) {
  const declared = blocks.filter(({ primary }) => primary === true);
  if (declared.length) return new Set(declared.map(({ id }) => id));
  const eligible = blocks.filter(({ primary }) => primary !== false);
  const first = (preferH1 && eligible.find(({ level }) => level === 1)) || eligible[0];
  return new Set(first ? [first.id] : []);
}

/** @param {Readonly<FoldBlock>} block @param {Rect} screen @returns {Edges | null} */
function clipToScreen(block, screen) {
  if (block.visible === false) return null;
  const left = Math.max(block.x, screen.x);
  const right = Math.min(block.x + block.width, screen.x + screen.width);
  const top = Math.max(block.y, screen.y);
  const bottom = Math.min(block.y + block.height, screen.y + screen.height);
  return right > left && bottom > top ? { left, right, top, bottom } : null;
}

/** @param {Readonly<FoldBlock>} block @param {Edges | null} clip @param {number} epsilon @returns {Visibility} */
function blockVisibility(block, clip, epsilon) {
  if (!clip) return { id: block.id, visibility: 'outside', visibleFraction: 0 };
  const { left, right, top, bottom } = clip;
  const full = left - block.x <= epsilon && block.x + block.width - right <= epsilon
    && top - block.y <= epsilon && block.y + block.height - bottom <= epsilon;
  const fraction = Math.min(1, (right - left) / block.width) * Math.min(1, (bottom - top) / block.height);
  return { id: block.id, visibility: full ? 'full' : 'clipped', visibleFraction: full ? 1 : fraction };
}

/** Sweep vertical strips and merge their occupied intervals, counting overlaps once.
 * @param {Edges[]} rects @param {Rect} screen
 */
function readingDensity(rects, screen) {
  const cuts = [...new Set(rects.flatMap(({ left, right }) => [left, right]))].sort((a, b) => a - b);
  rects.sort((a, b) => a.top - b.top);
  let ratio = 0;
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1], end = cuts[i];
    let occupied = 0, lastBottom = screen.y;
    for (const { left, right, top, bottom } of rects) {
      if (left >= end || right <= start) continue;
      occupied += Math.max(0, bottom - Math.max(top, lastBottom));
      lastBottom = Math.max(lastBottom, bottom);
    }
    ratio += ((end - start) / screen.width) * (occupied / screen.height);
  }
  return Math.min(1, ratio);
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
  if (bounds.height === null) throw new RangeError('a fold budget needs a viewport height');
  const firstScreen = { ...bounds, height: bounds.height };
  const cells = unit === 'cell';
  checkBlocks(blocks, cells);
  const headingIds = primaryIds(blocks.filter(({ type }) => type === 'heading'), true);
  const actionIds = primaryIds(blocks.filter(({ type }) => ACTIONS.has(type)));

  /** @type {Visibility[]} */ const heroes = [];
  /** @type {HeadingVisibility[]} */ const headings = [];
  /** @type {ActionVisibility[]} */ const actions = [];
  /** @type {Edges[]} */ const reading = [];
  /** @type {FoldFinding[]} */ const findings = [];

  for (const [index, block] of blocks.entries()) {
    const clip = clipToScreen(block, firstScreen);
    if (clip && (block.reading ?? READING.has(block.type))) reading.push(clip);
    const view = blockVisibility(block, clip, cells ? 0 : PIXEL_EPSILON);
    const shown = view.visibility === 'full';
    const add = (code, message) => findings.push({ code, message, path: `blocks[${index}]`, blockId: block.id });

    if (block.type === 'hero') {
      heroes.push(view);
      if (view.visibleFraction < HERO_MINIMUM) add('hero-visibility', 'Less than half of the hero is in view.');
    } else if (block.type === 'heading') {
      const primary = headingIds.has(block.id);
      headings.push({ ...view, primary });
      if (primary && !shown) add('buried-primary-heading', 'Show the full primary heading in the first screen.');
    } else if (ACTIONS.has(block.type)) {
      const primary = actionIds.has(block.id);
      const reachable = shown && block.interactive !== false;
      actions.push({ ...view, primary, reachable });
      if (primary && !reachable) {
        add('unreachable-primary-cta', 'Keep the full primary action available in the first screen.');
      }
    }
  }

  const density = { ratio: readingDensity(reading, firstScreen), limit: DENSITY_LIMIT };
  if (density.ratio - density.limit > Number.EPSILON * 8) {
    findings.push({ code: 'overcrowded-first-screen', path: 'firstScreen',
      message: 'Reading content occupies more than 75% of the first screen.' });
  }
  return { surface, unit, firstScreen, foldY: firstScreen.y + firstScreen.height,
    heroes, headings, actions, density, findings };
}
