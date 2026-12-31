// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: updateResize's held block, whose own box follows the pointer while its place on the grid steps. There it is
// taken out of the grid. Here the rows are kept as high as they are drawn, so the block can be any size and nothing
// else moves until it is let go. Its words break as they will, and a picture keeps its shape: its height comes from its
// width. Only what is seen: nothing here is stored.
import { articleFlow } from './article-order.js';
import { pageShown } from './composing.js';
import { endFlight } from './flights.js';
import { seen, slide } from './held-blocks.js';
import { isCalm, MOTION } from './motion.js';
import { whenAnswered } from './when-answered.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */

/** What a pull at handle `dir` changes. In an article a picture's height comes from its width. More rows would show
 * nothing, and run into those of the next block, and then no block could pass another.
 * @param {import('../model/types.js').Section} section @param {string} frame @param {string} id
 * @param {string | undefined} dir */
export const pulledBy = (section, frame, id, dir) => dir && frame === 'wide' && articleFlow(section, frame, id)
  && section.blocks.find((block) => block.id === id)?.type === 'figure' ? dir.replace('s', '') : dir;

/** How far words are set in (--inset, ./prose.js), which goes by the width of the block's place on the grid.
 * @param {number} width */
const inset = (width) => 'calc(var(--agility-gutter, var(--pad)) + '
  + `max(0px, ${width / 2}px - var(--pad) - var(--agility-column) / 2))`;

/** What a picture's block shows: the picture, and the words under it. @param {Element | null | undefined} node */
const partsOf = (node) => node?.firstElementChild?.localName === 'figure'
  ? /** @type {HTMLElement[]} */ ([...node.firstElementChild.children]) : [];

/** The picture goes from the size it had in the hand to the one it got, and its words go with it.
 * @param {HTMLElement} node @param {DOMRect[]} was */
function settle(node, was) {
  const how = { duration: MOTION.settle, easing: MOTION.ease }, parts = partsOf(node);
  const moves = parts.map((part, i) => ({ part, from: was[i], to: part.getBoundingClientRect() }));
  let moved = false;
  for (const { part, from, to } of moves) {
    if (!from || !to.width || !to.height || !part.animate) continue;
    const x = from.left - to.left, y = from.top - to.top, words = part.localName === 'figcaption';
    const wide = words ? 1 : from.width / to.width, high = words ? 1 : from.height / to.height;
    if (Math.hypot(x, y) < 1 && Math.abs(from.width - to.width) < 1 && Math.abs(from.height - to.height) < 1) continue;
    moved = true;
    part.animate([{ transformOrigin: '0 0', transform: `translate(${x}px, ${y}px) scale(${wide}, ${high})` },
      { transformOrigin: '0 0', transform: 'none' }], how);
  }
  if (!moved) return;
  // The frame round the chosen block and its handles come when it is still. Its paper would hide words that glide by.
  const clear = { backgroundColor: 'transparent', zIndex: 2147483645, borderColor: 'transparent' };
  node.animate([clear, clear], how);
  for (const part of node.querySelectorAll('[data-resize]')) part.animate([{ opacity: 0 }, { opacity: 0 }], how);
}

/** Takes an edge or a corner of `node` in the hand. @param {HTMLElement} canvas @param {HTMLElement} node
 * @param {string} dir which one */
