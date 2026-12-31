import { readPageShape } from '../core/page-shape.js';
import { ownRecord } from '../model/own-data.js';
import { fieldCopyError } from '../model/saved-fields.js';
import { answerError, checkShape, LIVE, problem, savedToFix, unreachable, whyNotOpen } from './barkpark-answer.js';
import { goneDrafts } from './barkpark-draft-gone.js';
import { firstSaves } from './barkpark-first-save.js';
import { lostAnswers, newKey, storedRev } from './barkpark-lost-answer.js';
import { publishing } from './barkpark-publish.js';
import { publishRoutes, publishWrite } from './barkpark-publish-write.js';
import { asSent, draftRoutes, draftWrite, sameStored } from './barkpark-write.js';
import { DraftConflict } from './standalone-save-state.js';

const PUBLISH_UNKNOWN = 'Could not ask Barkpark whether the page was published, so your last edit wasn’t saved. '
  + 'Try again in a moment. Your edits are still here.';
/** Refusals that can come before Barkpark, or before it looks at the key: they say nothing of the save itself. */
const TOO_EARLY = [401, 403, 408, 429];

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
 * `saveKeys`: a save of a draft has an `Idempotency-Key` header, so that one whose answer is lost can be sent again
 * and known. It is off until the host says that the header gets through: a browser stops every save to another origin
 * that doesn't allow it (docs/SDK.md).
 * @param {{ origin: string, workspace: string, project: string, dataset: string, id: string,
 *   token: () => string | Promise<string>, request?: typeof fetch, saveKeys?: boolean }} options */
export function barkparkDraft({ origin, workspace, project, dataset, id, token, request = fetch, saveKeys = false }) {
  const routes = draftRoutes({ origin, workspace, project, dataset, id });
  const { draftId, readUrl, writeUrl } = routes;
  /** One request, authorized by the host. `change` says that it may change something, answered or not.
   * @param {string} url @param {AbortSignal | undefined} signal @param {string | undefined} body
   * @param {boolean} change @param {string} [key] */
  async function reach(url, signal, body, change, key) {
    if (typeof token !== 'function')
      throw new TypeError('token is not a function. Give `token` a function that returns the access token.');
    // Nothing is sent yet, so a stop here is safe for a save too.
    const bearer = await until(token(), signal).catch((error) => {
      throw signal?.aborted ? unreachable(error, true, false) : error;
    });
    if (!bearer) throw new Error('Sign in to access this draft.');
    const headers = { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json',
      ...(key && { 'Idempotency-Key': key }) };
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
   * @param {string} [rev] @param {Record<string, unknown>} [set] @param {string} [key] of a save that has one */
  async function send(url, signal, sent, rev, set, key) {
    const body = sent && draftWrite(routes, url, rev, set);
    const step = !sent || url === writeUrl ? undefined : url === routes.tryUrl ? 'try' : 'first';
    const { response, data } = await reach(url, signal, body, !!sent && step !== 'try', key);
    // It was stored, and then something went wrong. The answer has no version, and Barkpark gives it again each time.
    if (key && response.status >= 500 && response.headers.get('idempotency-committed') === 'true') return {};
    const refused = answerError(response, data, sent, step);
    if (refused && key) refused.answered = !refused.unconfirmed && !TOO_EARLY.includes(response.status);
    if (refused) throw refused;
    return data;
  }
  // A draft that is gone before the first save has been heard of is a conflict: its caller doesn't know of a draft.
  const first = firstSaves({ routes, contentOf: content, read, send,
    save: (draft, signal) => patch(draft, signal, false) });
  const gone = goneDrafts({ read, contentOf: content, opened: first.open });
  const lostSaves = lostAnswers({ read, gone,
    send: ({ set, rev, key }, signal) => send(writeUrl, signal, set, rev, set, key) });
  const publishes = publishing({ routes: publishRoutes({ origin, workspace, project, dataset, id }),
    contentOf: content, read, reach, check: first.check, opened: first.open });
  /** The mounted canvas edits the first section. Carry the rest through each atomic patch.
   * @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function read(signal) {
    const data = await send(readUrl, signal);
    if (data.result === null)
      throw problem('Barkpark has no page here that you can open. Check the address, or ask for access.',
        { missing: true });
    const asked = data.result ?? data, { page, findings } = readPageShape(asked);
    // A page that can't be read is known by its id too, read without running a getter. Of another page nothing is said.
    const { id: its, draft } = page ?? ownRecord(asked), known = its === id || (draft === true && its === draftId);
    if (!known || !page?.sections.length)
      throw problem(`Could not open the requested page.${known ? whyNotOpen(findings) : ''}`, { unclear: true });
    return { ...page, id: `${writeUrl}/${draftId}`, section: page.sections[0], values: page.values ?? {} };
  }
  /** Opens the page. What was sent before and never answered is no longer the author's.
   * @param {AbortSignal} [signal] */
  async function load(signal) {
    await publishes.asked(signal);
    const draft = await read(signal);
    const why = fieldCopyError(draft.fields);
    if (why) throw problem(`Could not open the requested page. ${why}`, { unclear: true });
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
    const draft = gone.instead({ ...settled, rev: lostSaves.at(settled.rev) });
    const saved = await (draft.draft === false ? first.save(draft, signal).catch((error) => {
      if (error.message === LIVE) publishes.live();
      throw error;
    }) : patch(draft, signal));
    gone.known(saved);
    lostSaves.clear();
    return saved;
  }
  /** Saves a draft that is there. `again`: when it is gone, the next save may make a new one.
   * @param {Draft} draft @param {AbortSignal | undefined} signal @param {boolean} [again] @returns {Promise<Draft>} */
  async function patch(draft, signal, again = true) {
    const set = content(draft), { rev: from } = draft, key = again && saveKeys ? newKey() : undefined;
    /** Nobody knows what became of this save. @param {any} error */
    const unheard = (error) => {
      if (again && !key) lostSaves.unheard(from);
      return error;
    };
    const stored = key && await lostSaves.settle(draft, asSent(set), signal);
    if (stored) return { ...draft, sections: set.sections, ...stored };
    const receipt = await send(writeUrl, signal, set, from, set, key).catch(async (error) => {
      if (key && error.unconfirmed) throw lostSaves.note({ key, rev: from, set: asSent(set) }, error, signal);
      if (error.missing) throw await gone.why(draft, error, signal, again);
      if (error.unconfirmed) throw unheard(error);
      throw again && error instanceof DraftConflict ? lostSaves.whose(error, from) : error;
    });
    const toFix = savedToFix(receipt, set);
    const rev = storedRev(receipt);
    if (rev) return { ...draft, sections: set.sections, rev, toFix };
    // Some mutation receipts carry only an id. Never adopt a later writer's revision for our local content.
    const fresh = await readBack(set, signal).catch(error => {
      throw unheard(Object.assign(error, { unconfirmed: true }));
    });
    if (!fresh)
      throw new DraftConflict('The server draft differs from your edit. Your edits are still here.');
    return { ...fresh, toFix };
  }
  const { review, publish, settle, unsettled, standing, lost, refuse } = publishes;
  return { load, save, reconcile, review, publish, settle, unsettled, standing, lost, refuse,
    /** Whether a save has shown that this type has no drafts, so that nothing can be published from here. */
    get noDrafts() { return publishes.noDrafts; } };
}
