// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: updateMove's held block, and the Layers list's row, whose copy follows the pointer and flies home while
// the others slide. There the block itself is moved. Here a picture of it is, over the whole page, since the block's
// own box is measured to find the place under the pointer: it stays, dashed, where the block was. An app may have to
// approve the drop, and until it does the picture stays where it was let go. Only what is seen: nothing here is stored.
// On purpose it follows the hand further than Fluid does. Fluid stops the block at its grid. Measured there at 1440 px,
// one shape: the hand 330 px down, the block 316 (its grid grows downwards), 330 px up, the block 39, and 250 px to
// the right, the block 107. A grid that is an article ends right under its last words, so here the hand lost the block
// on every short page. Where it lands goes by the pointer alone (article-flow.js), not by this picture.
import { dragAxis } from '../core/gesture/drag-axis.js';
import { isCalm, MOTION } from './motion.js';
import { PAPER } from './prose.js';
import { whenAnswered } from './when-answered.js';

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Edges */
/** The air on the sheet round the words, in px. `BESIDE`: how much of a level line is seen beside it, `RIM`: and how
 * near the window's edge that may come. `PAST`: how much of an upright line is seen above it and below. */
const SIDE = 16, ABOVE = 12, BESIDE = 24, RIM = 4, PAST = 12;
const ON_TOP = '2147483647', UNDER = '2147483646';
const LAYER = { position: 'fixed', left: '0', top: '0', height: '0', minHeight: '0', margin: '0', padding: '0',
  border: '0', display: 'block', background: 'none', overflow: 'visible', zIndex: ON_TOP, pointerEvents: 'none',
  willChange: 'transform' };

const contentOf = (/** @type {Element} */ node) => /** @type {HTMLElement | null} */ (node.firstElementChild);
const idOf = (/** @type {HTMLElement} */ node) => node.dataset.blockId ?? '';
const isWords = (/** @type {Element} */ content) => /^(p|h\d|ul|ol|blockquote)$/.test(content?.localName);
/** @param {HTMLElement} canvas */
const blocksOf = (canvas) => /** @type {HTMLElement[]} */ ([...canvas.querySelectorAll('[data-slot="agility-block"]')]);
/** @param {Element | null} node @returns {Edges | undefined} */
const boxOf = (node) => node?.getBoundingClientRect();

/** The sheet of paper that carried words lie on, so that they aren't read together with what is under them. In the dark
 * a shadow isn't seen, so there the sheet is a little lighter than the page. In forced colours only its edge is left.
 * @param {Element} words @param {Edges} at where they are @param {Edges} box their block @param {HTMLElement} [node] */
function sheetFor(words, at, box, node) {
  const sheet = words.ownerDocument.createElement('div');
  sheet.setAttribute('aria-hidden', 'true');
  Object.assign(sheet.style, { position: 'absolute', boxSizing: 'border-box', pointerEvents: 'none',
    left: `${at.left - box.left - (node?.clientLeft ?? 0) - SIDE}px`, width: `${at.right - at.left + 2 * SIDE}px`,
    top: `${at.top - box.top - (node?.clientTop ?? 0) - ABOVE}px`, height: `${at.bottom - at.top + 2 * ABOVE}px`,
    background: `light-dark(${PAPER}, var(--ui-muted-hover, var(--ui-muted)))`, borderRadius: '6px',
    border: '1px solid var(--ui-border)', boxShadow: '0 4px 14px -4px var(--ui-ring)' });
  return sheet;
}

/** The blocks go from where they were seen to where they are now. All are read before any is moved, so the page is
 * laid out once. @param {HTMLElement} canvas @param {Map<string, Edges>} was @param {Set<string>} held */
