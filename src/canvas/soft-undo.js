// A move that is taken back, or done again, is seen to go: the block flies from where it is to where it goes, on the
// same paper, with the same shade and in the same time as one that is let go (glide.js), and the others slide. Without
// this the page is drawn as it was, in one frame, and the author has to look for what went. The history and the page
// are changed before anything moves, so whatever comes in between only has to end the movement.
import { blocksOf, boxOf, idOf } from './card.js';
import { endLanding, seen, slide } from './glide.js';
import { DRAG, isCalm } from './motion.js';

/** Each block's place in the grid, by its id, in the order of the page. @typedef {Map<string, string>} Areas */
/** @type {WeakMap<HTMLElement, { was: ReturnType<typeof seen>, areas: Areas, left: number, top: number }>} */
const before = new WeakMap();
/** @type {WeakMap<HTMLElement, () => void>} */ const flights = new WeakMap();

/** The steps a move is made of, in an article and on a grid. A new size is a `place` too (`isMove`). */
const MOVES = ['move-block', 'place', 'set-compact-order', 'pin-frame'];
/** What ends a flight. What the author does next is done to a page that stands still. */
const ENDS = ['keydown', 'beforeinput', 'pointerdown', 'scroll', 'resize'];

/** @param {HTMLElement} canvas @returns {Areas} */
const areasOf = (canvas) => new Map(blocksOf(canvas).map((node) => [idOf(node), node.dataset.area ?? '']));

/** Whether `ids` have gone to another place, and are as large as they were.
 * @param {Areas} was @param {Areas} now @param {string[]} ids */
export function isMove(was, now, ids) {
  if (!ids.length || was.size !== now.size || !ids.every((id) => was.has(id) && now.has(id))) return false;
  if ([...was.keys()].join('\0') !== [...now.keys()].join('\0')) return true;
  const size = (/** @type {string | undefined} */ area = '') => {
    const [top, left, bottom, right] = area.split(',').map(Number);
    return `${bottom - top},${right - left}`;
  };
  return ids.every((id) => size(was.get(id)) === size(now.get(id))) && ids.some((id) => was.get(id) !== now.get(id));
}

/** Every block is at its place, without paper, and the line round the chosen one is seen.
 * @param {HTMLElement} canvas */
function stand(canvas) {
  blocksOf(canvas).forEach(endLanding);
  for (const line of canvas.querySelectorAll('[data-slot="agility-chosen"]')) {
    for (const one of line.getAnimations?.() ?? []) one.cancel();
  }
}

/** All that glides is where it goes, at once. @param {HTMLElement | null} canvas */
export function endFlight(canvas) {
  if (canvas) flights.get(canvas)?.();
}

/** A step is about to be drawn. @param {HTMLElement | null} canvas */
export function rememberPage(canvas) {
  if (typeof canvas?.animate !== 'function') return;
  endFlight(canvas);
  // Also what still lands from a drag: the step begins where that ends.
  stand(canvas);
  before.delete(canvas);
  // What is in the hand flies home by itself (held-blocks.js).
  if (isCalm(canvas.ownerDocument) || canvas.parentElement?.querySelector('[data-held]')) return;
  const { left, top } = canvas.getBoundingClientRect();
  before.set(canvas, { was: seen(canvas), areas: areasOf(canvas), left, top });
}

/** An Undo or a Redo is drawn, and the page has scrolled if it had to. @param {HTMLElement} canvas
 * @param {string[]} ids what is chosen now: the step chooses what it moved @param {{ op: string }[]} [ops] */
export function showMoved(canvas, ids, ops = []) {
  const then = before.get(canvas), win = canvas.ownerDocument.defaultView;
  before.delete(canvas);
  if (!then || !win || !ops.every(({ op }) => MOVES.includes(op)) || !isMove(then.areas, areasOf(canvas), ids)) return;
  const { left, top } = canvas.getBoundingClientRect(), held = new Set(ids);
  // Where it goes is out of sight, as after a press on Undo in the bar: there is nothing to follow it to.
  if (!blocksOf(canvas).some((node) => {
    const at = held.has(idOf(node)) && boxOf(node);
    return at && at.bottom > 0 && at.top < win.innerHeight;
  })) return;
  // They go on the page: what the window has scrolled isn't a way they have gone.
  const x = left - then.left, y = top - then.top;
  const was = new Map([...then.was].map(([id, at]) =>
    [id, { left: at.left + x, right: at.right + x, top: at.top + y, bottom: at.bottom + y }]));
  slide(canvas, was, held, DRAG);

  function off() {
    for (const type of ENDS) win?.removeEventListener(type, end, true);
    if (flights.get(canvas) === finish) flights.delete(canvas);
  }
  function finish() {
    off();
    stand(canvas);
  }
  /** @param {Event} ev */
  function end(ev) {
    // The browser tells of the step's own scrolling a frame later. That is counted already.
    if (ev.type === 'scroll' && Math.abs(canvas.getBoundingClientRect().top - top) < 1) return;
    finish();
  }
  flights.set(canvas, finish);
  for (const type of ENDS) win.addEventListener(type, end, true);
  win.setTimeout(off, Math.max(DRAG.land, DRAG.makeRoom) + DRAG.sheetGoes);
}
