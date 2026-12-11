// Work the editor does once the browser is idle, so a save never waits on it.

/**
 * Runs `work` once the browser is idle, so a save never waits on the email HTML or the terminal frame. Resolves once
 * `work` has run.
 * @param {Window | null} view @param {() => void} work @returns {Promise<void>}
 */
export function whenIdle(view, work) {
  return new Promise((resolve) => {
    const run = () => {
      try { work(); } finally { resolve(); }
    };
    if (typeof view?.requestIdleCallback === 'function') view.requestIdleCallback(run, { timeout: 500 });
    else (view?.setTimeout ?? setTimeout)(run, 0);
  });
}
