import { BACK, fadeOf, FIELD, follows, keepRowPinned, pinnedRow, RING } from './inspector-pinned-row.js';

const CANVAS = '[data-slot=agility-canvas]';
const GAP = 16;

/** @param {Element} el */
const fieldOf = (el) => el.closest(FIELD) ?? el;

/**
 * Keeps keyboard focus in view whole while the inspector is a sheet pinned over the bottom of the window (index.html).
 * - In the sheet, a field shows whole above its pinned Apply and Delete row: label, control, hint and error. The
 *   browser only scrolls the control itself into view, so a hint's last lines stayed under the row.
 *   A field under the top fade comes down whole. One taller than the room is cut only where it must be: its label
 *   stays in view unless that would cut the focused control, such as Choose image… below an error.
 * - Tab out of the pinned sheet to the panels below it brings the next control up from the bottom of the window,
 *   under the sheet's own place on the page. The browser centred it, so focus seemed to jump up the page from
 *   Delete block.
 * - Controls above the sheet rise clear of it. Keep the history buttons and their rings inside the window
 *   even without a sheet. The canvas lifts its own blocks.
 * - A sheet with no room above its Apply and Delete row for its tallest field lets the row go with the fields, at
 *   their end: at 200 % text on a phone the row and its fade were taller than the room, so every field sat under it.
 * Each fix runs on the next frame, after the browser's own scroll, and before that frame is painted.
 * A pointer press focuses its control before the release, so a fix then waits for the release: moving the sheet in
 * between took the control out from under the pointer, and the release missed it, as Use a web address did.
 * @param {Window & typeof globalThis} win @param {Element} aside the inspector
 * @param {() => void} [settle] sizes the sheet for the page's scroll now (inspector-sheet-room.js)
 * @returns {() => void} brings the focused field clear again, only down, after the sheet got lower
 */
