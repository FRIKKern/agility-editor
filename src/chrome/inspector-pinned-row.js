// The row that stays at the foot of the inspector while its fields scroll: Apply and Delete block in the column beside
// the page, and the panel's line under it (panel-line.js).
import { isDown, UP } from './inspector-low.js';

export const FIELD = '[data-slot=field]';
export const BACK = ':scope > [data-slot=agility-difference-return]';
/** The room a field's name and its box need, and the text size a browser starts with, in px. */
const LOW = 64, NORMAL = 16;
export const RING = 8; // a focus ring, 2px with a 2px gap, and some ground under it

/** @param {Element} aside */
export const pinnedRow = (aside) => /** @type {HTMLElement | null} */ (
  aside.querySelector(`[data-slot=agility-${aside.hasAttribute('data-line') ? 'line' : 'block'}-actions]`));
/** @param {Element} row @param {Element} el after the row, not in it */
export const follows = (row, el) => !row.contains(el) && Boolean(row.compareDocumentPosition(el) & 4);
/** @param {Element} el @returns {number} the height of its fade, its ::before */
export const fadeOf = (el) =>
  parseFloat(el.ownerDocument.defaultView?.getComputedStyle(el, '::before').height ?? '') || 0;

/** @param {Window & typeof globalThis} win @param {Element} aside @param {() => boolean} pinned whether the inspector
 * lies over the page @returns {() => void} pins the row again now */
export function keepRowPinned(win, aside, pinned) {
  const doc = aside.ownerDocument;
  const height = (/** @type {Element | null} */ el) => el?.getBoundingClientRect().height ?? 0;
  /** @type {Element | null} */ let watched = null;
  // The row stays pinned while the sheet has room above it, under the panel's fade and Back to Proof, for every field.
  function pinRowIfRoom() {
    const row = pinnedRow(aside);
    // Never while focus is in it: a note said beside Apply grows the row, which must not then leave the author.
    // The panel's line has no such note, and its Details has the focus as the form opens.
    const line = aside.hasAttribute('data-line');
    if (!(row instanceof win.HTMLElement)) return;
    // Its own height too: its buttons go over more lines as others come, or as the text gets larger.
    if (row !== watched) watch?.observe(watched = row);
    if (line && (!aside.hasAttribute('data-open') || isDown(aside))) return;
    // The browser brings a focused field, and a typed caret, clear of the row and its fade, however many lines of
    // buttons the row has. (index.html has the room for one line, until this runs.)
    // With the row gone with the fields (below), or with focus after the row (Layout's fields), it left a caret 25 px
    // at 200 % text on a phone, and the first key lifted the field under the top fade. 0 px cut Apply layout's ring
    // at the window's edge.
    const sheet = /** @type {HTMLElement} */ (aside), focus = doc.activeElement;
    const after = Boolean(focus && aside.contains(focus) && follows(row, focus));
    sheet.style.scrollPaddingBlockEnd = `${after ? RING : height(row) + fadeOf(row) + RING}px`;
    if (!line && row.contains(focus)) return;
    const back = /** @type {HTMLElement | null} */ (aside.querySelector(BACK));
    row.style.removeProperty('bottom');
    if (back) back.style.position = 'sticky';
    if (!pinned()) return;
    const panel = row.closest('.panel');
    const room = height(aside) - height(row) - fadeOf(row) - (panel ? fadeOf(panel) : 0) - height(back);
    const tallest = Math.max(0, ...Array.from(aside.querySelectorAll(FIELD), height));
    if (tallest <= room) return;
    // In a low window the panel's line stays where Details was pressed, and a tall field scrolls. Not with larger text:
    // the line then leaves too little to read a field in.
    const size = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || NORMAL;
    if (line && size <= NORMAL && room >= LOW) return;
    row.style.bottom = 'auto';
    // Back to Proof goes with the fields too, where even that leaves too little.
    if (back && tallest > room + height(row) + fadeOf(row)) back.style.position = 'static';
    if (!after) sheet.style.scrollPaddingBlockEnd = '1rem';
  }
  let queued = false;
  const queuePin = () => {
    if (!queued) win.requestAnimationFrame(() => { queued = false; pinRowIfRoom(); });
    queued = true;
  };
  win.addEventListener('resize', queuePin);
  // After the form has its height again (inspector-sheet-room.js), and before it is drawn.
  aside.addEventListener(UP, () => win.queueMicrotask(pinRowIfRoom));
  doc.addEventListener('bp-agility:select', queuePin, true);
  const watch = win.ResizeObserver && new win.ResizeObserver(queuePin);
  watch?.observe(aside);
  return pinRowIfRoom;
}
