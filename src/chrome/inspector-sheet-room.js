// Under 1660 px the inspector is a sheet pinned over the bottom of the window, at most 38dvh tall (index.html), so it
// never hides much of the canvas. Where the page leaves more room than that under the canvas (a short page, or one
// scrolled down), the sheet sits in the page below the canvas, covering nothing, and the cap only cut its last field
// off under the pinned Apply row. There the sheet takes the room it has, down to the window's bottom edge.
// It grows only when the selection, its content or the window changes, never as the page scrolls: a control the
// author is reaching for in the sheet must not move under the pointer. Scrolling back up only gives the room back,
// so a grown sheet never covers more of the canvas than the cap. Once the author has done something in the form, it
// also grows no further than what is below the place it is scrolled to, and never goes to its top by itself.
// Nor does it grow while the focus is below it on the page, as in the result of Check page: that is what it would push
// out of the window, 326 px on a phone.
// A press in it is one of those: until its click is through it doesn't get lower either (inspector-sheet-press.js).
// A fit waits for the next frame. A lift above the sheet in that frame (inspector-sheet-focus.js) runs it first.
// At 768 px and 200 % text, after a Delete at the page's end, the sheet had grown to the room. Shift+Tab up to the
// bar's Undo then lifted the page against that tall sheet, the sheet shrank back to its cap, and Undo ended above
// the window's top edge with its ring cut.
import { isDown, UP } from './inspector-low.js';
import { holdWhilePressed } from './inspector-sheet-press.js';
import { scrollToClear } from './scrolled-away.js';

const ACTS = ['wheel', 'touchmove', 'pointerdown', 'keydown'];

/** A sheet that grew has less to scroll. Show from Proof had put the field right under Back to Proof, and what is above
 * it then came halfway back, cut by that row. Where the focused field has room below all of it, all of it shows.
 * @param {Window & typeof globalThis} win @param {HTMLElement} sheet */
function wholeFromTop(win, sheet) {
  const at = sheet.ownerDocument.activeElement;
  if (!sheet.scrollTop || !at || !sheet.contains(at)) return;
  const end = sheet.getBoundingClientRect().bottom
    - (parseFloat(win.getComputedStyle(sheet).scrollPaddingBottom) || 0);
  if ((at.closest('ui-field') ?? at).getBoundingClientRect().bottom + sheet.scrollTop <= end) sheet.scrollTop = 0;
}

/** Whether the focus is on the page below the sheet, and not in the sheet, a dialog or a popover.
 * @param {Element} sheet */
function focusBelow(sheet) {
  const at = sheet.ownerDocument.activeElement;
  return !!at && !!sheet.parentElement?.contains(at)
    && sheet.compareDocumentPosition(at) === sheet.DOCUMENT_POSITION_FOLLOWING;
}

/** Where the author's page ends in the window. On Agility's own page the editor goes on below it, to the window's end.
 * @param {Element | null} editor */
function endOf(editor) {
  if (!editor) return 0;
  const canvas = editor.querySelector('[data-slot$=canvas]:not([hidden])');
  const after = parseFloat(editor.ownerDocument.defaultView?.getComputedStyle(editor).paddingBottom ?? '') || 0;
  return canvas ? canvas.getBoundingClientRect().bottom + after : editor.getBoundingClientRect().bottom;
}

/** @param {Window & typeof globalThis} win @param {Element} aside the inspector, right after the editor
 * @param {() => void} [refit] brings the focused field clear again, once the form got lower a while after a press
 * @returns {(unlessHeld?: boolean) => void} settle: runs a fit that waits for the next frame now, and lets go of a
 * press that holds the form. `unlessHeld`: not under such a press, as when the page only scrolled */
