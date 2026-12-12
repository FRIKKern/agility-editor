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

const BLOCK = '[data-slot="agility-block"]';
const SLOT = 'agility-block-positions';
const KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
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

/** The canvas's blocks in the page's order. @param {HTMLElement} canvas @returns {HTMLElement[]} */
export function canvasBlocks(canvas) {
  return /** @type {HTMLElement[]} */ ([...canvas.childNodes].filter((node) =>
    /** @type {Element} */ (node).matches?.(BLOCK)));
}

/** @param {Element} node @returns {number[]} [rowStart, colStart, rowEnd, colEnd] */
const areaOf = (node) => (node.getAttribute('data-area') ?? '').split(',').map(Number);

/** The canvas's blocks in drawn order: by the row they start on, then the column, then the page's order on a tie.
 * @param {HTMLElement} canvas */
export function drawnBlocks(canvas) {
  const drawn = canvasBlocks(canvas).map((node) => ({ node, area: areaOf(node) }));
  drawn.sort(({ area: a }, { area: b }) => a[0] - b[0] || a[1] - b[1]);
  return drawn.map(({ node }) => node);
}

/** The nearest block beside `from` on side `dir` (1 right, -1 left) whose rows overlap it; the earlier in drawn
 * order on a tie. @param {HTMLElement[]} blocks @param {HTMLElement} from @param {1 | -1} dir */
function beside(blocks, from, dir) {
  const [r0, c0, r1, c1] = areaOf(from);
  /** @type {HTMLElement | null} */ let best = null, gap = Infinity;
  for (const node of blocks) {
    const [s0, d0, s1, d1] = areaOf(node);
    if (node === from || !(s0 < r1 && r0 < s1)) continue;
    const g = dir > 0 ? d0 - c1 : c0 - d1;
    if (g >= 0 && g < gap) { best = node; gap = g; }
  }
  return best;
}

/**
 * The block a navigation key takes focus to from `block`, or null when the key is not one or has nowhere to go.
 * @param {HTMLElement} canvas @param {HTMLElement} block @param {string} key
 */
export function rovingTarget(canvas, block, key) {
  if (!KEYS.has(key)) return null;
  const blocks = drawnBlocks(canvas), at = blocks.indexOf(block);
  if (at < 0) return null;
  const next = key === 'Home' ? blocks[0] : key === 'End' ? blocks.at(-1)
    : key === 'ArrowUp' ? blocks[at - 1] : key === 'ArrowDown' ? blocks[at + 1]
      : beside(blocks, block, key === 'ArrowRight' ? 1 : -1);
  return next && next !== block ? next : null;
}

/** Whether `key` is one the canvas uses to move focus. @param {string} key */
export const isRovingKey = (key) => KEYS.has(key);

const notes = new WeakMap();
let lastId = 0;

/** The hidden notes beside the canvas that describe its blocks, one per block; outside the blocks so a block's own
 * words stay its own. @param {HTMLElement} canvas @param {number} count @returns {HTMLElement[]} */
function positionNotes(canvas, count) {
  let box = notes.get(canvas);
  if (!box) {
    box = canvas.ownerDocument.createElement('div');
    box.dataset.slot = SLOT;
    box.hidden = true;
    notes.set(canvas, box);
  }
  if (box.parentNode !== canvas.parentNode) canvas.parentElement?.append(box);
  const kids = box.childNodes;
  while (kids.length > count) kids[kids.length - 1].remove();
  while (kids.length < count) {
    const note = canvas.ownerDocument.createElement('span');
    note.id = `${SLOT}-${++lastId}`;
    box.append(note);
  }
  return /** @type {HTMLElement[]} */ ([...kids]);
}

/**
 * Gives one block tabindex 0 and the rest -1, lists each block's keys, and describes each block by its place, its
 * selection and its own note.
 * @param {HTMLElement} canvas
 */
export function syncRoving(canvas) {
  const blocks = drawnBlocks(canvas);
  const active = canvas.ownerDocument.activeElement;
  const stop = blocks.find((node) => node === active || node.contains?.(active))
    ?? blocks.find((node) => node.getAttribute('aria-selected') === 'true') ?? blocks[0];
  const list = positionNotes(canvas, blocks.length);
  const picked = blocks.filter((node) => node.getAttribute('aria-selected') === 'true').length;
  blocks.forEach((node, i) => {
    node.tabIndex = node === stop ? 0 : -1;
    const keys = blockShortcuts(node.hasAttribute('data-arrangeable'), Number(canvas.dataset.cols));
    if (node.getAttribute('aria-keyshortcuts') !== keys) node.setAttribute('aria-keyshortcuts', keys);
    const note = list[i], own = node.getAttribute('aria-description');
    const selected = node.getAttribute('aria-selected') !== 'true' ? '' : `, ${selectedWith(picked - 1)}`;
    const text = `${i + 1} of ${blocks.length}${selected}${own ? `. ${own}` : ''}`;
    if (note.textContent !== text) note.textContent = text;
    if (node.getAttribute('aria-describedby') !== note.id) node.setAttribute('aria-describedby', note.id);
  });
}
