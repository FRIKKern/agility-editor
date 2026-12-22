// Work that follows the pointer, at most once for each frame the browser draws.

/** `run` right away the first time it is asked for in a frame, so it is on the screen in that same frame. Asked for
 * again before the frame is drawn, it waits for the next one, and then sees what is newest. A window without frames, as
 * in a test, runs it each time.
 * @param {Pick<Window, 'requestAnimationFrame'> | null | undefined} view @param {() => void} run */
export function onceAFrame(view, run) {
  const frames = Boolean(view?.requestAnimationFrame);
  let used = false, asked = false, over = false;
  const next = (/** @type {() => void} */ then) => view.requestAnimationFrame(() => { if (!over) then(); });
  // By now this frame's events are heard, so what it draws leaves the next frame free.
  const late = () => {
    if (used || !asked) return;
    asked = false;
    run();
  };
  return {
    /** The pointer has moved. */
    now() {
      if (used) { asked = true; return; }
      asked = false;
      used = frames;
      if (frames) next(() => { used = false; if (asked) next(late); });
      run();
    },
    /** Something else has changed: on the next frame, also when the pointer rests. */
    later() {
      if (!frames) { run(); return; }
      if (!asked && !used) next(late);
      asked = true;
    },
    end() { over = true; },
  };
}
