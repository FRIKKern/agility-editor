// A block that is let go past an open text stays in sight. The page is drawn anew then, and the text's own block is the
// only one that stays (kept-text.js). The browser's scroll anchoring holds on to it, and scrolls by the height of what
// came in or went over it, so the block went out of sight. Safari has no scroll anchoring, and nothing to turn off.

/** How many drops still hold it off, for each canvas. @type {WeakMap<HTMLElement, number>} */
const drops = new WeakMap();

/** The editor's own scrolling must wait too. @param {HTMLElement} canvas */
export const pageStands = (canvas) => !!drops.get(canvas);

/** Before a drop is stored: with a text open, the browser holds nothing in `canvas` still until the drop has landed.
 * On the canvas and not the page: there it also counts where an app scrolls it, and top-row.js has the page's own.
 * @param {HTMLElement} canvas @returns {(() => void) | undefined} for when it has landed: two frames later the browser
 * may again, once no other drop is on its way */
export function letPageStand(canvas) {
  const win = canvas.ownerDocument.defaultView;
  if (!win?.requestAnimationFrame || !canvas.querySelectorAll('[data-slot="agility-text"]').length) return;
  drops.set(canvas, (drops.get(canvas) ?? 0) + 1);
  canvas.style.overflowAnchor = 'none';
  return () => win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
    const left = (drops.get(canvas) ?? 1) - 1;
    drops.set(canvas, left);
    if (!left) canvas.style.overflowAnchor = '';
  }));
}
