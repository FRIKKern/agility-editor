// The canvas is one Tab stop, a composite with a roving tabindex. One block holds tabindex 0: the focused block, else
// the first selected block in drawn order, else the first block. Every other block holds -1, so Tab enters the
// canvas on that block and the next Tab leaves it. Arrows move focus without moving anything: Up and Down go to the
// block before or after in drawn order (top to bottom, then left to right, by where each block is drawn now, so a
// keyboard move changes it), Left and Right to the nearest block beside this one whose rows overlap it, Home and End
// to the first and last drawn block. A key with nowhere to go does nothing.
// Each block's description says where it sits in drawn order ("3 of 12") and whether it is selected, and with how
// many others.
// The state is in words because a group has no selected state that assistive tech reads (aria-selected is not
// allowed on it), and the block has to stay a group: it holds its own controls and editable text.
// Every node is read through roving-read.js, with built-ins taken at load: one read of each member a call needs, no
// planted prototype member, setter or replaced built-in decides a block, its place or a note, and a node a trap makes
// unreadable gives no block, no target and no change, never a thrown TypeError.
import { areaOf, assign, invoke, isObject, items, member, numberOf, put, sized } from './roving-read.js';

const apply = Reflect.apply, SavedWeakMap = WeakMap;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set;


const BLOCK = '[data-slot="agility-block"]';
const SLOT = 'agility-block-positions';
const KEYS = Object.freeze({ __proto__: null, ArrowUp: true, ArrowDown: true, ArrowLeft: true, ArrowRight: true,
  Home: true, End: true });
const MOVE = 'Space Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown';
const RESIZE = 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown';
/** What the canvas says about its keys, for its description. */
export const CANVAS_KEYS = 'Arrow keys go from block to block, Home and End to the first and last. '
  + 'Enter or F2 edits the block. Alt with an arrow key moves it, or Space lifts it to move with arrows. '
  + 'Shift with an arrow key resizes it.';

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

/** One block as read once: the node, its area, and its getAttribute, taken once. @param {object} node
 * @returns {Drawn} */
function drawnOf(node) {
  const get = member(node, 'getAttribute');
  const attr = (/** @type {string} */ name) => typeof get === 'function' ? apply(get, node, [name]) : null;
  const drawn = { __proto__: null, node, area: areaOf(attr('data-area')), attr };
  return /** @type {Drawn} */ (/** @type {unknown} */ (drawn));
}

/** The canvas's blocks in the page's order, each read once. @param {unknown} canvas @returns {Drawn[]} */
function readBlocks(canvas) {
  const kids = items(member(canvas, 'childNodes'));
  if (!kids) return /** @type {Drawn[]} */ (sized(0));
  const found = sized(kids.length);
  let n = 0;
  for (let i = 0; i < kids.length; i++) {
    const kid = kids[i];
    if (isObject(kid) && invoke(kid, 'matches', [BLOCK]) === true) put(found, n++, drawnOf(kid));
  }
  const out = sized(n);
  for (let i = 0; i < n; i++) put(out, i, found[i]);
  return /** @type {Drawn[]} */ (out);
}

/** Blocks by the row they start on, then the column, then the page's order on a tie (a stable insertion sort).
 * @param {Drawn[]} blocks */
function byDrawnOrder(blocks) {
  for (let i = 1; i < blocks.length; i++) {
    const item = blocks[i], r = item.area[0], c = item.area[1];
    let j = i - 1;
    for (; j >= 0 && (blocks[j].area[0] - r || blocks[j].area[1] - c) > 0; j--) put(blocks, j + 1, blocks[j]);
    put(blocks, j + 1, item);
  }
  return blocks;
}

