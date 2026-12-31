// The canvas is one Tab stop. Navigation and position counts follow document order in article flow,
// even when Compact has its own composition. In a free grid, use drawn order (row then column).
// The focused block, first selected block or first block holds tabindex 0. All others hold -1.
// Up and Down visit neighbours, Home and End the extremes. Left and Right visit blocks beside
// the current one on overlapping rows. A key with nowhere to go does nothing.
// The state is in words because a group has no selected state that assistive tech reads (aria-selected is not
// allowed on it), and the block has to stay a group: it holds its own controls and editable text.
// Every node is read through roving-read.js, with built-ins taken at load: one read of each member a call needs, no
// planted prototype member, setter or replaced built-in decides a block, its place or a note, and a node a trap makes
// unreadable gives no block, no target and no change, never a thrown TypeError.
import { planNotes } from './roving-notes.js';
import { areaOf, invoke, isObject, items, later, member, numberOf, plan, put, runPlan, sized } from './roving-read.js';

const apply = Reflect.apply;

const BLOCK = '[data-slot="agility-block"]';
const KEYS = Object.freeze({ __proto__: null, ArrowUp: true, ArrowDown: true, ArrowLeft: true, ArrowRight: true,
  Home: true, End: true });
const MOVE = 'Space Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown';
const RESIZE = 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown';
/** What the canvas says about its keys, for its description. */
export const CANVAS_KEYS = 'Arrow keys go from block to block, Home and End to the first and last. '
  + 'Enter or F2 edits the block when possible. Alt with an arrow key moves it, or Space lifts it to move with arrows. '
  + 'Shift with an arrow key resizes it. In an article, Shift with Up or Down selects more blocks instead, '
  + 'and Alt with Up or Down moves them together. Alt and Shift with Up or Down changes the height there, '
  + 'as long as no other block is covered. With several blocks selected, Escape goes back to one.';

/** A selected block's state: 'selected', or 'selected with 1 other' when more blocks are selected.
 * @param {number} others */
const selectedWith = (others) => `selected${others < 1 ? '' : ` with ${others} other${others > 1 ? 's' : ''}`}`;

/** The keys a block lists in aria-keyshortcuts: only a placed block moves and resizes, and only one in a frame of
 * more than one column has Shift+F2 for its width.
 * @param {boolean} placed @param {number} cols */
function blockShortcuts(placed, cols) {
  if (!placed) return 'Enter F2';
  return `Enter F2 ${MOVE} ${RESIZE}${cols > 1 ? ' Shift+F2' : ''}`;
}

/** @typedef {{ node: HTMLElement, area: number[], attr: (name: string) => unknown }} Drawn */

/** A node's getAttribute, looked up once, as a function of the name. @param {unknown} node
 * @returns {(name: string) => unknown} */
function attrsOf(node) {
  const get = member(node, 'getAttribute');
  return (name) => typeof get === 'function' ? apply(get, node, [name]) : null;
}

/** One block as read once: the node, its area, and its getAttribute, taken once. @param {object} node
 * @returns {Drawn} */
function drawnOf(node) {
  const attr = attrsOf(node);
  const drawn = { __proto__: null, node, area: areaOf(attr('data-area')), attr };
  return /** @type {Drawn} */ (/** @type {unknown} */ (drawn));
}

/** The canvas's blocks in the page's order, each read once. @param {unknown} canvas @returns {Drawn[]} */
function readBlocks(canvas, all = false) {
  const kids = items(member(canvas, 'childNodes'));
  if (!kids) return /** @type {Drawn[]} */ (sized(0));
  const found = sized(kids.length);
  let n = 0;
  for (let i = 0; i < kids.length; i++) {
    const kid = kids[i];
    if (!isObject(kid) || invoke(kid, 'matches', [BLOCK]) !== true) continue;
    const block = drawnOf(kid);
    if (all || block.attr('aria-hidden') !== 'true') put(found, n++, block);
  }
  const out = sized(n);
  for (let i = 0; i < n; i++) put(out, i, found[i]);
  return /** @type {Drawn[]} */ (out);
}

/** Whether `a` is drawn after `b`: a later starting row, or the same row and a later column. @param {Drawn} a
 * @param {Drawn} b */
const after = (a, b) => (a.area[0] - b.area[0] || a.area[1] - b.area[1]) > 0;

/** Blocks by the row they start on, then the column, then the page's order on a tie: a stable bottom-up merge sort,
 * so even the longest list items() takes is O(n log n) steps. @param {Drawn[]} blocks @returns {Drawn[]} */
function byDrawnOrder(blocks) {
  const n = blocks.length;
  let from = blocks, to = /** @type {Drawn[]} */ (sized(n));
  for (let width = 1; width < n; width *= 2) {
    for (let lo = 0; lo < n; lo += 2 * width) {
      const mid = lo + width < n ? lo + width : n, hi = mid + width < n ? mid + width : n;
      for (let i = lo, j = mid, k = lo; k < hi; k++) {
        put(to, k, i < mid && (j >= hi || !after(from[i], from[j])) ? from[i++] : from[j++]);
      }
    }
    const done = to;
    to = from;
    from = done;
  }
  return from;
}

/** The blocks in the order keys walk: the page's order in article flow (data-article-flow on the canvas), else drawn
 * order. @param {Drawn[]} blocks @param {(name: string) => unknown} attr */
const walkOrder = (blocks, attr) => typeof attr('data-article-flow') === 'string' ? blocks : byDrawnOrder(blocks);

/** The canvas's blocks in drawn order, read once; none when the canvas cannot be read. @param {unknown} canvas */
function drawn(canvas) {
  try {
    return byDrawnOrder(readBlocks(canvas));
  } catch {
    return /** @type {Drawn[]} */ (sized(0));
  }
}

