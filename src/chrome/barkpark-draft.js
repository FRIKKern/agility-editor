import { readPageShape } from '../core/page-shape.js';
import { sameData } from '../ops/collection-fields.js';
import { answerError, checkShape, problem, savedToFix, unreachable } from './barkpark-answer.js';
import { firstSaves } from './barkpark-first-save.js';
import { draftRoutes, draftWrite } from './barkpark-write.js';
import { DraftConflict } from './standalone-save-state.js';

export { draftRoutes, draftWrite };

/** `draft` is false for a page that is only published. Its first save makes the draft.
 * @typedef {import('./standalone-shell.js').Draft & { draft?: boolean }} Draft */

/** The host supplies authorization per request. No token is stored in a draft, history or an element attribute.
 * @param {{ origin: string, workspace: string, project: string, dataset: string, id: string,
 *   token: () => string | Promise<string>, request?: typeof fetch }} options */
export function barkparkDraft({ origin, workspace, project, dataset, id, token, request = fetch }) {
  const routes = draftRoutes({ origin, workspace, project, dataset, id });
  const { draftId, readUrl, writeUrl } = routes;
  /** @param {string} url @param {AbortSignal} [signal] @param {import('./barkpark-answer.js').SentPage} [sent]
   * @param {string} [rev] @param {Record<string, unknown>} [set] */
  async function send(url, signal, sent, rev, set) {
    const body = sent && draftWrite(routes, url, rev, set);
    const step = !sent || url === writeUrl ? undefined : url === routes.tryUrl ? 'try' : 'first';
    const bearer = await token();
    if (!bearer) throw new Error('Sign in to access this draft.');
    const headers = { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' };
    let response;
    try {
      response = await request(url, { method: body ? 'POST' : 'GET', headers, body, signal, redirect: 'error' });
    } catch (error) {
      throw unreachable(error, signal?.aborted || error?.name === 'AbortError', !!sent && step !== 'try');
    }
    const data = await response.json().catch(() => null);
    const refused = answerError(response, data, sent, step);
    if (refused) throw refused;
    return data;
  }
  const first = firstSaves({ routes, contentOf: content, read, save, send });
  /** The mounted canvas edits the first section. Carry the rest through each atomic patch.
   * @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function read(signal) {
    const data = await send(readUrl, signal);
    if (data.result === null)
      throw problem('Barkpark has no page here that you can open. Check the address, or ask for access.');
    const { page } = readPageShape(data.result ?? data);
    const known = page && (page.id === id || (page.draft && page.id === draftId));
    if (!known || !page.sections.length) throw new Error('Could not open the requested page.');
    return { ...page, id: `${writeUrl}/${draftId}`, section: page.sections[0], values: page.values ?? {} };
  }
  /** Opens the page. What was sent before and never answered is no longer the author's.
   * @param {AbortSignal} [signal] */
  async function load(signal) {
    const draft = await read(signal);
    if (!draft.draft) first.open(draft);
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
    return fresh.draft && sameData(structuredClone(content(fresh)), structuredClone(set)) ? fresh : null;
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
   * @param {Draft} draft @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function save(draft, signal) {
    first.check();
    if (draft.draft === false) return first.save(draft, signal);
    const set = content(draft);
    const receipt = await send(writeUrl, signal, set, draft.rev, set);
    const toFix = savedToFix(receipt, set);
    const result = receipt.results?.[0];
    const rev = receipt.rev ?? result?.rev ?? result?.document?._rev;
    if (typeof rev === 'string' && rev) return { ...draft, sections: set.sections, rev, toFix };
    // Some mutation receipts carry only an id. Never adopt a later writer's revision for our local content.
    const fresh = await readBack(set, signal).catch(error => {
      throw Object.assign(error, { unconfirmed: true });
    });
    if (!fresh)
      throw new DraftConflict('The server draft differs from your edit. Your edits are still here.');
    return { ...fresh, toFix };
  }
  return { load, save, reconcile };
}
