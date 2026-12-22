// A host may call save() while a save is on its way (docs/SDK.md). All calls that come meanwhile share one save: it
// starts when the first is over, and takes the page as it is then. Each call hears how its own save ended.

/** `promise`, or the reason of `signal` as soon as the caller gives up. @template T @param {Promise<T>} promise
 * @param {AbortSignal} [signal] @returns {Promise<T>} */
function unless(promise, signal) {
  if (!signal) return promise;
  return new Promise((done, fail) => {
    const stop = () => fail(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    promise.then(done, fail).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** @template T @param {(signal?: AbortSignal) => Promise<T>} save sends the page as it is now
 * @param {() => T | null} stored what a save that went well has stored, when nothing has changed since
 * @returns {(signal?: AbortSignal) => Promise<T>} */
export function saveTurns(save, stored) {
  /** @type {{ promise: Promise<T>, signal?: AbortSignal } | null} */ let running = null;
  const start = (/** @type {AbortSignal | undefined} */ signal) => {
    const mine = { promise: save(signal), signal }, over = () => { if (running === mine) running = null; };
    running = mine;
    mine.promise.then(over, over);
    return mine.promise;
  };
  return async function turn(signal) {
    const before = running;
    if (!before) return start(signal);
    const well = await unless(before.promise.then(() => true, () => false), signal); // its own caller hears why not
    const shared = running; // it started after this call, so it has these words
    // After one that failed, an unchanged page isn't known to be stored: it may be someone else's by now.
    if (!shared) return (well && stored()) || start(signal);
    try { return structuredClone(await unless(shared.promise, signal)); } catch (error) {
      // Whoever started it gave up. The others still want theirs.
      if (shared.signal?.aborted && !signal?.aborted) return turn(signal);
      throw error;
    }
  };
}
