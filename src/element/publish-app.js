// Publishing from a mounted editor: the step before it, and the press. What has to be done first is decided here, once,
// for the panel, for the methods and for the host. What is known about the last publish is the handle's to say
// (standing in chrome/barkpark-publish.js).
import { NO_DRAFTS, NOTHING, SAY, stopped } from '../chrome/barkpark-publish-answer.js';
import { thenPublish } from '../chrome/publish-first.js';
import { titleFirst } from '../model/new-page.js';
import { savesItself } from './receive-door.js';

export { saveTurns, waitingMove } from './save-turns.js';

/** @typedef {import('../chrome/barkpark-draft.js').Draft} Draft */
/** @typedef {import('../chrome/barkpark-publish.js').Review} Review */
/** @typedef {import('../chrome/barkpark-publish-answer.js').Reason} Reason */

const NOT_HERE = 'Only a page in Barkpark can be published.';

/** @param {{ store: ReturnType<typeof import('../chrome/barkpark-draft.js').barkparkDraft> | undefined,
 *   editor: { readOnly: boolean, isProofClean(): boolean }, page: () => Draft, keep: (page: Draft) => void,
 *   toSave: () => boolean, beside: { readonly first: string }, editing: () => boolean,
 *   request: (work: (signal: AbortSignal) => Promise<any>, signal?: AbortSignal) => Promise<any> }} app */
export function publishApp({ store, editor, page, keep, toSave, beside, editing, request }) {
  /** @type {{ seen: Review, answer: Promise<Draft> } | undefined} */ let publishing;
  if (store) savesItself(editor);

  /** Whether the author's own publish is known to have landed as the version shown. */
  const landed = () => store?.standing(page()) === 'published';
  /** What to do before this page can be published. @returns {{ reason: Reason, what: string, whole?: boolean } | null}
   *   `whole`: it says it all, whatever is known */
  function first() {
    if (store.lost(page())) return { reason: 'changed', what: SAY.reload };
    if (store.noDrafts) return { reason: 'nothing', what: NO_DRAFTS, whole: true };
    // A save doesn't take a number or a new field, so they come first. On a locked page nobody can apply them.
    if (beside.first) return editor.readOnly ? { reason: 'unchecked', what: SAY.readOnly }
      : { reason: 'unsaved', what: thenPublish(beside.first) };
    if (toSave()) return { reason: 'unsaved', what: SAY.saveFirst };
    if (page().draft === false || landed()) return { reason: 'nothing', what: NOTHING, whole: true };
    if (editing()) return { reason: 'unsaved', what: SAY.closeFirst };
    if (editor.readOnly) return { reason: 'unchecked', what: SAY.readOnly };
    if (titleFirst(page().section)) return { reason: 'unchecked', what: SAY.titleFirst };
    // As the bar's Publish request: a clean check of this very version.
    return editor.isProofClean() ? null : { reason: 'unchecked', what: SAY.checkFirst };
  }
  function ready() {
    const stop = first();
    if (stop) throw stop.whole ? stopped(stop.reason, stop.what) : store.refuse(page(), stop);
  }
  /** After a publish without an answer, Barkpark is asked before anything is said. @param {AbortSignal} signal */
  async function settle(signal) {
    if (store.unsettled(page())) keep(await store.settle(page(), signal));
  }
  /** @template T @param {(signal: AbortSignal) => Promise<T>} work @param {AbortSignal} [signal]
   * @returns {Promise<T>} */
  function ask(work, signal) {
    if (!store) return Promise.reject(new Error(NOT_HERE));
    // What is known already needs no asking.
    if (!store.unsettled(page()) && !landed()) {
      try { ready(); } catch (error) { return Promise.reject(error); }
    }
    return request(work, signal);
  }

  /** @param {AbortSignal} [signal] @returns {Promise<Review>} */
  const review = signal => ask(async pending => {
    await settle(pending);
    ready();
    const seen = await store.review(page(), pending);
    // The author may have written on meanwhile.
    ready();
    return seen;
  }, signal);
  /** Two presses on the same review are one publish.
   * @param {Review} seen @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  function publish(seen, signal) {
    if (publishing && publishing.seen === seen) return publishing.answer;
    const answer = ask(async pending => {
      // One that nothing stops asks by itself.
      if (first()) {
        await settle(pending);
        if (!landed()) ready();
      }
      keep(await store.publish(page(), seen, pending));
      return structuredClone(page());
    }, signal).finally(() => { if (publishing?.answer === answer) publishing = undefined; });
    publishing ??= { seen, answer };
    return answer;
  }

  return { review, publish,
    get block() { return store ? first()?.what ?? '' : NOT_HERE; },
    get landed() { return landed(); },
    get unconfirmed() { return store?.standing(page()) === 'unknown'; } };
}
