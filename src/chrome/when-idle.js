// Work the editor does once the browser is idle, so a save never waits on it.

/** A block that is carried, and the box of a drag or of a size that is pulled. Between two frames of it the browser is
 * idle too, but work of a quarter of a second would make the block stand still in the hand. */
const HELD = '[data-held], [data-slot=agility-ghost]', AGAIN = 200;

/**
 * Runs `work` once the browser is idle, so a save never waits on the email HTML or the terminal frame. Resolves once
 * `work` has run.
 * @param {Window | null} view @param {() => void} work @returns {Promise<void>}
 */
export function whenIdle(view, work) {
  return new Promise((resolve) => {
    const run = () => {
      if (view?.document?.querySelector?.(HELD)) { view.setTimeout(ask, AGAIN); return; }
      try { work(); } finally { resolve(); }
    };
    function ask() {
      if (typeof view?.requestIdleCallback === 'function') view.requestIdleCallback(run, { timeout: 500 });
      else (view?.setTimeout ?? setTimeout)(run, 0);
    }
    ask();
  });
}
