// When what was let go, a carried block or a new size, lands on the page.

/** Runs `land` in the next frame, before it is drawn: the page may scroll to what was dropped, and then all of it
 * slides. While an app has the drop, and hasn't answered, it waits for that.
 * @param {HTMLElement} canvas @param {HTMLElement | undefined} first one that was let go
 * @param {(() => boolean) | undefined} waits @param {() => void} land @returns {(() => void) | undefined} stops that */
export function whenAnswered(canvas, first, waits, land) {
  const win = canvas.ownerDocument.defaultView, editor = canvas.parentElement, Observer = win?.MutationObserver;
  if (!first?.isConnected || !Observer || !waits?.()) {
    if (win?.requestAnimationFrame) win.requestAnimationFrame(land); else land();
    return;
  }
  // The page is drawn again when the app has answered, whatever it said. A no that draws nothing is an error only.
  // Both can tell of one answer, and it lands once.
  let over = false;
  const answered = () => { if (!over && (!first.isConnected || !waits())) land(); };
  const observer = new Observer(answered), refused = () => setTimeout(answered);
  observer.observe(canvas, { childList: true });
  editor?.addEventListener('bp-agility:error', refused);
  return () => {
    over = true;
    observer.disconnect();
    editor?.removeEventListener('bp-agility:error', refused);
  };
}
