// Under 1660 px the inspector is a sheet pinned over the bottom of the window, at most 38dvh tall (index.html), so it
// never hides much of the canvas. Where the page leaves more room than that under the canvas (a short page, or one
// scrolled down), the sheet sits in the page below the canvas, covering nothing, and the cap only cut its last field
// off under the pinned Apply row. There the sheet takes the room it has, down to the window's bottom edge, so its
// bottom stays where the pinned sheet's is and nothing jumps as the page scrolls.

/** @param {Window & typeof globalThis} win @param {Element} aside the inspector, right after the editor */
export function fitSheetToRoom(win, aside) {
  const sheet = /** @type {HTMLElement} */ (aside);
  if (!win.requestAnimationFrame) return;
  let queued = false;
  const fit = () => {
    queued = false;
    sheet.style.removeProperty('max-height');
    const style = win.getComputedStyle(aside);
    if (style.position !== 'sticky' || style.bottom === 'auto') return;
    const above = aside.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
    const room = Math.floor(win.innerHeight - above - (parseFloat(style.marginTop) || 0));
    if (room > (parseFloat(style.maxHeight) || Infinity)) sheet.style.maxHeight = `${room}px`;
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    win.requestAnimationFrame(fit);
  };
  win.addEventListener('scroll', queue, { passive: true });
  win.addEventListener('resize', queue);
  // A selection pins or unpins the sheet, and the canvas above it changes height with each edit.
  if (win.ResizeObserver) {
    const watch = new win.ResizeObserver(queue);
    watch.observe(aside);
    if (aside.previousElementSibling) watch.observe(aside.previousElementSibling);
  }
  aside.ownerDocument.addEventListener('bp-agility:select', queue, true);
  queue();
}