/** The canvas's blocks in the order keys walk, read once; none when the canvas cannot be read.
 * @param {unknown} canvas */
function navigation(canvas) {
  try {
    const attr = attrsOf(canvas);
    return walkOrder(readBlocks(canvas), attr);
  } catch {
    return /** @type {Drawn[]} */ (sized(0));
  }
}

/** Only the nodes of `blocks`, as a fresh array. @param {Drawn[]} blocks @returns {HTMLElement[]} */
function nodesOf(blocks) {
  const out = sized(blocks.length);
  for (let i = 0; i < blocks.length; i++) put(out, i, blocks[i].node);
  return /** @type {HTMLElement[]} */ (out);
}

/** The canvas's blocks in the page's order. @param {HTMLElement} canvas @returns {HTMLElement[]} */
export function canvasBlocks(canvas) {
  try {
    return nodesOf(readBlocks(canvas, true));
  } catch {
    return /** @type {HTMLElement[]} */ (sized(0));
  }
}

/** The canvas's blocks in drawn order: by the row they start on, then the column, then the page's order on a tie.
 * @param {HTMLElement} canvas */
export const drawnBlocks = (canvas) => nodesOf(drawn(canvas));

/** The nearest block beside `from` on side `dir` (1 right, -1 left) whose rows overlap it; the earlier in drawn
 * order on a tie. @param {Drawn[]} blocks @param {Drawn} from @param {1 | -1} dir */
function beside(blocks, from, dir) {
  const r0 = from.area[0], c0 = from.area[1], r1 = from.area[2], c1 = from.area[3];
  /** @type {Drawn | null} */ let best = null, gap = Infinity;
  for (let i = 0; i < blocks.length; i++) {
    const at = blocks[i], s0 = at.area[0], s1 = at.area[2];
    if (at === from || !(s0 < r1 && r0 < s1)) continue;
    const g = dir > 0 ? at.area[1] - c1 : c0 - at.area[3];
    if (g >= 0 && g < gap) { best = at; gap = g; }
  }
  return best;
}

/** Whether `key` is one the canvas uses to move focus. @param {unknown} key */
export const isRovingKey = (key) => typeof key === 'string' && KEYS[key] === true;

/**
 * The block a navigation key takes focus to from `block`, or null when the key is not one or has nowhere to go.
 * @param {HTMLElement} canvas @param {HTMLElement} block @param {string} key
 */
export function rovingTarget(canvas, block, key) {
  if (!isRovingKey(key)) return null;
  const blocks = navigation(canvas), n = blocks.length;
  let at = -1;
  for (let i = 0; i < n && at < 0; i++) if (blocks[i].node === block) at = i;
  if (at < 0) return null;
  const next = key === 'Home' ? blocks[0] : key === 'End' ? blocks[n - 1]
    : key === 'ArrowUp' ? (at > 0 ? blocks[at - 1] : null) : key === 'ArrowDown' ? (at + 1 < n ? blocks[at + 1] : null)
      : beside(blocks, blocks[at], key === 'ArrowRight' ? 1 : -1);
  return next && next.node !== block ? next.node : null;
}

/**
 * Gives one block tabindex 0 and the rest -1, lists each block's keys, and describes each block by its place, its
 * selection and its own note. Everything is read first and each member looked up once per node; only then is the
 * page changed, so a canvas or node that cannot be read changes nothing.
 * @param {HTMLElement} canvas
 */
export function syncRoving(canvas) {
  try {
    const own = attrsOf(canvas), blocks = walkOrder(readBlocks(canvas), own), n = blocks.length;
    const doc = member(canvas, 'ownerDocument'), active = member(doc, 'activeElement');
    const picked = sized(n);
    let count = 0, stop = -1, first = -1;
    for (let i = 0; i < n; i++) {
      const on = blocks[i].attr('aria-selected') === 'true';
      put(picked, i, on);
      if (on) { count++; if (first < 0) first = i; }
    }
    for (let i = 0; i < n && stop < 0; i++) {
      const node = blocks[i].node;
      if (node === active || invoke(node, 'contains', [active]) === true) stop = i;
    }
    if (stop < 0) stop = first < 0 ? 0 : first;
    const cols = numberOf(own('data-cols'));
    const writes = plan(), list = planNotes(canvas, doc, n, writes);
    if (!list) return;
    for (let i = 0; i < n; i++) {
      const node = blocks[i].node, attr = blocks[i].attr, set = member(node, 'setAttribute');
      const keys = blockShortcuts(invoke(node, 'hasAttribute', ['data-arrangeable']) === true, cols);
      const words = attr('aria-description'), note = list[i];
      const selected = picked[i] !== true ? '' : `, ${selectedWith(count - 1)}`;
      const text = `${i + 1} of ${n}${selected}${typeof words === 'string' && words ? `. ${words}` : ''}`;
      later(writes, set, node, ['tabindex', i === stop ? '0' : '-1']);
      if (attr('aria-keyshortcuts') !== keys) later(writes, set, node, ['aria-keyshortcuts', keys]);
      if (note.text !== text) {
        if (note.write.data) later(writes, put, undefined, [note.node, 'textContent', text]);
        else later(writes, note.write.fn, note.node, [text]);
      }
      const id = note.id;
      if (typeof id === 'string' && attr('aria-describedby') !== id) later(writes, set, node, ['aria-describedby', id]);
    }
    runPlan(writes);
  } catch {
    // An unreadable canvas or node: nothing more is changed, and what was thrown is left alone.
  }
}
