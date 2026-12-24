// What Agility's own page asks its server, and what an answer means. A Reset or an Undo reset that got no answer may be
// stored all the same: nobody knows until the page is read again, and that is done before anything more is sent.
import { DRAFT_SIZE_HELP } from '../model/draft-size.js';
import { sameData } from '../ops/collection-fields.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').SaveKind} SaveKind */
/** `noAnswer`: it isn't known whether what was sent is stored. `notSent`: it was not sent, as nobody could say what
 * became of what was sent before it. @typedef {Error & { noAnswer?: boolean, notSent?: boolean }} RequestError */

export class DraftConflict extends Error { name = 'DraftConflict'; }

/** As Check page says it: the editor's server, not a "save service" the author never chose. */
export const UNREACHABLE = 'Couldn’t reach the editor’s server. Try again in a moment.';
const CHANGED = 'This page changed somewhere else, so your last edit wasn’t saved.';
/** @param {string} words @param {unknown} [cause] @returns {RequestError} */
const noAnswer = (words, cause) => Object.assign(new Error(words, { cause }), { noAnswer: true });

/** How long a Reset, an Undo reset or a Load may take, in ms: nothing can be written meanwhile. A save has no limit. */
export const LIMIT = 30000;
/** The answer, or none when it takes too long. One that comes later is not heard. @template T
 * @param {Promise<T>} answer @returns {Promise<T>} */
export function inTime(answer) {
  /** @type {ReturnType<typeof setTimeout>} */ let timer;
  const late = new Promise((_, fail) => { timer = setTimeout(() => fail(noAnswer(UNREACHABLE)), LIMIT); });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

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

/** What is said when a save was refused: why, too, unless that is only that something went wrong.
 * @param {string} why */
export const notSaved = (why) => 'Draft not saved. Your edits are still here.'
  + (/^(something went wrong\.?)?$/i.test(why.trim()) ? '' : ` ${why}`);

/** Sends the author's changes, one at a time. */
export function draftSender() {
  /** What was sent for the version `base` and got no answer. Any of it may be stored, or still arrive, until a change
   * has been answered. @type {{ kind: SaveKind, page: object }[]} */
  let tries = [];
  let base = '';
  const unclear = () => tries.some(({ kind }) => kind !== 'save');
  /** The page as the server has it, if one of them was stored. Anybody else's is a conflict.
   * @returns {Promise<{ now: Draft, kind: SaveKind } | null>} */
  async function look() {
    const now = await inTime(requestStandalone('/api/draft'));
    if (now.rev === base) return null;
    // The server counts its versions, so the very next one with just this in it is what was sent.
    const ours = now.rev === String(Number(base) + 1)
      && tries.find(({ kind, page }) => kind === 'reset' ? now.start : sameData(held(now), page));
    if (ours) return { now, kind: ours.kind };
    throw new DraftConflict(CHANGED);
  }
  return {
    /** Whether nobody knows if the server has the author's page, or the one a Reset or an Undo reset gives. */
    get unclear() { return unclear(); },
    answered() { tries = []; },
    /** @param {SaveKind} kind @param {Pick<Draft, 'fields' | 'values'> & { section: Draft['section'] | null }} page
     * @param {Draft} saved what it is built on @param {(rev: string) => string} body
     * @param {(base: Draft) => void} onto told when it is built on what the server turned out to have
     * @returns {Promise<Draft>} */
    async send(kind, page, saved, body, onto) {
      // An ordinary save waits for nothing: it is sent in the same step as it is asked for. One that follows a save
      // without an answer doesn't look either (row 13 in docs/FAULTS.md).
      const found = (kind === 'save' ? unclear() : tries.length > 0) ? await look().catch((error) => {
        // The page couldn't be read, whatever the reason: what was sent before is as unclear as it was.
        const again = tries.some((each) => each.kind === kind);
        throw error instanceof DraftConflict ? error : Object.assign(error, { noAnswer: again, notSent: !again });
      }) : null;
      const mine = () => held(/** @type {Draft} */ (page));
      if (found && (kind === 'reset' ? found.kind === kind : sameData(held(found.now), mine()))) return found.now;
      if (found) onto(found.now);
      const { rev } = found?.now ?? saved, sent = sendDraft(page.section, body(rev));
      try { return await (kind === 'save' ? sent : inTime(sent)); } catch (error) {
        if (error.noAnswer) {
          if (rev !== base) tries = [];
          base = rev;
          const known = tries.some((each) => each.kind === kind && sameData(each.page, mine()));
          if (!known) tries.push({ kind, page: mine() });
        }
        throw error;
      }
    },
  };
}