export function keepSheetFocusInView(win, aside, settle = () => {}) {
  const doc = aside.ownerDocument;
  const pinned = () => {
    const style = win.getComputedStyle(aside);
    return style.position === 'sticky' && style.bottom !== 'auto';
  };
  const pinRowIfRoom = keepRowPinned(win, aside, pinned);
  /** @param {Element} target @param {boolean} [down] only down, as while the author types */
  function fitInSheet(target, down = false) {
    pinRowIfRoom();
    const row = pinnedRow(aside);
    // In the closed line nothing scrolls (panel-line.js).
    if (!row || row.contains(target) || aside.matches('[data-line]:not([data-open])')) return;
    const box = aside.getBoundingClientRect();
    // The panel's fade (its ::before, stuck to the sheet's top edge) and Back to Proof's row, when it shows, cover
    // the sheet's top, so the field starts below both.
    const panel = target.closest('.panel');
    const back = aside.querySelector(BACK);
    const fadeTop = panel ? fadeOf(panel) : 0;
    const top = Math.max(box.top + aside.clientTop + fadeTop,
      back?.getClientRects().length ? back.getBoundingClientRect().bottom : -Infinity);
    const field = fieldOf(target).getBoundingClientRect();
    // The row's fade (its ::before) dims what is just above it, so the field ends above the fade. A row that goes
    // with the fields, or is before them (Layout's), leaves the sheet's whole height, but for the last ring.
    const free = win.getComputedStyle(row).bottom === 'auto' || follows(row, target);
    const bottom = free ? box.bottom - RING : Math.min(row.getBoundingClientRect().top - fadeOf(row), box.bottom);
    // A field that fits shows whole, from above or below. One taller than the room keeps its label in view, as far
    // as the focused control stays whole: a control near the field's end brings that end up to the row.
    // One taller than the room itself, as a long name at 200 % text, comes up under the fade rather than be cut.
    const control = target.getBoundingClientRect();
    const highest = control.height > bottom - top ? box.top + aside.clientTop : top;
    // On entering a list item, bring Apply clear of the bottom line too if both fit. Never chase it while typing.
    const list = !down && !free && doc.activeElement === target && target.matches('[name=list-item]');
    const apply = list && aside.hasAttribute('data-line')
      && panel?.querySelector('[data-slot=agility-block-actions] [aria-label=Apply] [data-slot=button]');
    const end = apply ? apply.getBoundingClientRect().bottom : field.bottom;
    const last = end - field.top <= bottom - top ? Math.max(end, field.bottom) : field.bottom;
    const delta = field.bottom - field.top <= bottom - top
      ? Math.min(Math.max(0, last - bottom), field.top - top)
      : Math.min(Math.max(field.top - top, control.bottom - bottom), control.top - highest);
    if (delta > 0.5 || (!down && delta < -0.5)) aside.scrollBy({ top: delta, behavior: 'instant' });
  }
  /** @param {Element} target */
  function riseFromBottom(target) {
    const field = fieldOf(target).getBoundingClientRect();
    const delta = field.bottom - (win.innerHeight - GAP);
    if (delta < 0 && field.top - delta >= 0 && field.top - delta < win.innerHeight) {
      win.scrollBy({ top: delta, behavior: 'instant' });
    }
  }
  // An error that shows as the author types makes the field taller: it is fitted again, only down, so the sheet never
  // jumps up while they type. An input the editor sends to a field without focus, as a failed save does, moves nothing.
  aside.addEventListener('input', ({ target }) => {
    if (target instanceof win.Element && target === doc.activeElement && target.closest(FIELD) && pinned()) {
      win.requestAnimationFrame(() => fitInSheet(target, true));
    }
  });
  /** @param {Element} target @param {number} [ring] */
  function riseAboveSheet(target, ring = 0) {
    // Measure after the browser's scroll shrinks any sheet grown to the room.
    settle();
    const box = target.getBoundingClientRect();
    // Shift+Tab after a resize can leave Undo's centre visible but its top outside the window.
    if (ring && box.top < ring) return win.scrollBy({ top: box.top - GAP, behavior: 'instant' });
    const sheet = pinned() && aside.getBoundingClientRect();
    const end = sheet && box.right > sheet.left && box.left < sheet.right
      ? Math.min(sheet.top, win.innerHeight) : win.innerHeight;
    if (box.bottom + ring <= end) return;
    const delta = Math.min(box.bottom + GAP - end, box.top - GAP);
    if (delta > 0.5) win.scrollBy({ top: delta, behavior: 'instant' });
  }
  // With a tall header the sheet can start at main's top and travel with the preview until it sticks. Measure
  // again after the first frame, then only while a lift moved the page. Never chase the author's own scroll.
  /** @param {Element} target */
  function fitWhileSettling(target) {
    const controller = new win.AbortController();
    const stop = () => controller.abort();
    const options = { signal: controller.signal, capture: true, passive: true };
    for (const event of ['wheel', 'pointerdown', 'keydown', 'touchmove']) win.addEventListener(event, stop, options);
    target.addEventListener('blur', stop, options);
    let remaining = 4;
    /** @type {number | undefined} */ let expected;
    const lift = () => {
      const before = win.scrollY;
      if (controller.signal.aborted || target !== doc.activeElement
        || (expected !== undefined && before !== expected)) return stop();
      riseAboveSheet(target, RING);
      if (--remaining === 0 || (expected !== undefined && win.scrollY === before)) return stop();
      expected = win.scrollY;
      win.requestAnimationFrame(lift);
    };
    win.requestAnimationFrame(lift);
  }
  let pressed = false;
  /** @type {Element | null} */ let held = null;
  const release = () => {
    const target = held;
    pressed = false;
    held = null;
    if (target && target === doc.activeElement && pinned()) win.requestAnimationFrame(() => fitInSheet(target));
  };
  win.addEventListener('pointerdown', () => { pressed = true; }, true);
  win.addEventListener('pointerup', release, true);
  win.addEventListener('pointercancel', release, true);
  win.addEventListener('blur', release); // the window's own blur: a field's blur reaches only a capture listener
  doc.addEventListener('focusin', (event) => {
    const { target, relatedTarget: from } = event;
    if (!(target instanceof win.Element)) return;
    // View and the history buttons. A bar that stands at the window's top (calm-bar.js) shows them whole there.
    const bar = /** @type {HTMLElement | null} */ (target.closest('[data-slot=agility-bar]'));
    const stands = bar?.style.insetBlockStart === '0px' && Math.abs(bar.getBoundingClientRect().top) < 1;
    if (!pressed && !stands && bar && target.closest('ui-toolbar, ui-popover-trigger')) return fitWhileSettling(target);
    if (!pinned()) return;
    if (aside.contains(target)) {
      if (!target.closest(FIELD)) return;
      if (pressed) held = target;
      else win.requestAnimationFrame(() => fitInSheet(target));
      return;
    }
    // Only by keyboard, or by a script after a click, as for a preview heading: a pressed control is in view. The
    // editor itself, as after Retry save, is no control.
    if (!pressed && aside.compareDocumentPosition(target) & aside.DOCUMENT_POSITION_PRECEDING
      && !target.closest(CANVAS) && !target.querySelector(CANVAS)) {
      if (target.closest('[data-slot=agility-preview-dock]')) fitWhileSettling(target);
      else win.requestAnimationFrame(() => riseAboveSheet(target));
      return;
    }
    // From the sheet to a control after it on the page, which is still below the sheet's top. Only by keyboard: a
    // control a pointer pressed is already where the author is looking.
    const after = aside.compareDocumentPosition(target) & aside.DOCUMENT_POSITION_FOLLOWING;
    // A Tab after the first lift can land on a partly visible binding button. Chrome leaves it
    // there if its centre is in view. Make space for its bottom edge and ring as well.
    if (!pressed && after && target.closest('[data-slot=agility-binding-actions]')) {
      win.requestAnimationFrame(() => {
        const { top, bottom } = target.getBoundingClientRect();
        if (target === doc.activeElement && bottom + RING > win.innerHeight && top > GAP) {
          win.scrollBy({ top: bottom + GAP - win.innerHeight, behavior: 'instant' });
        }
      });
    }
    if (!pressed && from instanceof win.Element && aside.contains(from) && after
      && target.getBoundingClientRect().top >= aside.getBoundingClientRect().top) {
      // A second Tab before paint can already have reached the button below this field.
      win.requestAnimationFrame(() => {
        if (doc.activeElement === target) riseFromBottom(target);
      });
    }
  });
  return () => {
    const at = doc.activeElement;
    if (at && aside.contains(at) && at.closest(FIELD) && pinned()) fitInSheet(at, true);
  };
}
