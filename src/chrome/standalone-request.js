// What Agility's own page asks its server, and what an answer means. A Reset or an Undo reset that got no answer may be
// stored all the same: nobody knows until the page is read again, and that is done before anything more is sent.
import { DRAFT_SIZE_HELP } from '../model/draft-size.js';
import { sameData } from '../ops/collection-fields.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').SaveKind} SaveKind */
/** `noAnswer`: it isn't known whether what was sent is stored.
 * @typedef {Error & { noAnswer?: boolean }} RequestError */

export class DraftConflict extends Error { name = 'DraftConflict'; }

/** As Check page says it: the editor's server, not a "save service" the author never chose. */
export const UNREACHABLE = 'Couldn’t reach the editor’s server. Try again in a moment.';
const CHANGED = 'This page changed somewhere else, so your last edit wasn’t saved.';
/** @param {string} words @param {unknown} [cause] @returns {RequestError} */
const noAnswer = (words, cause) => Object.assign(new Error(words, { cause }), { noAnswer: true });

/** @param {string} path @param {RequestInit} [options] */
export async function requestStandalone(path, options) {
  // A write says JSON: the dev server refuses a browser write that does not (scripts/lib/draft.mjs writeRefusal).
  const init = options?.method ? { ...options, headers: { 'content-type': 'application/json', ...options.headers } }
    : options;
  let response;
  try { response = await fetch(path, init); }
  catch (error) {
    if (error instanceof TypeError) throw noAnswer(UNREACHABLE, error);
    throw error;
  }
  if (response.status === 413) throw new Error(DRAFT_SIZE_HELP);
  if (response.status === 409) throw new DraftConflict(CHANGED);
  if (response.ok) return response.json().catch((error) => { throw noAnswer(UNREACHABLE, error); });
  const data = await response.json().catch(() => ({}));
  // The server says why it refused. Something between it and the page doesn't, and knows nothing of what was stored.
  if (!data.error && response.status >= 500) throw noAnswer('The editor’s server refused the request.');
  throw new Error(data.error || 'The editor’s server refused the request.');
}

/** Why Check page has no result. @param {Error} error */
export const notChecked = (error) => error.cause instanceof TypeError
  ? 'Check page couldn’t reach the editor’s server, so this version wasn’t checked. Try again.'
  : `This version wasn’t checked. ${error.message}`;

/** Stores the page, or resets it when there is none. @param {object | null} section @param {string} body */
const sendDraft = (section, body) =>
  requestStandalone(section ? '/api/draft' : '/api/reset', { method: section ? 'PUT' : 'POST', body });

/** What an Undo reset, or a page to compare it with, holds.
 * @param {Pick<Draft, 'section' | 'fields' | 'values'>} page */
const held = ({ section, fields, values }) =>
  JSON.parse(JSON.stringify({ section, fields: fields ?? [], values: values ?? {} }));

/** Sends the author's changes, one at a time. */
export function draftSender() {
  /** The last Reset or Undo reset without an answer, and the version it was for. It stands until a change has been
   * answered, as it can still arrive. @type {{ kind: SaveKind, base: string, page: object } | null} */
  let unanswered = null;
  /** The page as the server has it, if that change was stored. Anybody else's is a conflict.
   * @returns {Promise<Draft | null>} */
  async function look() {
    const { kind, base, page } = unanswered, now = await requestStandalone('/api/draft');
    if (now.rev === base) return null;
    // The server counts its versions, so the very next one with just this in it is what was sent.
    const ours = kind === 'reset' ? now.start : sameData(held(now), page);
    if (ours && now.rev === String(Number(base) + 1)) return now;
    throw new DraftConflict(CHANGED);
  }
  return {
    /** Whether nobody knows what the server has. */
    get unclear() { return unanswered !== null; },
    answered() { unanswered = null; },
    /** @param {SaveKind} kind @param {Pick<Draft, 'fields' | 'values'> & { section: Draft['section'] | null }} page
     * @param {Draft} saved what it is built on @param {(rev: string) => string} body
     * @param {(base: Draft) => void} onto told when it is built on what the server turned out to have
     * @returns {Promise<Draft>} */
    async send(kind, page, saved, body, onto) {
      // Nothing else waits: a save is sent in the same step as it is asked for.
      const found = unanswered && await look().catch((error) => {
        // The page couldn't be read, whatever the reason: what was sent before is as unclear as it was.
        throw error instanceof DraftConflict ? error : Object.assign(error, { noAnswer: true });
      });
      if (found && unanswered?.kind === kind) return found;
      if (found) onto(found);
      const { rev } = found ?? saved;
      try { return await sendDraft(page.section, body(rev)); } catch (error) {
        if (error.noAnswer && kind !== 'save') {
          unanswered = { kind, base: rev, page: held(/** @type {Draft} */ (page)) };
        }
        throw error;
      }
    },
  };
}
