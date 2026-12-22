// A frame (the email's) is a page of its own: a file dragged over it never reaches this one, and the browser opens it.
// So the frames let the pointer through while something is dragged in from outside. A file can come straight in over
// a frame, with no word to this page first, so they already do so once the pointer or the focus has left the window,
// which it must to fetch a file. The first move of a mouse, a touch or the window's focus gives them the pointer back.

/** @param {Document} doc @returns {{ off: () => void }} */
export function dragFrames(doc) {
  const win = /** @type {Window} */ (doc.defaultView);
  const set = (/** @type {string} */ value) => {
    for (const { style } of doc.querySelectorAll('iframe')) {
      if (style.pointerEvents !== value) style.pointerEvents = value;
    }
  };
  const off = () => set('none'), on = () => set('');
  doc.documentElement.addEventListener('mouseleave', off);
  // A press in a frame takes the window's focus into it: the document still has it then.
  win.addEventListener('blur', () => win.setTimeout(() => { if (!doc.hasFocus()) off(); }));
  // A page that scrolls under a pointer that stands still also sends a move, to where it already was.
  let x = NaN, y = NaN;
  win.addEventListener('pointermove', ({ clientX, clientY }) => {
    if (clientX !== x || clientY !== y) on();
    [x, y] = [clientX, clientY];
  }, true);
  win.addEventListener('pointerdown', on, true);
  win.addEventListener('focus', on); // the window's own: a focus inside the page doesn't come this far
  return { off };
}
