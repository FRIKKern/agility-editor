// Under 1660 px the inspector is a sheet pinned over the bottom of the window, at most 38dvh tall (index.html), so it
// never hides much of the canvas. Where the page leaves more room than that under the canvas (a short page, or one
// scrolled down), the sheet sits in the page below the canvas, covering nothing, and the cap only cut its last field
// off under the pinned Apply row. There the sheet takes the room it has, down to the window's bottom edge.
// It grows only when the selection, its content or the window changes, never as the page scrolls: a control the
// author is reaching for in the sheet must not move under the pointer. Scrolling back up only gives the room back,
// so a grown sheet never covers more of the canvas than the cap.

/** @param {Window & typeof globalThis} win @param {Element} aside the inspector, right after the editor */
export function fitSheetToRoom(win, aside) {
  const sheet = /** @type {HTMLElement} */ (aside);
  if (!win.requestAnimationFrame) return;
  /** @type {'grow' | 'shrink' | ''} */ let queued = '';
  const fit = () => {
    const grow = queued === 'grow';
    queued = '';
    const now = parseFloat(sheet.style.maxHeight) || 0;
    sheet.style.removeProperty('max-height');
    const style = win.getComputedStyle(aside);
    if (style.position !== 'sticky' || style.bottom === 'auto') return;
    const above = aside.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
    const room = Math.floor(win.innerHeight - above - (parseFloat(style.marginTop) || 0));
    const fits = room > (parseFloat(style.maxHeight) || Infinity) ? (grow ? room : Math.min(room, now)) : 0;
    if (fits) sheet.style.maxHeight = `${fits}px`;
  };
  const queue = (/** @type {'grow' | 'shrink'} */ how) => {
    if (!queued) win.requestAnimationFrame(fit);
    if (queued !== 'grow') queued = how;
  };
  win.addEventListener('scroll', () => queue('shrink'), { passive: true });
  win.addEventListener('resize', () => queue('grow'));
  // A selection pins or unpins the sheet, and the canvas above it changes height with each edit.
  if (win.ResizeObserver) {
    const watch = new win.ResizeObserver(() => queue('grow'));
    watch.observe(aside);
    if (aside.previousElementSibling) watch.observe(aside.previousElementSibling);
  }
  aside.ownerDocument.addEventListener('bp-agility:select', () => queue('grow'), true);
  queue('grow');
}
