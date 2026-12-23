// Work the editor does once the browser is idle, so a save never waits on it.

/** A block that is carried, and the box of a drag or of a size that is pulled. Between two frames of it the browser is
 * idle too, but work of a quarter of a second would make the block stand still in the hand. */
const HELD = '[data-held], [data-slot=agility-ghost]', AGAIN = 200;
/** So long after a press on the page what was let go may still be gliding to its place, in ms. */
const LANDS = 400;

/** Whether a press on the page is on, or just over: it may be about to lift a block. For each window, once.
 * @type {WeakMap<object, () => boolean>} */
const presses = new WeakMap();

/** @param {Window} view @returns {() => boolean} */
function pressOn(view) {
  const known = presses.get(view);
  if (known) return known;
  let down = false, until = 0;
  const on = (/** @type {string} */ type, /** @type {(event: any) => void} */ run) =>
    view.addEventListener?.(type, run, { capture: true, passive: true });
  const up = () => { if (down) [down, until] = [false, Date.now() + LANDS]; };
  on('pointerdown', ({ target }) => { down = Boolean(target?.closest?.('[data-slot=agility-canvas]')); });
  // A press whose end never came, as when a menu took it, is over when the mouse moves without a button, or at a key.
  on('pointermove', ({ pointerType, buttons }) => { if (pointerType === 'mouse' && !buttons) up(); });
  for (const type of ['pointerup', 'pointercancel', 'keydown']) on(type, up);
  // The window's own. A press moves the focus, and what had it tells of a blur too.
  on('blur', ({ target }) => { if (target === view) up(); });
  const pressed = () => down || Date.now() < until;
  presses.set(view, pressed);
  return pressed;
}

/**
 * Runs `work` once the browser is idle, so a save never waits on the email HTML or the terminal frame, and not from a
 * press on the page until what it lifted has landed. Resolves once `work` has run.
 * @param {Window | null} view @param {() => void} work @returns {Promise<void>}
 */
export function whenIdle(view, work) {
  const pressed = view ? pressOn(view) : () => false;
  return new Promise((resolve) => {
    const run = () => {
      if (pressed() || view?.document?.querySelector?.(HELD)) { view?.setTimeout(ask, AGAIN); return; }
      try { work(); } finally { resolve(); }
    };
    function ask() {
      if (typeof view?.requestIdleCallback === 'function') view.requestIdleCallback(run, { timeout: 500 });
      else (view?.setTimeout ?? setTimeout)(run, 0);
    }
    ask();
  });
}