function holdSize(canvas, node, dir) {
  const page = pageShown(canvas);
  const win = canvas.ownerDocument.defaultView, id = node.dataset?.blockId ?? '';
  // Dropped just now, it is at its place at once.
  endFlight(node);
  const old = { rows: canvas.style.gridTemplateRows ?? '', look: node.style.cssText ?? '' };
  const article = canvas.hasAttribute?.('data-article');
  const rows = win?.getComputedStyle(canvas).gridTemplateRows ?? '', high = node.getBoundingClientRect().height;
  /** @type {{ x: number, y: number, width: number, height: number } | undefined} */ let last;
  /** @type {number | undefined} */ let least;
  /** @type {(() => void) | undefined} */ let stopWaiting;

  /** @param {number} floor */
  function draw(floor) {
    const { x, y, width } = /** @type {NonNullable<typeof last>} */ (last);
    canvas.style.gridTemplateRows = rows;
    Object.assign(node.style, { position: 'relative', boxSizing: 'border-box', justifySelf: 'start', alignSelf: 'start',
      left: `${x}px`, top: `${y}px`, width: `${width}px`, height: 'auto', minHeight: `${floor}px`,
      opacity: '1', zIndex: '2147483646', outline: '1px dashed var(--ui-ring-border)' });
    if (article) node.style.setProperty('--inset', inset(width));
  }

  function release() {
    stopWaiting?.();
    stopWaiting = undefined;
    canvas.style.gridTemplateRows = old.rows;
    // Drawn anew round an open text (./kept-text.js), it has its place on the page already, and no size of the hand.
    if (node.style.width) node.style.cssText = old.look;
  }

  return {
    /** @param {Box} box the size the hand asks for @param {Box} home the one it had, both on the grid
     * @param {Box} offset from the box on the grid to the block as it is drawn */
    pull(box, home, offset) {
      last = { x: box.x - home.x, y: box.y - home.y, width: box.width + offset.width,
        height: box.height + offset.height };
      if (least === undefined) {
        // Higher than what is in it, it is held up by its rows or a neighbour, and stays so when only its side is
        // pulled. Else its height goes by its width.
        const { width } = last;
        last.width = home.width + offset.width;
        draw(0);
        least = high - node.getBoundingClientRect().height > 1 ? high : 0;
        last.width = width;
      }
      // Never lower than what is in it.
      draw(dir.includes('s') ? last.height : least);
    },
    /** It is let go. `store` stores the new size; without it the block gets its old one back.
     * @param {() => void} [store] @param {() => boolean} [waits] whether an app has it, and hasn't answered */
    letGo(store, waits) {
      const was = seen(canvas), parts = partsOf(node).map((part) => part.getBoundingClientRect());
      const floor = Number.parseFloat(node.style.minHeight) || 0, end = canvas.getBoundingClientRect().bottom;
      was.delete(id);
      // The page is itself again before anything is stored, so what measures it then measures the page.
      release();
      store?.();
      // Until the app has answered it stays as it was let go.
      const again = !!(store && last && node.isConnected && waits?.());
      if (again) draw(floor);
      stopWaiting = whenAnswered(canvas, node, store && waits, (late) => {
        // Else it was itself again above, and may have got a new place since, by a key for one.
        if (again) release();
        if (page !== pageShown(canvas) || isCalm(canvas.ownerDocument)) return;
        // As it is seen: at the foot of the page the shorter page has scrolled up by itself, and that isn't done twice.
        const shorter = end - canvas.getBoundingClientRect().bottom;
        slide(canvas, was, new Set(), late);
        // What stands after the page comes up with its last words. At once, and they would glide over it.
        if (shorter >= 1) {
          canvas.animate?.([{ marginBottom: `${shorter}px` }, { marginBottom: '0px' }],
            { duration: MOTION.makeRoom, easing: MOTION.ease, composite: 'add' });
        }
        const now = /** @type {HTMLElement[]} */ ([...canvas.children]).find(({ dataset }) => dataset.blockId === id);
        if (now) settle(now, parts);
      });
    },
  };
}

/** The block itself has the size of the hand, with the dashed line round it. The box that is there while something is
 * pulled (./ghosts.js) says what the hand asks for, and isn't seen.
 * @param {HTMLElement} canvas @param {import('./pointer.js').Press} press */
export function pullSize(canvas, press) {
  const { state, previews: [{ node, home, offset, ghost }] } = press;
  if (!state || !('dir' in state) || !ghost) return;
  press.size ??= holdSize(canvas, node, state.dir);
  ghost.style.border = '0';
  press.size.pull(state.ghost, home, offset);
}

/** @typedef {ReturnType<typeof holdSize>} Size */
