// Work that follows the pointer, at most once for each frame the browser draws.

/** `run` right away when nothing is drawn since the last frame, so it is on the screen in the one that comes. Asked for
 * again before that, it waits for the next, and then sees what is newest. A window without frames, as in a test, runs
 * it each time.
 * @param {Pick<Window, 'requestAnimationFrame'> | null | undefined} view @param {() => void} run */
export function onceAFrame(view, run) {
  const frames = Boolean(view?.requestAnimationFrame);
  // Drawn since the last frame's callback: by a move, which is on its way to this frame, or by that callback itself.
  /** @type {'' | 'move' | 'callback'} */ let drawn = '';
  let asked = false, waiting = false, over = false;
  function wait() {
    if (waiting) return;
    waiting = true;
    view.requestAnimationFrame(() => {
      waiting = false;
      if (over) return;
      const taken = drawn === 'move';
      drawn = '';
      if (!asked) return;
      // This frame has its drawing already: the next one gets what came after it.
      if (!taken) {
        asked = false;
        drawn = 'callback';
      }
      wait();
      if (!taken) run();
    });
  }
  return {
    /** The pointer has moved. */
    now() {
      if (over) return;
      if (!frames) { run(); return; }
      asked = Boolean(drawn);
      if (!drawn) drawn = 'move';
      wait();
      if (!asked) run();
    },
    /** Something else has changed: on the next frame, also when the pointer rests. */
    later() {
      if (over) return;
      if (!frames) { run(); return; }
      asked = true;
      wait();
    },
    end() { over = true; },
  };
}