export function fitSheetToRoom(win, aside, refit = () => {}) {
  const sheet = /** @type {HTMLElement} */ (aside);
  if (!win.requestAnimationFrame) return () => {};
  /** @type {'grow' | 'shrink' | ''} */ let queued = '';
  let selection = false;
  const chosen = () => /** @type {{ selected?: string[] } | null} */ (/** @type {unknown} */ (
    aside.previousElementSibling))?.selected?.join('\n') ?? '';
  /** Whether the author has done anything in the form since its block was chosen. */ let used = false;
  let block = chosen();
  for (const act of ACTS) sheet.addEventListener(act, () => { used = true; }, { capture: true, passive: true });
  const fit = () => {
    if (!queued) return;
    if (isDown(aside)) return void (queued = '');
    const grow = queued === 'grow' && !focusBelow(aside), changed = selection;
    selection = false;
    queued = '';
    const now = parseFloat(sheet.style.maxHeight) || 0;
    const style = win.getComputedStyle(aside);
    if (style.position !== 'sticky' || style.bottom === 'auto') return void sheet.style.removeProperty('max-height');
    const editor = aside.previousElementSibling;
    // Replacing a long image form with the last block can leave the first field above the sheet.
    // Give its disabled Delete explanation room on selection, keeping the block and ring visible.
    if (changed && editor && aside.querySelector('[id^=agility-delete-note-]:not([hidden])')) {
      const block = editor.querySelector('[data-slot=agility-block][aria-selected=true]');
      const panel = aside.querySelector('[data-slot=agility-block-inspector]');
      if (block && panel && editor.querySelectorAll('[data-slot=agility-block]').length === 1) {
        const px = (/** @type {string} */ value) => parseFloat(value) || 0;
        const needed = panel.getBoundingClientRect().height + px(style.paddingTop) + px(style.paddingBottom)
          + px(style.borderTopWidth) + px(style.marginTop);
        const short = Math.ceil(endOf(editor) + needed - win.innerHeight);
        // The bar that stays at the window's top says how high it is (calm-bar.js).
        const bar = px(win.getComputedStyle(aside.ownerDocument.documentElement).scrollPaddingTop);
        const spare = Math.floor(block.getBoundingClientRect().top - bar) - 8;
        if (short <= spare) scrollToClear(editor, short);
        sheet.scrollTop = 0;
      }
    }
    const above = endOf(editor);
    const room = Math.floor(win.innerHeight - above - (parseFloat(style.marginTop) || 0));
    // Any higher than this, and what is in it must come down. Its content may be up to a pixel lower than the whole
    // number a browser gives: half a pixel too high, it would creep towards its top, a little in every frame.
    const most = used && sheet.scrollTop
      ? sheet.scrollHeight - 1 - sheet.scrollTop + sheet.offsetHeight - sheet.clientHeight : Infinity;
    // All is measured by now. Between these two lines nothing may ask where a thing is: laid out at its cap for a
    // moment, a grown sheet makes the page shorter, and near its end the browser scrolls it up, 434 px on a phone.
    sheet.style.removeProperty('max-height');
    const cap = parseFloat(style.maxHeight) || Infinity;
    const want = Math.min(room, grow ? most : now), fits = want > cap ? want : 0;
    if (fits) sheet.style.maxHeight = `${fits}px`;
    if (fits > now && !used) wholeFromTop(win, sheet);
  };
  const hold = holdWhilePressed(win, aside, (later) => {
    const was = sheet.style.maxHeight;
    fit();
    if (later && sheet.style.maxHeight !== was) refit();
  });
  // Asked for anew by each scroll while a press holds the form: what waits is never left behind.
  let asked = false;
  const queue = (/** @type {'grow' | 'shrink'} */ how) => {
    if (queued !== 'grow') queued = how;
    if (asked) return;
    asked = true;
    win.requestAnimationFrame(() => {
      asked = false;
      if (!hold.on()) fit();
    });
  };
  // Up again after a drag it has its height at once, also under a press: the block is brought clear of it right after.
  aside.addEventListener(UP, () => {
    queued = 'grow';
    fit();
  });
  win.addEventListener('scroll', () => queue('shrink'), { passive: true });
  win.addEventListener('resize', () => queue('grow'));
  // A selection pins or unpins the sheet, and the canvas above it changes height with each edit.
  if (win.ResizeObserver) {
    const watch = new win.ResizeObserver(() => queue('grow'));
    watch.observe(aside);
    if (aside.previousElementSibling) watch.observe(aside.previousElementSibling);
  }
  aside.ownerDocument.addEventListener('bp-agility:select', () => {
    if (block !== (block = chosen())) {
      used = false;
      hold.drop(); // what was pressed is gone
    }
    selection = true;
    queue('grow');
  }, true);
  queue('grow');
  return (unlessHeld = false) => {
    if (unlessHeld && hold.on()) return;
    hold.drop();
    fit();
  };
}
