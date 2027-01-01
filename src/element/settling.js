// A step is put in the page, and then told of. The app's listeners run in the middle of that, and the editor isn't done
// with the step until it is over: what is taken in then would take the rest of it away. So somebody else's change waits
// (receive-door.js), and so does what the app is to be asked for (app-undo.js).

/** One for each editor. `on`: whether a step is being put in or told of now. */
export function createSettling() {
  let depth = 0;
  const over = () => { depth -= 1; };
  /** @type {((well: boolean) => void)[]} */ const waiting = [];
  const end = (/** @type {boolean} */ well) => { for (const done of waiting.splice(0)) done(well); };
  return {
    get on() { return depth > 0; },
    /** Runs `run` as a part of it, and lets go also when that throws. `well`: it is a step of the author's that has its
     * answer, and whether that is a yes. An Undo that waited for it comes in the next microtask, and goes first.
     * @param {() => void} run @param {boolean} [well] */
    during(run, well) {
      depth += 1;
      try { run(); } finally {
        if (well === undefined) over();
        else {
          queueMicrotask(over);
          end(well);
        }
      }
    },
    /** Once the step that waits for the app's answer is over. @returns {Promise<boolean>} whether it went in */
    ended: () => new Promise((done) => { waiting.push(done); }),
    end,
  };
}