export function slide(canvas, was, held) {
  const { innerHeight = 0 } = canvas.ownerDocument.defaultView ?? {};
  if (isCalm(canvas.ownerDocument)) return;
  const moves = blocksOf(canvas).flatMap((node) => {
    const from = was.get(idOf(node)), content = contentOf(node), to = boxOf(content);
    const box = boxOf(node);
    if (!from || !to || !box || !content.animate) return [];
    const x = from.left - to.left, y = from.top - to.top;
    const seen = [from, to].some(({ top, bottom }) => bottom > 0 && top < innerHeight);
    return seen && Math.hypot(x, y) >= 1 ? [{ node, content, box, to, x, y, carried: held.has(idOf(node)) }] : [];
  });
  for (const { node, content, box, to, x, y, carried } of moves) {
    const how = { duration: carried ? MOTION.land : MOTION.makeRoom, easing: MOTION.ease };
    const fly = [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }];
    content.animate(fly, how);
    // A block's box is as opaque as the page, and stands where the block will be: it would hide words that glide by.
    // The frame round the chosen one and its handles come when it has landed.
    const clear = { backgroundColor: 'transparent', ...carried && { zIndex: 2147483645, borderColor: 'transparent' } };
    node.animate([clear, clear], how);
    if (!carried) continue;
    for (const part of node.querySelectorAll('[data-resize]')) part.animate([{ opacity: 0 }, { opacity: 0 }], how);
    if (!isWords(content)) continue;
    const sheet = sheetFor(content, to, box, node);
    sheet.style.zIndex = '-1';
    node.append(sheet);
    sheet.animate(fly, how);
    const goes = { duration: MOTION.sheetGoes, delay: MOTION.land, fill: /** @type {const} */ ('forwards') };
    sheet.animate([{ opacity: 1 }, { opacity: 0 }], goes).onfinish = () => sheet.remove();
  }
}

/** Where each block is seen. @param {HTMLElement} canvas @returns {Map<string, Edges>} */
export const seen = (canvas) => new Map(blocksOf(canvas).flatMap((node) => {
  const box = boxOf(contentOf(node));
  return box ? [[idOf(node), box]] : [];
}));

/** A picture of `node` in `layer`. @param {HTMLElement} layer
 * @param {{ node: HTMLElement, own: DOMRect, at: Edges, words: boolean }} read */
function picture(layer, { node, own: box, at, words }) {
  const copy = /** @type {HTMLElement} */ (node.cloneNode(true));
  // What is written and not yet in the page isn't cloned.
  const texts = node.querySelectorAll('textarea, input');
  copy.querySelectorAll('textarea, input').forEach((text, i) => {
    /** @type {HTMLInputElement} */ (text).value = /** @type {HTMLInputElement} */ (texts[i]).value;
  });
  copy.removeAttribute('data-selected');
  copy.setAttribute('aria-selected', 'false');
  // A place as wide as the block's own: its measures in per cent go by that.
  const place = node.ownerDocument.createElement('div');
  Object.assign(place.style, { position: 'absolute', left: `${box.left}px`, top: `${box.top}px`,
    width: `${box.width}px` });
  Object.assign(copy.style, { boxSizing: 'border-box', margin: '0', gridArea: 'auto', background: 'none',
    height: `${box.height}px` });
  // An article gives its own blocks their column, and the words under a picture their type (../chrome/layout.css).
  const { article } = layer.dataset;
  if (article !== undefined) place.dataset.article = article;
  if (words) place.append(sheetFor(node, at, box));
  // The hand has it: neither its handle nor those of its size.
  for (const part of copy.querySelectorAll('[data-grip], [data-resize]')) part.remove();
  place.append(copy);
  layer.append(place);
  return copy;
}

/** Takes `nodes` in the hand. @param {HTMLElement} canvas @param {HTMLElement[]} nodes @param {boolean} copy they stay
 * where they are, and what is let go is new */