/** The canvas's blocks in drawn order, read once; none when the canvas cannot be read. @param {unknown} canvas */
function drawn(canvas) {
  try {
    return byDrawnOrder(readBlocks(canvas));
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
    return nodesOf(readBlocks(canvas));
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
  const blocks = drawn(canvas), n = blocks.length;
  let at = -1;
  for (let i = 0; i < n && at < 0; i++) if (blocks[i].node === block) at = i;
  if (at < 0) return null;
  const next = key === 'Home' ? blocks[0] : key === 'End' ? blocks[n - 1]
    : key === 'ArrowUp' ? (at > 0 ? blocks[at - 1] : null) : key === 'ArrowDown' ? (at + 1 < n ? blocks[at + 1] : null)
      : beside(blocks, blocks[at], key === 'ArrowRight' ? 1 : -1);
  return next && next.node !== block ? next.node : null;
}

const notes = new SavedWeakMap();
let lastId = 0;

/** A new element of `doc`, or null. @param {unknown} doc @param {string} tag @returns {object | null} */
function made(doc, tag) {
  const node = invoke(doc, 'createElement', [tag]);
  return isObject(node) ? node : null;
}

/** The hidden notes beside the canvas that describe its blocks, one per block; outside the blocks so a block's own
 * words stay its own. @param {HTMLElement} canvas @param {unknown} doc @param {number} count
 * @returns {object[] | null} */
function positionNotes(canvas, doc, count) {
  let box = apply(mapGet, notes, [canvas]);
  if (!box) {
    box = made(doc, 'div');
    if (!box) return null;
    invoke(box, 'setAttribute', ['data-slot', SLOT]);
    invoke(box, 'setAttribute', ['hidden', '']);
    apply(mapSet, notes, [canvas, box]);
  }
  if (member(box, 'parentNode') !== member(canvas, 'parentNode')) {
    const parent = member(canvas, 'parentElement');
    if (isObject(parent)) invoke(parent, 'append', [box]);
  }
  const kids = items(member(box, 'childNodes'));
  if (!kids) return null;
  for (let i = kids.length - 1; i >= count; i--) invoke(kids[i], 'remove', []);
  const out = sized(count);
  for (let i = 0; i < count; i++) {
    let note = i < kids.length ? kids[i] : null;
    if (!note) {
      note = made(doc, 'span');
      if (!note) return null;
      invoke(note, 'setAttribute', ['id', `${SLOT}-${++lastId}`]);
      invoke(box, 'append', [note]);
    }
    put(out, i, note);
  }
  return /** @type {object[]} */ (out);
}

/**
 * Gives one block tabindex 0 and the rest -1, lists each block's keys, and describes each block by its place, its
 * selection and its own note. A canvas or node that cannot be read changes no more.
 * @param {HTMLElement} canvas
 */
export function syncRoving(canvas) {
  try {
    const blocks = byDrawnOrder(readBlocks(canvas)), n = blocks.length;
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
    const cols = numberOf(invoke(canvas, 'getAttribute', ['data-cols']));
    const list = positionNotes(canvas, doc, n);
    if (!list) return;
    for (let i = 0; i < n; i++) {
      const node = blocks[i].node, attr = blocks[i].attr, set = member(node, 'setAttribute');
      const write = (/** @type {string} */ name, /** @type {string} */ value) => {
        if (typeof set === 'function') apply(set, node, [name, value]);
      };
      write('tabindex', i === stop ? '0' : '-1');
      const keys = blockShortcuts(invoke(node, 'hasAttribute', ['data-arrangeable']) === true, cols);
      if (attr('aria-keyshortcuts') !== keys) write('aria-keyshortcuts', keys);
      const note = list[i], own = attr('aria-description'), id = invoke(note, 'getAttribute', ['id']);
      const selected = picked[i] !== true ? '' : `, ${selectedWith(count - 1)}`;
      const text = `${i + 1} of ${n}${selected}${typeof own === 'string' && own ? `. ${own}` : ''}`;
      if (member(note, 'textContent') !== text) assign(note, 'textContent', text);
      if (typeof id === 'string' && attr('aria-describedby') !== id) write('aria-describedby', id);
    }
  } catch {
    // An unreadable canvas or node: nothing more is changed, and what was thrown is left alone.
  }
}
