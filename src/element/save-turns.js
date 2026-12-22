// A host may call save() while a save is on its way (docs/SDK.md). All calls that come meanwhile share the next one: it
// starts in the same step as the running one ends, and takes the page as it is then.
//
// Some refusals the author has to hear before anything more is sent (`hear` in ../chrome/barkpark-answer.js): their
// page was published, and the next save would make a new draft. Only a save the author starts after that is sent: one
// with words written since, or one after a press on a control of the app's, such as Save, or Ctrl+S or ⌘S. All others
// get the same refusal, whether they waited, come from a timer or try again by themselves. So an app needs to do
// nothing for it.

const CONTROL = 'button, input, a, summary, [role=button], [role=menuitem], ui-button';

/** @template T @param {(signal: AbortSignal) => Promise<T>} save sends the page as it is now
 * @param {() => T | null} stored what the last save has stored, when that is all there is
 * @param {{ root?: Element, page?: () => unknown }} [where] the editor, and what is on the page now */
export function saveTurns(save, stored, { root, page = () => null } = {}) {
  /** One save and those who wait for it. @typedef {{ callers: number, stop: AbortController, ended: Promise<T>,
   *   end: (answer: T | Promise<T>) => void }} Turn */
  /** @type {Turn | null} */ let running = null;
  /** @type {Turn | null} */ let next = null;
  /** The refusal to be heard, with the page as it was then. @type {{ error: Error, words: string } | null} */
  let news = null;
  const words = () => JSON.stringify(page()), win = root?.ownerDocument.defaultView;
  const acts = /** @type {const} */ (['click', 'keydown']);
  const started = () => {
    news = null;
    for (const act of acts) win?.removeEventListener(act, acted, true);
  };
  function acted(/** @type {any} */ event) {
    const press = event.type === 'click' ? !root.contains(event.target)
      && event.composedPath().some((/** @type {any} */ node) => node.matches?.(CONTROL))
      : (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's';
    if (press || !root.isConnected) started();
  }
  function tell(/** @type {Error} */ error) {
    news = { error, words: words() };
    for (const act of acts) win?.addEventListener(act, acted, true);
  }
  function turn() {
    let end = /** @type {Turn['end']} */ (() => {});
    const ended = /** @type {Promise<T>} */ (new Promise((done) => { end = done; }));
    return { callers: 0, stop: new AbortController(), ended, end };
  }
  /** @param {Turn} mine */
  function run(mine) {
    running = mine;
    const answer = save(mine.stop.signal), over = (/** @type {boolean} */ well, /** @type {any} */ error = null) => {
      const after = next, same = well && after ? stored() : null;
      running = next = null;
      if (error?.hear) tell(error);
      if (same) after?.end(same); else if (news) after?.end(Promise.reject(news.error)); else if (after) run(after);
    };
    mine.end(answer);
    answer.then(() => over(true), (error) => over(false, error));
  }
  return {
    /** Whether a save is on its way or waits. */ get pending() { return running !== null; },
    /** The page was opened again, so there is nothing left to hear. */ opened: started,
    /** `signal` ends the caller's own waiting. The save is stopped once every caller has given up.
     * @param {AbortSignal} [signal] @returns {Promise<T>} a copy of its own for each caller */
    save(signal) {
      if (signal?.aborted) return Promise.reject(signal.reason);
      if (news && news.words === words()) return Promise.reject(news.error);
      if (news) started();
      const mine = running ? next ??= turn() : turn();
      mine.callers += 1;
      if (!running) run(mine);
      return new Promise((done, fail) => {
        const quit = () => {
          mine.callers -= 1;
          // The last one hears how the request itself ended: the page may be stored already.
          if (!mine.callers && mine !== next) return mine.stop.abort(signal?.reason);
          if (!mine.callers) next = null;
          fail(signal?.reason);
        };
        signal?.addEventListener('abort', quit, { once: true });
        mine.ended.then((answer) => done(structuredClone(answer)), fail)
          .finally(() => signal?.removeEventListener('abort', quit));
      });
    },
  };
}
