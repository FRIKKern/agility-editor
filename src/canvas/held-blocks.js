// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: updateMove's held block, and the Layers list's row, whose copy follows the pointer and flies home while
// the others slide. There the block itself is moved. Here a picture of it is, over the whole page, since the block's
// own box is measured to find the place under the pointer: it stays, dashed, where the block was. An app may have to
// approve the drop, and until it does the picture stays where it was let go. Only what is seen: nothing here is stored.
// On purpose it follows the hand further than Fluid, which stops the block at its grid. At 1440 px:
// the hand 330 px down, the block 316 (its grid grows), 330 px up, the block 39, and 250 px to the right, the block
// 107. A grid that is an article ends right under its last words, so the hand lost it here on every short page.
// The pointer alone says where it lands (article-flow.js).
import { dragAxis } from '../core/gesture/drag-axis.js';
import { ABOVE, blocksOf, boxOf, contentOf, emptyLike, idOf, isWords, picture, SIDE } from './card.js';
import { letPageStand } from './drop-in-sight.js';
import { endLanding, seen, slide } from './glide.js';
import { DRAG } from './motion.js';
import { whenAnswered } from './when-answered.js';

/** @typedef {import('./card.js').Edges} Edges */
/** `BESIDE`: how much of a level line is seen beside the sheet, in px, `RIM`: and how near the window's edge that may
 * come. `PAST`: how much of an upright line is seen above it and below. */
const BESIDE = 24, RIM = 4, PAST = 12;
const ON_TOP = '2147483647', UNDER = '2147483646';

/** Takes `nodes` in the hand. @param {HTMLElement} canvas @param {HTMLElement[]} nodes @param {boolean} copy they stay
 * where they are, and what is let go is new */
export function holdBlocks(canvas, nodes, copy) {
  const win = canvas.ownerDocument.defaultView, held = new Set(nodes.map(idOf));
  const start = win?.scrollY ?? 0, scrolled = () => (win?.scrollY ?? 0) - start;
  nodes.forEach(endLanding);
  const layer = emptyLike(canvas);
  layer.dataset.held = '';
  Object.assign(layer.style, { position: 'fixed', zIndex: ON_TOP, willChange: 'transform' });
  canvas.after(layer);
  const copies = nodes.map((node) => picture(layer, node));
  const parts = nodes.flatMap((node) => {
    const content = contentOf(node), at = boxOf(content), own = boxOf(node);
    return content && at && own ? [{ at, own, words: isWords(content) }] : [];
  });
  // Between these a level line comes out on both sides of what is in the hand.
  const beside = { left: Math.max(RIM, Math.min(...parts.map(({ at }) => at.left)) - SIDE - BESIDE),
    right: Math.min((win?.innerWidth ?? Infinity) - RIM,
      Math.max(...parts.map(({ at }) => at.right)) + SIDE + BESIDE) };
  // For the frame (ghosts.js), and for a line over a picture in the hand, or over the page (landing-line.js). It stands
  // on the page, and scrolls with it.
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
    slide(canvas, was, held, DRAG);
  }

  return {
    above,
    pictures: parts.some(({ words }) => !words),
    /** How far a level line must reach, unless only pictures are in the hand: then it lies over them. */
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
      const was = seen(canvas), landed = store && letPageStand(canvas);
      for (const frame of above.querySelectorAll('[data-ahead]')) frame.remove();
      store?.();
      stopWaiting = whenAnswered(canvas, nodes[0], store && waits, () => { land(was); landed?.(); });
    },
    release,
  };
}
