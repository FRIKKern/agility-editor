// How high "+ Block" opens and how far it scrolls. When there is more below, the last row in sight is cut through its
// middle, so the author sees that the list goes on, and no heading ends the view. It is worked out from the rows as
// they are drawn, so it holds for any window, text size, row height and number of blocks.

/** As high as the menu gets, and never past the edge of the window. */
export const MOST = 'min(var(--available-height, 100dvh), 26rem)';

/**
 * The height to show. All of it when it fits; else down to the middle of the last row whose middle fits. A row's
 * heading stands above it, so one that shows always has a row under it, half of it at the least.
 * @param {{ top: number, bottom: number }[]} rows the rows that show, headings left out, from the top of the list
 * @param {number} all how high everything is @param {number} room how high it can be @returns {number}
 */
export function openHeight(rows, all, room) {
  if (all <= room) return all;
  const middles = rows.map(({ top, bottom }) => (top + bottom) / 2).filter((middle) => middle <= room);
  return middles.length ? Math.max(...middles) : room;
}

/** Where to scroll so that a row is whole in sight, clear of the search field that stays at the top.
 * @param {{ top: number, bottom: number }} row @param {{ top: number, height: number, head: number }} view how far it
 *   is scrolled, how high it is, and how much of that the search field takes @returns {number} */
export function scrollTo({ top, bottom }, view) {
  if (top < view.top + view.head) return Math.max(0, top - view.head);
  return Math.max(view.top, bottom - view.height);
}

/** @param {HTMLElement} node */
const span = (node) => ({ top: node.offsetTop, bottom: node.offsetTop + node.offsetHeight });

/** Brings a row into sight. Under a heading of its own the heading comes along. @param {HTMLElement} box what scrolls
 * @param {HTMLElement} head the search field @param {HTMLElement} row @param {HTMLElement} [heading] */
export function reveal(box, head, row, heading) {
  if (!box.clientHeight) return; // not drawn
  const { top, bottom } = span(row);
  box.scrollTop = scrollTo({ top: heading ? heading.offsetTop : top, bottom },
    { top: box.scrollTop, height: box.clientHeight, head: head.offsetHeight });
}

/** Keeps the menu's height right while it is open: as it opens, as the filter leaves other rows, as the letters or the
 * window change. @param {HTMLElement} box what scrolls @param {HTMLElement} panel all that is in it
 * @param {HTMLElement} head the search field @param {() => void} [fitted] told each time the height is set */
export function keepFit(box, panel, head, fitted) {
  const win = /** @type {typeof globalThis | undefined} */ (/** @type {unknown} */ (box.ownerDocument?.defaultView));
  if (!win?.ResizeObserver) return;
  let closed = true;
  const fit = () => {
    if (!panel.offsetHeight) { closed = true; return; }
    // While it is closed it can't be scrolled, so what a new opening starts from is set here.
    const scrollTop = closed ? 0 : box.scrollTop;
    closed = false;
    box.style.maxHeight = MOST;
    const rows = /** @type {HTMLElement[]} */ ([...panel.querySelectorAll('li:not([hidden])')])
      .filter((row) => row.offsetHeight).map(span);
    const height = openHeight(rows, panel.offsetHeight, box.clientHeight);
    // One pixel is rounding, not more below.
    // The room can shrink before the rows are measured again, so the edge of the window still counts.
    if (height < panel.offsetHeight - 1) {
      box.style.maxHeight = `min(${MOST}, ${height + box.offsetHeight - box.clientHeight}px)`;
    }
    box.style.scrollPaddingBlockStart = `${head.offsetHeight}px`;
    box.scrollTop = scrollTop;
    fitted?.();
  };
  new win.ResizeObserver(fit).observe(panel);
  // The popover says how much room there is once it has been placed, which is after the rows are first drawn.
  let room = '';
  const placed = () => {
    const now = box.style.getPropertyValue('--available-height');
    if (now !== room) { room = now; fit(); }
  };
  if (win.MutationObserver) new win.MutationObserver(placed).observe(box, { attributeFilter: ['style'] });
  // After the popover has read its new room.
  win.addEventListener('resize', () => win.requestAnimationFrame(fit));
}
