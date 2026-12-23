const FIELD = '[data-slot=field]';
const ACTIONS = '[data-slot=agility-block-actions]';
const BACK = ':scope > [data-slot=agility-difference-return]';
const CANVAS = '[data-slot=agility-canvas]';
const GAP = 16;
const RING = 8; // a focus ring, 2px with a 2px gap, and some ground under it

/** @param {Element} el */
const fieldOf = (el) => el.closest(FIELD) ?? el;
/** @param {Element} row @param {Element} el after the row, not in it */
const follows = (row, el) => !row.contains(el) && Boolean(row.compareDocumentPosition(el) & 4);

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
 */
export function keepSheetFocusInView(win, aside, settle = () => {}) {
  const doc = aside.ownerDocument;
  const pinned = () => {
    const style = win.getComputedStyle(aside);
    return style.position === 'sticky' && style.bottom !== 'auto';
  };
  /** @param {Element} el @returns {number} the height of its fade, its ::before */
  const fadeOf = (el) => parseFloat(win.getComputedStyle(el, '::before').height) || 0;
  // The row stays pinned while the sheet has room above it, under the panel's fade and Back to Proof, for every field.
  function pinRowIfRoom() {
    const row = aside.querySelector(ACTIONS);
    // Never while focus is in it: a note said beside Apply grows the row, which must not then leave the author.
    if (!(row instanceof win.HTMLElement) || row.contains(doc.activeElement)) return;
    row.style.removeProperty('bottom');
    // The sheet's end scroll padding (index.html) keeps a typed caret above the pinned row. With the row gone with the
    // fields, or with focus after the row (Layout's fields), it left a caret 25 px at 200 % text on a phone, and
    // the first key lifted the field under the top fade. 0 px cut Apply layout's ring at the window's edge.
    const sheet = /** @type {HTMLElement} */ (aside), focus = doc.activeElement;
    sheet.style.scrollPaddingBlockEnd = focus && aside.contains(focus) && follows(row, focus) ? `${RING}px` : '';
    if (!pinned()) return;
    const panel = row.closest('.panel'), back = aside.querySelector(BACK);
    const height = (/** @type {Element | null} */ el) => el?.getBoundingClientRect().height ?? 0;
    const room = height(aside) - height(row) - fadeOf(row) - (panel ? fadeOf(panel) : 0) - height(back);
    const fields = Array.from(aside.querySelectorAll(FIELD), height);
    if (Math.max(0, ...fields) <= room) return;
    row.style.bottom = 'auto';
    sheet.style.scrollPaddingBlockEnd ||= '1rem';
  }
  let queued = false;
  const queuePin = () => {
    if (!queued) win.requestAnimationFrame(() => { queued = false; pinRowIfRoom(); });
    queued = true;
  };
  win.addEventListener('resize', queuePin);
  doc.addEventListener('bp-agility:select', queuePin, true);
  if (win.ResizeObserver) new win.ResizeObserver(queuePin).observe(aside);
  /** @param {Element} target @param {boolean} [down] only down, as while the author types */
  function fitInSheet(target, down = false) {
    pinRowIfRoom();
    const row = aside.querySelector(ACTIONS);
    if (!row || row.contains(target)) return;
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
    // with the fields leaves the sheet's whole height, but for the ring of a control at the field's end, as does one
    // before the field (Layout's fields): pinned at the foot, it never sits over what follows it.
    const free = win.getComputedStyle(row).bottom === 'auto' || follows(row, target);
    const bottom = free ? box.bottom - RING : Math.min(row.getBoundingClientRect().top - fadeOf(row), box.bottom);
    // A field that fits shows whole, from above or below. One taller than the room keeps its label in view, as far
    // as the focused control stays whole: a control near the field's end brings that end up to the row.
    const control = target.getBoundingClientRect();
    const delta = field.bottom - field.top <= bottom - top
      ? Math.min(Math.max(0, field.bottom - bottom), field.top - top)
      : Math.min(Math.max(field.top - top, control.bottom - bottom), control.top - top);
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
    // Only by keyboard, or by a script after a click, as for a preview heading: a pressed control is in view.
    if (!pressed && aside.compareDocumentPosition(target) & aside.DOCUMENT_POSITION_PRECEDING
      && !target.closest(CANVAS)) {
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
}
