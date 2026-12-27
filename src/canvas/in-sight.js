// What of the page can be seen between the bars that stand over it: the editor's own, a panel along the lower edge, or
// anything an app has there. They are found by asking what is drawn at the edges, so none has to be known here.

/** @param {HTMLElement} own something of the page's that lets the pointer through @param {number} x in the window
 * @returns {{ top: number, bottom: number }} in the window */
export function inSight(own, x) {
  const doc = own.ownerDocument, { innerHeight, innerWidth = Infinity } = doc.defaultView ?? {};
  if (!innerHeight) return { top: -Infinity, bottom: Infinity };
  const at = Math.max(1, Math.min(x, innerWidth - 2)), sight = { top: 0, bottom: innerHeight };
  const page = own.parentElement;
  /** What covers the page at `y`, as far as it reaches. @param {number} y */
  const over = (y) => {
    let piece = doc.elementFromPoint?.(at, y);
    if (!piece || !page || piece.contains(page)) return;
    // The canvas is seen here.
    if (piece.closest('[data-slot="agility-canvas"]')) return;
    // The outermost there: what hangs under a bar, as a message, is inside it and stands below its box.
    let box;
    for (; piece && !piece.contains(page); piece = piece.parentElement) {
      const { top, bottom, height } = piece.getBoundingClientRect();
      if (height && top <= y && bottom >= y) box = { top, bottom };
    }
    return box;
  };
  // One can stand on another.
  for (let n = 0; n < 4; n++) {
    const box = over(sight.bottom - 1);
    if (!box || box.top <= sight.top) break;
    sight.bottom = box.top;
  }
  for (let n = 0; n < 4; n++) {
    const box = over(sight.top + 1);
    if (!box || box.bottom >= sight.bottom) break;
    sight.top = box.bottom;
  }
  return sight;
}
