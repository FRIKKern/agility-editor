// When what was let go, a carried block or a new size, lands on the page.

/** Runs `land` in the next frame, before it is drawn: the page may scroll to what was dropped, and then all of it
 * slides. While an app has the drop, and hasn't answered, it waits for that.
 * @param {HTMLElement} canvas @param {HTMLElement | undefined} first one that was let go
 * @param {(() => boolean) | undefined} waits @param {(late: boolean) => void} land whether a frame passed waiting
 * @returns {(() => void) | undefined} stops that */
export function whenAnswered(canvas, first, waits, land) {
  const win = canvas.ownerDocument.defaultView, editor = canvas.parentElement, Observer = win?.MutationObserver;
  if (!first?.isConnected || !Observer || !waits?.()) {
    if (win?.requestAnimationFrame) win.requestAnimationFrame(() => land(false)); else land(false);
    return;
  }
  // The page is drawn again when the app has answered, whatever it said. A no that draws nothing is an error only,
  // and a block with an open text in it isn't replaced: then only the step tells of a yes. The step and the error
  // are the answer, also when the author has chosen something else, where `waits` can't tell. So is a step that is
  // given up without one. It lands once.
  // After another frame the positions of blocks already in flight are out of date.
  let over = false, late = !win?.requestAnimationFrame;
  win?.requestAnimationFrame?.(() => { late = true; });
  const answered = () => { if (!over && (!first.isConnected || !waits())) land(late); };
  const observer = new Observer(answered), told = () => { setTimeout(() => { if (!over) land(late); }); };
  const types = ['bp-agility:ops', 'bp-agility:error', 'bp-agility:given-up'];
  observer.observe(canvas, { childList: true });
  for (const type of types) editor?.addEventListener(type, told);
  return () => {
    over = true;
    observer.disconnect();
    for (const type of types) editor?.removeEventListener(type, told);
  };
}
