const FIELD = '[data-slot=field]';
const ACTIONS = '[data-slot=agility-block-actions]';
const GAP = 16;

/** @param {Element} el */
const fieldOf = (el) => el.closest(FIELD) ?? el;

/**
 * Keeps keyboard focus in view whole while the inspector is a sheet pinned over the bottom of the window (index.html).
 * - In the sheet, a field shows whole above its pinned Apply and Delete row: label, control, hint and error. The
 *   browser only scrolls the control itself into view, so a hint's last lines stayed under the row.
 * - Tab out of the pinned sheet to the panels below it brings the next control up from the bottom of the window,
 *   under the sheet's own place on the page. The browser centred it, so focus seemed to jump up the page from
 *   Delete block.
 * Each fix runs on the next frame, after the browser's own scroll, and before that frame is painted.
 * @param {Window & typeof globalThis} win @param {Element} aside the inspector
 */
export function keepSheetFocusInView(win, aside) {
  const pinned = () => {
    const style = win.getComputedStyle(aside);
    return style.position === 'sticky' && style.bottom !== 'auto';
  };
  /** @param {Element} target */
  function fitInSheet(target) {
    const row = aside.querySelector(ACTIONS);
    if (!row || row.contains(target)) return;
    const box = aside.getBoundingClientRect();
    const top = box.top + (parseFloat(win.getComputedStyle(aside).scrollPaddingTop) || 0);
    const field = fieldOf(target).getBoundingClientRect();
    // The row's fade (its ::before) dims what is just above it, so the field ends above the fade.
    const fade = parseFloat(win.getComputedStyle(row, '::before').height) || 0;
    const over = field.bottom - Math.min(row.getBoundingClientRect().top - fade, box.bottom);
    // Never past the field's own top: a field taller than the room keeps its label and control in view.
    const delta = Math.min(over, field.top - top);
    if (delta > 0) aside.scrollBy({ top: delta, behavior: 'instant' });
  }
  /** @param {Element} target */
  function riseFromBottom(target) {
    const field = fieldOf(target).getBoundingClientRect();
    const delta = field.bottom - (win.innerHeight - GAP);
    if (delta < 0 && field.top - delta >= 0 && field.top - delta < win.innerHeight) {
      win.scrollBy({ top: delta, behavior: 'instant' });
    }
  }
  // An error that shows as the author types makes the field taller: it is fitted again.
  aside.addEventListener('input', ({ target }) => {
    if (target instanceof win.Element && target.closest(FIELD) && pinned()) {
      win.requestAnimationFrame(() => fitInSheet(target));
    }
  });
  aside.ownerDocument.addEventListener('focusin', (event) => {
    const { target, relatedTarget: from } = event;
    if (!(target instanceof win.Element) || !pinned()) return;
    if (aside.contains(target)) {
      if (target.closest(FIELD)) win.requestAnimationFrame(() => fitInSheet(target));
      return;
    }
    // From the sheet to a control after it on the page, which is still below the sheet's top.
    const after = aside.compareDocumentPosition(target) & aside.DOCUMENT_POSITION_FOLLOWING;
    if (from instanceof win.Element && aside.contains(from) && after
      && target.getBoundingClientRect().top >= aside.getBoundingClientRect().top) {
      win.requestAnimationFrame(() => riseFromBottom(target));
    }
  });
}