export function holdBlocks(canvas, nodes, copy) {
  const win = canvas.ownerDocument.defaultView, grid = canvas.getBoundingClientRect(), held = new Set(nodes.map(idOf));
  const start = win?.scrollY ?? 0, scrolled = () => (win?.scrollY ?? 0) - start;
  // Read first: a read after a write lays the page out anew.
  const taken = nodes.map((node) => ({ node, own: node.getBoundingClientRect(), at: boxOf(contentOf(node)),
    words: isWords(contentOf(node)) }));
  const parts = taken.filter(({ at }) => at);
  const beside = { left: Math.max(RIM, Math.min(...parts.map(({ at }) => at.left)) - SIDE - BESIDE),
    right: Math.min((win?.innerWidth ?? Infinity) - RIM,
      Math.max(...parts.map(({ at }) => at.right)) + SIDE + BESIDE) };
  // Drawn as the canvas is, with its type and measures, and nothing else of it.
  const layer = /** @type {HTMLElement} */ (canvas.cloneNode(false));
  for (const name of ['id', 'role', 'tabindex', 'aria-label', 'aria-description']) layer.removeAttribute(name);
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  layer.dataset.held = '';
  Object.assign(layer.style, LAYER, { width: `${grid.width}px` });
  canvas.after(layer);
  const copies = taken.map((each) => picture(layer, each));
  // For a line over a picture in the hand, or over the page (landing-line.js). It is on the page, and scrolls with it.
  const above = canvas.ownerDocument.createElement('div');
  above.setAttribute('aria-hidden', 'true');
  above.dataset.above = '';
  Object.assign(above.style, { position: 'absolute', height: '0', width: '0', pointerEvents: 'none',
    zIndex: ON_TOP });
  layer.after(above);
  const old = nodes.map(({ style }) => ({ outline: style.outline, opacity: style.opacity }));
  const show = (/** @type {boolean} */ on) => nodes.forEach((node, i) => {
    Object.assign(node.style, on ? old[i] : { outline: '1px dashed var(--ui-ring-border)', opacity: '1' });
    if (copy) return;
    for (const part of /** @type {Iterable<HTMLElement>} */ (node.children)) {
      part.style.visibility = on ? '' : 'hidden';
    }
  });
  show(false);
  // Laid out here, once. An app may move the editor: then it isn't in the corner.
  const { left, top } = layer.getBoundingClientRect();
  if (left || top) Object.assign(layer.style, { left: `${-left}px`, top: `${-top}px` });
  /** @type {(() => void) | undefined} */ let stopWaiting;

  function release() {
    stopWaiting?.();
    stopWaiting = undefined;
    layer.remove();
    above.remove();
    show(true);
  }

  /** From where they were seen to where they are. @param {Map<string, Edges>} was */
  function land(was) {
    const carried = copies.map((each) => boxOf(contentOf(each)));
    release();
    if (!copy) nodes.forEach((node, i) => { if (carried[i]) was.set(idOf(node), carried[i]); });
    else {
      // The ones that were taken never left. The new ones come from the hand, in the same order.
      held.clear();
      const fresh = blocksOf(canvas).filter((node) => !was.has(idOf(node)));
      fresh.forEach((node, i) => { if (carried[i]) { was.set(idOf(node), carried[i]); held.add(idOf(node)); } });
    }
    slide(canvas, was, held);
  }

  return {
    above,
    pictures: parts.some(({ words }) => !words),
    /** How far a level line must reach to come out on both sides. Over pictures it lies on them. */
    beside: parts.some(({ words }) => words) ? beside : undefined,
    /** How much longer than its block an upright line is, up and down, to come out of the sheet. */
    past: parts.map(({ at, own, words }) => [at.top - own.top, own.bottom - at.bottom]
      .map((air) => words ? Math.max(0, ABOVE + PAST - air) : 0)),
    /** Puts what is in `above` under what is in the hand, or over it. @param {boolean} under */
    lay(under) { above.style.zIndex = under ? UNDER : ON_TOP; },
    /** @param {number} dx @param {number} dy how far the pointer has come in the window @param {boolean} shift */
    follow(dx, dy, shift) {
      const down = scrolled(), axis = dragAxis(dx, dy + down, shift);
      const x = axis === 'cols' ? 0 : dx;
      const y = axis === 'rows' ? 0 : dy + down;
      // On whole pixels of the screen, so the words stay sharp in the hand.
      const dots = win?.devicePixelRatio || 1, whole = (/** @type {number} */ at) => Math.round(at * dots) / dots;
      layer.style.transform = `translate(${whole(x)}px, ${whole(y - down)}px)`;
    },
    /** They are let go. `store` stores the drop; without it they fly home.
     * @param {() => void} [store] @param {() => boolean} [waits] whether an app has the drop, and hasn't answered */
    letGo(store, waits) {
      const was = seen(canvas);
      store?.();
      stopWaiting = whenAnswered(canvas, nodes[0], store && waits, () => land(was));
    },
    release,
  };
}
