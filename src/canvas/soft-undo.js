// What an Undo or a Redo changes is seen to change. Without this the page is drawn as it was, in one frame, and the
// author has to look for what went. A block that goes back flies back, over the others, which slide (held-blocks.js).
// Then a line round it fades away, and round a block with other words too: Fluid Editor's flash (app/src/undo-reveal.js
// and `fe-undo-flash` in editor-frame.css, 2px and .6s ease-out). There the block doesn't fly. Here the line lies close
// round the frame of the chosen one, so that there are never two frames, and comes when the paper has gone.
import { glides, SOFT } from './feel.js';
import { seen, slide } from './held-blocks.js';
import { MOTION } from './motion.js';
import { canvasBlocks } from './roving.js';

/** @typedef {{ was: ReturnType<typeof seen>, order: string[], words: Map<string, string>, scrolled: number }} Before */
/** @type {WeakMap<HTMLElement, Before>} */ const before = new WeakMap();

const idOf = (/** @type {HTMLElement} */ node) => node.dataset.blockId ?? '';
const wordsOf = (/** @type {HTMLElement} */ node) => node.firstElementChild?.textContent ?? '';

/** The fewest blocks that have moved past the others: all but the longest run that kept its order.
 * @param {string[]} was @param {string[]} now @returns {string[]} */
export function movedOf(was, now) {
  const both = now.filter((id) => was.includes(id)), at = both.map((id) => was.indexOf(id));
  const long = at.map(() => 1), from = at.map(() => -1);
  let best = -1;
  for (let i = 0; i < at.length; i++) {
    for (let j = 0; j < i; j++) if (at[j] < at[i] && long[j] + 1 > long[i]) [long[i], from[i]] = [long[j] + 1, j];
    if (best < 0 || long[i] > long[best]) best = i;
  }
  const stay = new Set();
  for (let i = best; i >= 0; i = from[i]) stay.add(both[i]);
  return both.filter((id) => !stay.has(id));
}

/** The step is about to be drawn. @param {HTMLElement | null} canvas */
export function rememberPage(canvas) {
  if (!canvas || !glides(canvas.ownerDocument)) return;
  const nodes = canvasBlocks(canvas);
  before.set(canvas, { was: seen(canvas), order: nodes.map(idOf), words: new Map(nodes.map((n) => [idOf(n), wordsOf(n)])),
    scrolled: canvas.ownerDocument.defaultView?.scrollY ?? 0 });
}

/** It is drawn, and the page has scrolled if it had to. @param {HTMLElement} canvas */
export function showUndone(canvas) {
  const then = before.get(canvas), win = canvas.ownerDocument.defaultView;
  before.delete(canvas);
  if (!then) return;
  const nodes = canvasBlocks(canvas), moved = movedOf(then.order, nodes.map(idOf));
  // Where two have changed places either can have gone past the other. The one that is chosen was the one moved.
  const chosen = nodes.filter((node) => node.getAttribute('aria-selected') === 'true').map(idOf);
  const flies = moved.length === 1 && chosen.length === 1
    && Math.abs(then.order.indexOf(moved[0]) - then.order.indexOf(chosen[0])) === 1
    && Math.abs(nodes.findIndex((n) => idOf(n) === moved[0]) - nodes.findIndex((n) => idOf(n) === chosen[0])) === 1
    ? chosen : moved;
  // They go on the page: what the window has scrolled isn't a way they have gone.
  const down = (win?.scrollY ?? 0) - then.scrolled;
  const was = new Map([...then.was].map(([id, { left, right, top, bottom }]) =>
    [id, { left, right, top: top - down, bottom: bottom - down }]));
  slide(canvas, was, new Set(flies), { ...MOTION, sheetWaits: MOTION.land });
  for (const node of nodes) {
    const id = idOf(node), flew = flies.includes(id), other = then.words.get(id) !== wordsOf(node);
    if (!flew && !other) continue;
    node.animate?.([{ outline: '2px solid var(--ui-ring-border)', outlineOffset: '0' },
      { outline: '2px solid transparent', outlineOffset: '0' }],
    { duration: SOFT.flash, easing: 'ease-out', delay: flew ? MOTION.land + MOTION.sheetGoes : 0 });
  }
}
