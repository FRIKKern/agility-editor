// A host may call save() while a save is on its way (docs/SDK.md). All calls that come meanwhile share the next one: it
// starts in the same step as the running one ends, and takes the page as it is then.
// One refusal is for all who had asked by then: the author's page was published, and the next save would make a new
// draft of it (`hear` in ../chrome/barkpark-answer.js). They get it too, and nothing is sent. The next call is sent.

import { STANDALONE_HISTORY } from '../history/stack.js';

/** A move that waits for the app's answer (`accept`) as a save, a publish or a reopen ends. The app has said nothing to
 * it yet, so it isn't in the page, and no save has it.
 * @param {import('./bp-agility.js').BpAgility} editor @param {AbortSignal} signal once the editor is taken down
 * @param {() => void} over a move that a save left waiting is over */
export function waitingMove(editor, signal, over) {
  const step = () => editor[STANDALONE_HISTORY]();
  step().request.saves = true;
  /** The blocks in every page that was opened or saved, or sent without an answer. Any other was never saved.
   * @type {Set<string>} */ const known = new Set();
  /** The last such page. @type {import('../model/types.js').Section} */ let last;
  const note = (/** @type {{ section: import('../model/types.js').Section }} */ { section }) => {
    for (const { id } of (last = section)?.blocks ?? []) known.add(id);
    return true;
  };
  note(editor);
  return {
    /** A save got through with this page, or may have: it got no answer. Not one that was refused. */ sent: note,
    /** Whether one was left waiting. */
    get left() { return !signal.aborted && step().request.held !== undefined; },
    /** A save or a publish ended with `rev`. @param {string} rev */
    ended(rev) { step().setRev(rev, over); },
    /** `load` puts the page in again. The move goes with the page before it, and that is said on this one.
     * @param {() => void} load @param {{ section: import('../model/types.js').Section }} saved the page last saved */
    reopened(load, saved) {
      const { moving, request } = step(), more = request.goes();
      const of = request.reopened(editor.section, [saved.section, last], known);
      load();
      note(editor);
      const said = moving && of(editor.section);
      // In few words the move alone is told of. There is no room for more.
      if (said) request.lost(moving, '', (label) => {
        const [all, few] = said(label);
        return [[all, more].filter(Boolean).join(' '), few];
      });
      else if (more) request.lost('', '', () => [more, more]);
    },
  };
}

/** @template T @param {(signal: AbortSignal) => Promise<T>} save sends the page as it is now
 * @param {() => T | null} stored what the last save has stored, when that is all there is */
export function saveTurns(save, stored) {
  /** One save and those who wait for it. @typedef {{ callers: number, stop: AbortController, ended: Promise<T>,
   *   end: (answer: T | Promise<T>) => void }} Turn */
  /** @type {Turn | null} */ let running = null;
  /** @type {Turn | null} */ let next = null;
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
      if (same) after?.end(same); else if (error?.hear) after?.end(Promise.reject(error)); else if (after) run(after);
    };
    mine.end(answer);
    // When its callers are told. A call that comes before they hear is one of those that waited, but for the last step:
    // three microtasks after `bp-agility:reopen`, exactly, it goes through just before the first of them hears.
    mine.ended.then(() => over(true), (error) => over(false, error));
  }
  return {
    /** Whether a save is on its way or waits. */ get pending() { return running !== null; },
    /** `signal` ends the caller's own waiting. The save is stopped once every caller has given up.
     * @param {AbortSignal} [signal] @returns {Promise<T>} a copy of its own for each caller */
    save(signal) {
      if (signal?.aborted) return Promise.reject(signal.reason);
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
