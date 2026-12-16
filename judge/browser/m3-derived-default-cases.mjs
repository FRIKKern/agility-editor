// The pages and planted faults judge/browser/m3-derived-default.test.mjs proves the M0 default with: the dev server's
// start page storing only its wide frame, the same page with a derived { cols: 8 } compact frame, and the frame the M0
// policy starts (initCompactFrame). Each plant is served to Chrome in place of one editor module; each forward breaks
// what the judge is given. Every plant and forward must fail the proof. The page reads run in Chrome.
import { startPage } from '../../scripts/lib/start-page.mjs';
import { chooseCompactMode, initCompactFrame, M0_DEFAULT_POLICY } from '../../src/geometry/compact-policy.js';

export const EDITOR = 'document.querySelector("bp-agility")';
export const CANVAS = `${EDITOR}?.querySelector('[data-slot=agility-canvas]')`;

/**
 * Runs in the page: the grid Chrome laid out. Its column and row tracks from the computed track sizes, and for each
 * item the grid lines it sits on (computed style) and the box Chrome drew, all in page pixels. A gap Chrome does not
 * resolve to pixels (the live page's min(…, 100% / cols)) is the content box's room left over between the tracks.
 * @param {Element} grid @param {[string, Element][]} items
 */
function readGrid(grid, items) {
  const view = grid.ownerDocument.defaultView;
  const style = view.getComputedStyle(grid);
  const px = (/** @type {string} */ name) => parseFloat(style[name]) || 0;
  const rect = grid.getBoundingClientRect();
  const tracks = (/** @type {string} */ list, /** @type {string} */ gap, /** @type {number} */ start,
    /** @type {number} */ room) => {
    const sizes = list.split(' ').map(parseFloat);
    const left = room - sizes.reduce((sum, size) => sum + size, 0);
    const between = /^[\d.]+px$/.test(style[gap]) ? px(gap) : sizes.length > 1 ? left / (sizes.length - 1) : 0;
    let at = start;
    return sizes.map((size) => [at, (at += size + between) - between]);
  };
  const cols = tracks(style.gridTemplateColumns, 'columnGap', rect.left + px('borderLeftWidth') + px('paddingLeft'),
    rect.width - px('borderLeftWidth') - px('paddingLeft') - px('paddingRight') - px('borderRightWidth'));
  const rows = tracks(style.gridTemplateRows, 'rowGap', rect.top + px('borderTopWidth') + px('paddingTop'),
    rect.height - px('borderTopWidth') - px('paddingTop') - px('paddingBottom') - px('borderBottomWidth'));
  return { cols, rows, scroll: view.document.documentElement.scrollWidth - view.innerWidth,
    blocks: items.map(([id, node]) => {
      const item = view.getComputedStyle(node), box = node.getBoundingClientRect();
      return { id, area: [item.gridRowStart, item.gridColumnStart, item.gridRowEnd, item.gridColumnEnd].map(Number),
        box: { x: box.left, y: box.top, w: box.width, h: box.height } };
    }) };
}
export const READ_CANVAS = `(() => {
  const canvas = ${CANVAS};
  const items = [...canvas.querySelectorAll(':scope > [data-block-id]')].map((node) => [node.dataset.blockId, node]);
  return { frame: ${EDITOR}.frame, drawn: canvas.dataset.frame, columns: canvas.dataset.cols,
    painted: Object.fromEntries(items.map(([id, node]) => [id, node.dataset.area])), ...(${readGrid})(canvas, items) };
})()`;
export const READ_LIVE = `(() => {
  const grid = document.querySelector('[data-section].canvas');
  const items = [...grid.children].map((node) => [node.querySelector('[data-block]')?.dataset.block, node]);
  return (${readGrid})(grid, items);
})()`;

/** The dev server's start page, storing only its wide frame. */
export function wideOnly() {
  const section = startPage();
  delete section.layout.frames.compact;
  return section;
}

/** The start page with a derived compact frame: 8 columns, no places of its own. */
export function derived() {
  const section = wideOnly();
  section.layout.frames.compact = { cols: 8 };
  return section;
}

/** The mode both M0 kill-test scores choose, and the frame it starts for the start page. */
export const M0_MODES = [M0_DEFAULT_POLICY.baselineScore, M0_DEFAULT_POLICY.deriverScore].map((score) =>
  chooseCompactMode(score));
export const M0 = initCompactFrame(wideOnly());

/** Replace `from` in a module's text, exactly `count` times, or throw: a plant that changes nothing proves nothing. */
const swap = (/** @type {string} */ from, /** @type {string} */ to, count = 1) => (/** @type {string} */ text) => {
  const found = text.split(from).length - 1;
  if (found !== count) throw new Error(`plant expects ${count} × ${JSON.stringify(from)}, found ${found}`);
  return text.replaceAll(from, to);
};
const SUGGEST = 'export function compactSuggestion(section, wide, cols) {';
const IMPLIED = 'export function isImpliedFrame(section, name) {';

/** Faults in the editor, each served to Chrome in place of the module at `path`, the proof step it must fail and the
 * words of the assertion that fails it. */
export const PLANTS = {
  'the derived frame stacks every block two rows high, not the M0 suggestion': {
    path: '/src/geometry/compact-policy.js', fails: 'draw', said: /canvas: h1 sits on its grid lines/,
    plant: swap(SUGGEST, `${SUGGEST}\n  return Object.fromEntries((section.blocks ?? []).map(({ id }, i) =>
    [id, { area: [2 * i + 1, 1, 2 * i + 3, cols + 1] }]));`),
  },
  'the derived frame keeps the wide reading order but drops the wide heights': {
    path: '/src/geometry/compact-policy.js', fails: 'draw', said: /canvas: h1 sits on its grid lines/,
    plant: swap(SUGGEST, `${SUGGEST}\n  return Object.fromEntries((section.blocks ?? []).map(({ id }, i) =>
    [id, { area: [i + 1, 1, i + 2, cols + 1] }]));`),
  },
  'a wide-only section implies no compact frame and draws wide on a phone': {
    path: '/src/model/place.js', fails: 'draw', said: /^switched to Compact: Compact/,
    plant: swap(IMPLIED, `${IMPLIED}\n  return false;`),
  },
  'the Undo of an edit that stored the frame keeps { cols: 8 }': {
    path: '/src/ops/place.js', fails: 'edit', said: /^Undo leaves the section wide-only exactly/,
    plant: swap('...(implied && { implied: true })', '...{}', 2),
  },
  'Reset keeps the pinned places': {
    path: '/src/ops/place.js', fails: 'pin', said: /^Reset returns to the \{ cols: 8 \} derived default/,
    plant: swap('if (places === undefined) places = op.pin === null ? null : f.places;',
      'if (places === undefined) places = f.places;'),
  },
};

/** @param {any} input @param {string} kind @param {number} w */
const boxesOf = (input, kind, w) => input[kind].phone[w].boxes;
/** Faults in what the judge is given, each a measured input changed one way. */
export const PLANTED_FORWARDS = {
  'the canvas draws a compact block 12 px right of where /live draws it': (input) => {
    boxesOf(input, 'canvas_frames', 320)[0].x += 12;
    return input;
  },
  'two compact blocks overlap on /live': (input) => {
    const [first, second] = boxesOf(input, 'frames', 480);
    second.y = first.y;
    return input;
  },
  'a compact block runs past its section on /live': (input) => {
    boxesOf(input, 'frames', 320).at(-1).w += 400;
    return input;
  },
  'a compact block clips its text on /live': (input) => {
    const box = boxesOf(input, 'frames', 320)[0];
    box.content_h = box.h + 8;
    return input;
  },
};
