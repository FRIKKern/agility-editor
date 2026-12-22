// Work that follows the pointer, at most once for each frame the browser draws.

/** `run` right away the first time it is asked for in a frame, so it is on the screen in that same frame. Asked for
 * again before the frame is drawn, it waits for the next one, and then sees what is newest. A window without frames, as
 * in a test, runs it each time.
 * @param {Pick<Window, 'requestAnimationFrame'> | null | undefined} view @param {() => void} run */
export function onceAFrame(view, run) {
  const frames = Boolean(view?.requestAnimationFrame);
  // `used`: this frame has its drawing. `asked`: something came after it. `waiting`: the next frame is asked for.
  let used = false, asked = false, waiting = false, over = false;
  const wait = () => {
    if (waiting) return;
    waiting = true;
    view.requestAnimationFrame(() => {
      waiting = used = false;
      if (!asked || over) return;
      asked = false;
      run();
    });
  };
  return {
    /** The pointer has moved. */
    now() {
      if (frames) wait();
      if (used) { asked = true; return; }
      asked = false;
      used = frames;
      run();
    },
    /** Something else has changed: on the next frame, also when the pointer rests. */
    later() {
      if (!frames) { run(); return; }
      asked = true;
      wait();
    },
    end() { over = true; },
  };
}
