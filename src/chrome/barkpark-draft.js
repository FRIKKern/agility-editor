import { readPageShape } from '../core/page-shape.js';
import { answerError, CHANGED, checkShape, LIVE, problem, savedToFix, unreachable } from './barkpark-answer.js';
import { goneDrafts } from './barkpark-draft-gone.js';
import { firstSaves } from './barkpark-first-save.js';
import { lostAnswers } from './barkpark-lost-answer.js';
import { publishing } from './barkpark-publish.js';
import { publishRoutes, publishWrite } from './barkpark-publish-write.js';
import { asSent, draftRoutes, draftWrite, sameStored } from './barkpark-write.js';
import { DraftConflict } from './standalone-save-state.js';

const PUBLISH_UNKNOWN = 'Could not ask Barkpark whether the page was published, so your last edit wasn’t saved. '
  + 'Try again in a moment. Your edits are still here.';

export { draftRoutes, draftWrite, publishRoutes, publishWrite };

/** `draft` is false for a page that is only published. Its first save makes the draft.
 * @typedef {import('./standalone-shell.js').Draft & { draft?: boolean }} Draft */

/** What the host's own function gives, or a refusal as soon as `signal` ends: the function may not listen to it.
 * @template T @param {T | Promise<T>} work @param {AbortSignal | undefined} signal @returns {Promise<T>} */
async function until(work, signal) {
  if (!signal) return work;
  let stop = () => {};
  /** @type {Promise<never>} */ const ended = new Promise((_, fail) => { stop = () => fail(signal.reason); });
  if (signal.aborted) stop();
  signal.addEventListener('abort', stop, { once: true });
  try { return await Promise.race([work, ended]); } finally { signal.removeEventListener('abort', stop); }
}

/** The host supplies authorization per request. No token is stored in a draft, history or an element attribute.
 * @param {{ origin: string, workspace: string, project: string, dataset: string, id: string,
 *   token: () => string | Promise<string>, request?: typeof fetch }} options */
