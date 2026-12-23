// Whether the author has gone on to something else since a press whose answer comes later: no answer moves the page or
// the focus away from somebody who has scrolled, pressed or typed meanwhile.

const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];

/** @param {Window} win @returns {{ start: () => void, still: () => boolean }} `start`: from now on. `still`: nothing
 * is done since */
export function goneOn(win) {
  let acted = false, y = 0;
  const act = (/** @type {Event} */ event) => { acted ||= !(/** @type {KeyboardEvent} */ (event).repeat); };
  for (const type of ACTS) win.addEventListener(type, act, { capture: true, passive: true });
  return { start() { acted = false; y = win.scrollY; }, still: () => !acted && win.scrollY === y };
}
