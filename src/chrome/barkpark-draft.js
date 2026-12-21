import { API_VERSION, configFindings, pageQueryUrl } from '../core/page-fetch.js';
import { readPageShape } from '../core/page-shape.js';
import { sameData } from '../ops/collection-fields.js';
import { answerError, checkShape, savedToFix, unreachable } from './barkpark-answer.js';
import { DraftConflict } from './standalone-save-state.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
// A test host can restrict its credential to exactly these two requests.
export function draftRoutes({ origin, workspace, project, dataset, id }) {
  const path = part => {
    if (!part || part === '.' || part === '..') throw new Error('Choose a workspace and project.');
    return encodeURIComponent(part);
  };
  const apiUrl = `${new URL(origin).origin}/w/${path(workspace)}/p/${path(project)}`;
  const config = { apiUrl, dataset, apiVersion: API_VERSION, perspective: 'drafts' };
  const draftId = `drafts.${id}`;
  if (configFindings(config, id).length || id.startsWith('drafts.')) throw new Error('Invalid draft settings.');
  const readUrl = pageQueryUrl(config, id);
  const writeUrl = `${apiUrl}/v${API_VERSION}/data/mutate/${dataset}`;
  return { draftId, readUrl, writeUrl };
}

/** The host supplies authorization per request. No token is stored in a draft, history or an element attribute.
 * @param {{ origin: string, workspace: string, project: string, dataset: string, id: string,
 *   token: () => string | Promise<string>, request?: typeof fetch }} options */
export function barkparkDraft({ origin, workspace, project, dataset, id, token, request = fetch }) {
  const { draftId, readUrl, writeUrl } = draftRoutes({ origin, workspace, project, dataset, id });
  /** @param {string} url @param {AbortSignal} [signal] @param {import('./barkpark-answer.js').SentPage} [sent]
   * @param {string} [body] */
  async function send(url, signal, sent, body) {
    const bearer = await token();
    if (!bearer) throw new Error('Sign in to access this draft.');
    const headers = { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' };
    let response;
    try {
      response = await request(url, { method: body ? 'POST' : 'GET', headers, body, signal, redirect: 'error' });
    } catch (error) {
      throw unreachable(error, signal?.aborted || error?.name === 'AbortError', !!sent);
    }
    const data = await response.json().catch(() => null);
    const refused = answerError(response, data, sent);
    if (refused) throw refused;
    return data;
  }
  /** The mounted canvas edits the first section. Carry the rest through each atomic patch.
   * @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function load(signal) {
    const data = await send(readUrl, signal);
    const { page } = readPageShape(data.result ?? data);
    if (!page?.draft || ![id, draftId].includes(page.id) || !page.sections.length)
      throw new Error('Could not open the requested draft.');
    return { ...page, id: `${writeUrl}/${draftId}`, section: page.sections[0], values: page.values ?? {} };
  }
  /** @param {Draft} draft */
  function content(draft) {
    if (!draft.rev || draft.id !== `${writeUrl}/${draftId}`) throw new Error('Load the draft before saving.');
    const { section, fields = [], values = {} } = draft;
    checkShape({ section, sections: draft.sections, fields, values });
    const sections = [section, ...draft.sections.slice(1)];
    return { sections, fields, values };
  }
  async function readBack(set, signal) {
    const fresh = await load(signal);
    return sameData(structuredClone(content(fresh)), structuredClone(set)) ? fresh : null;
  }
  /** Compare the attempted snapshot without issuing another mutation.
   * @param {Draft} draft @param {AbortSignal} [signal] */
  async function reconcile(draft, signal) {
    const fresh = await readBack(content(draft), signal);
    const landed = !!fresh && fresh.rev !== draft.rev;
    return { landed, draft: landed ? fresh : draft };
  }
  /** Resolves only for a saved draft. `toFix` on it is what Barkpark will refuse to publish.
   * @param {Draft} draft @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function save(draft, signal) {
    const set = content(draft);
    const patch = { id: draftId, ifRevisionID: draft.rev, set };
    const receipt = await send(writeUrl, signal, set, JSON.stringify({ mutations: [{ patch }] }));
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