export function barkparkDraft({ origin, workspace, project, dataset, id, token, request = fetch }) {
  const routes = draftRoutes({ origin, workspace, project, dataset, id });
  const { draftId, readUrl, writeUrl } = routes;
  /** One request, authorized by the host. `change` says that it may change something, answered or not.
   * @param {string} url @param {AbortSignal | undefined} signal @param {string | undefined} body
   * @param {boolean} change */
  async function reach(url, signal, body, change) {
    if (typeof token !== 'function')
      throw new TypeError('token is not a function. Give `token` a function that returns the access token.');
    // Nothing is sent yet, so a stop here is safe for a save too.
    const bearer = await until(token(), signal).catch((error) => {
      throw signal?.aborted ? unreachable(error, true, false) : error;
    });
    if (!bearer) throw new Error('Sign in to access this draft.');
    const headers = { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' };
    let response;
    try {
      response = await until(
        request(url, { method: body ? 'POST' : 'GET', headers, body, signal, redirect: 'error' }), signal);
    } catch (error) {
      throw unreachable(error, signal?.aborted || error?.name === 'AbortError', change);
    }
    return { response, data: await until(response.json(), signal).catch(() => null) };
  }
  /** @param {string} url @param {AbortSignal} [signal] @param {import('./barkpark-answer.js').SentPage} [sent]
   * @param {string} [rev] @param {Record<string, unknown>} [set] */
  async function send(url, signal, sent, rev, set) {
    const body = sent && draftWrite(routes, url, rev, set);
    const step = !sent || url === writeUrl ? undefined : url === routes.tryUrl ? 'try' : 'first';
    const { response, data } = await reach(url, signal, body, !!sent && step !== 'try');
    const refused = answerError(response, data, sent, step);
    if (refused) throw refused;
    return data;
  }
  // A draft that is gone before the first save has been heard of is a conflict: its caller doesn't know of a draft.
  const first = firstSaves({ routes, contentOf: content, read, send,
    save: (draft, signal) => patch(draft, signal, false) });
  const gone = goneDrafts({ read, contentOf: content, opened: first.open });
  const lostSaves = lostAnswers({ read, contentOf: content });
  const publishes = publishing({ routes: publishRoutes({ origin, workspace, project, dataset, id }),
    contentOf: content, read, reach, check: first.check, opened: first.open });
  /** The mounted canvas edits the first section. Carry the rest through each atomic patch.
   * @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function read(signal) {
    const data = await send(readUrl, signal);
    if (data.result === null)
      throw problem('Barkpark has no page here that you can open. Check the address, or ask for access.',
        { missing: true });
    const { page } = readPageShape(data.result ?? data);
    const known = page && (page.id === id || (page.draft && page.id === draftId));
    if (!known || !page.sections.length)
      throw Object.assign(new Error('Could not open the requested page.'), { unclear: true });
    return { ...page, id: `${writeUrl}/${draftId}`, section: page.sections[0], values: page.values ?? {} };
  }
  /** Opens the page. What was sent before and never answered is no longer the author's.
   * @param {AbortSignal} [signal] */
  async function load(signal) {
    await publishes.asked(signal);
    const draft = await read(signal);
    if (!draft.draft) first.open(draft);
    publishes.loaded(draft);
    gone.known(draft);
    lostSaves.clear();
    return draft;
  }
  /** @param {Draft} draft */
  function content(draft) {
    if (!draft.rev || draft.id !== `${writeUrl}/${draftId}`) throw new Error('Load the draft before saving.');
    const { section, fields = [], values = {} } = draft;
    checkShape({ section, sections: draft.sections, fields, values });
    const sections = [section, ...draft.sections.slice(1)];
    return { sections, fields, values };
  }
  /** The draft, when it holds `set`. A published page is no draft of the author's, also with the same words: somebody
   * has published or deleted theirs. */
  async function readBack(set, signal) {
    const fresh = await read(signal);
    return fresh.draft && sameStored(asSent(set), asSent(content(fresh))) ? fresh : null;
  }
  /** Compare the attempted snapshot without issuing another mutation.
   * @param {Draft} draft @param {AbortSignal} [signal] */
  async function reconcile(draft, signal) {
    if (draft.draft === false) return first.reconcile(draft, signal);
    const fresh = await readBack(content(draft), signal);
    const landed = !!fresh && fresh.rev !== draft.rev;
    return { landed, draft: landed ? fresh : draft };
  }
  /** Resolves only for a saved draft, or for a published page without a change. `toFix` on it is what Barkpark will
   * refuse to publish.
   * @param {Draft} edited @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function save(edited, signal) {
    first.check();
    // After a publish without an answer, this version may be public by now. Then the save makes a new draft of it.
    const settled = publishes.unsettled(edited) ? await publishes.settle(edited, signal).catch(({ cause }) => {
      throw problem(PUBLISH_UNKNOWN, { cause });
    }) : edited;
    const draft = gone.instead(settled);
    const saved = await (draft.draft === false ? first.save(draft, signal).catch((error) => {
      if (error.message === LIVE) publishes.live();
      throw error;
    }) : patch(draft, signal));
    gone.known(saved);
    lostSaves.clear();
    return saved;
  }
  /** Saves a draft that is there. `again`: when it is gone, the next save may make a new one. When it is at the
   * author's own version, from a save without an answer, this one is sent once more, for that version.
   * @param {Draft} draft @param {AbortSignal | undefined} signal @param {boolean} [again] @returns {Promise<Draft>} */
  async function patch(draft, signal, again = true) {
    const set = content(draft), from = draft.rev;
    let at = from;
    const post = () => send(writeUrl, signal, set, at, set).catch((error) => {
      if (again && error.unconfirmed) lostSaves.note(from, at, set);
      throw error;
    });
    const receipt = await post().catch(async (error) => {
      if (error.missing) {
        const why = await gone.why(draft, error, signal, again);
        if (why.hear || why instanceof DraftConflict) lostSaves.over(from);
        throw why;
      }
      if (!again || !(error instanceof DraftConflict)) throw error;
      const own = await lostSaves.find(from, set, error, signal);
      at = own.rev;
      if (own.done) return { rev: at };
      // The draft was there a moment ago, so somebody has just published or deleted it.
      return post().catch((refused) => { throw refused.missing ? new DraftConflict(CHANGED) : refused; });
    });
    const toFix = savedToFix(receipt, set);
    const result = receipt.results?.[0];
    const rev = receipt.rev ?? result?.rev ?? result?.document?._rev;
    if (typeof rev === 'string' && rev) return { ...draft, sections: set.sections, rev, toFix };
    // Some mutation receipts carry only an id. Never adopt a later writer's revision for our local content.
    const fresh = await readBack(set, signal).catch(error => {
      if (again) lostSaves.note(from, at, set, true);
      throw Object.assign(error, { unconfirmed: true });
    });
    if (!fresh) {
      lostSaves.over(from);
      throw new DraftConflict('The server draft differs from your edit. Your edits are still here.');
    }
    return { ...fresh, toFix };
  }
  const { review, publish, settle, unsettled, standing, lost, refuse } = publishes;
  return { load, save, reconcile, review, publish, settle, unsettled, standing, lost, refuse,
    /** Whether a save has shown that this type has no drafts, so that nothing can be published from here. */
    get noDrafts() { return publishes.noDrafts; } };
}
