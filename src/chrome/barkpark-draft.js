import { API_VERSION, configFindings, pageQueryUrl } from '../core/page-fetch.js';
import { readPageShape } from '../core/page-shape.js';
import { sameData } from '../ops/collection-fields.js';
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
  async function send(url, signal, body = undefined) {
    const bearer = await token();
    if (!bearer) throw new Error('Sign in to access this draft.');
    const headers = { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' };
    let response;
    try {
      response = await request(url, { method: body ? 'POST' : 'GET', headers, body, signal, redirect: 'error' });
    } catch (error) {
      const aborted = signal?.aborted || error?.name === 'AbortError';
      throw new Error(aborted ? 'Draft request canceled.' : 'Could not reach Barkpark.', { cause: error });
    }
    const data = await response.json().catch(() => null);
    const { status } = response;
    if (status === 409 || status === 412) {
      const rev = data?.error?.details?.actual ?? data?.rev;
      throw Object.assign(new DraftConflict('This page changed elsewhere. Your edits are still here.'), { rev });
    }
    if (status === 401 || status === 403) throw new Error('You are not authorized to access this draft.');
    if (status === 422) throw new Error('Barkpark rejected the draft. Check the fields and content.');
    if (!response.ok || !data || data.error) throw new Error('Barkpark did not confirm the draft.');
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
  /** @param {Draft} draft @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function save(draft, signal) {
    const set = content(draft);
    const patch = { id: draftId, ifRevisionID: draft.rev, set };
    const receipt = await send(writeUrl, signal, JSON.stringify({ mutations: [{ patch }] }));
    const result = receipt.results?.[0];
    const rev = receipt.rev ?? result?.rev ?? result?.document?._rev;
    if (typeof rev === 'string' && rev) return { ...draft, sections: set.sections, rev };
    // Some mutation receipts carry only an id. Never adopt a later writer's revision for our local content.
    const fresh = await readBack(set, signal);
    if (!fresh)
      throw new DraftConflict('The server draft differs from your edit. Your edits are still here.');
    return fresh;
  }
  return { load, save, reconcile };
}
