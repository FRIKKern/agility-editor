// What Agility's own page asks its server, and what an answer means. A Reset or an Undo reset that got no answer may be
// stored all the same: nobody knows until the page is read again, and that is done before anything more is sent.
import { DRAFT_SIZE_HELP, MAX_DRAFT_BYTES } from '../model/draft-size.js';
import { savedFields } from '../model/saved-fields.js';
import { sameData } from '../ops/collection-fields.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').SaveKind} SaveKind */
/** `noAnswer`: it isn't known whether what was sent is stored. `notSent`: it was not sent, as nobody could say what
 * became of what was sent before it. `status`: the answer's, or 0 when none came or none that could be read.
 * `unstored`: what was sent is surely not stored.
 * @typedef {Error & { noAnswer?: boolean, notSent?: boolean, status?: number, unstored?: boolean }} RequestError */

export class DraftConflict extends Error { name = 'DraftConflict'; }

/** As Check page says it: the editor's server, not a "save service" the author never chose. */
export const UNREACHABLE = 'Couldn’t reach the editor’s server. Try again in a moment.';
export const CHANGED = 'This page changed somewhere else, so your last edit wasn’t saved.';
/** @param {string} words @param {unknown} [cause] @returns {RequestError} */
const noAnswer = (words, cause, status = 0) => Object.assign(new Error(words, { cause }), { noAnswer: true, status });

/** How long the server may take, in ms. Then the page says that there was no answer, and how to go on. */
export const LIMIT = 30000;
/** What the biggest page the server takes gets, at a second for each 10,000 letters. Of the requests that have a time
 * limit, only a save gets more than that: the author can write on through it. */
const MOST = MAX_DRAFT_BYTES / 10;
/** The same for a request that carries a page, there or back, also on a poor line: a second for each 10,000 letters.
 * @param {unknown[]} pages the biggest counts: any of them may be the one that comes, or is sent as this text */
export const limitOf = (...pages) => Math.min(MOST, Math.max(LIMIT, ...pages.map((page) =>
  (typeof page === 'string' ? page : JSON.stringify(page) ?? '').length / 10)));
/** The answer, or none when it takes too long. One that comes later is not heard. @template T
 * @param {Promise<T> | ((signal: AbortSignal) => Promise<T>)} answer or what asks for it, with the signal of `stop`
 * @param {number} [ms] @param {AbortController} [stop] ends the request too: a browser has few connections to one
 * server, and one that is never answered keeps the next save out @returns {Promise<T>} */
export function inTime(answer, ms = LIMIT, stop = new AbortController()) {
  /** @type {ReturnType<typeof setTimeout>} */ let timer;
  const late = new Promise((_, fail) => { timer = setTimeout(() => {
    fail(noAnswer(UNREACHABLE));
    stop.abort();
  }, ms); });
  const asked = typeof answer === 'function' ? answer(stop.signal) : answer;
  return Promise.race([asked, late]).finally(() => clearTimeout(timer));
}

/** The answers that say no before anything is stored. Any other leaves it in doubt, also a 408, a time-out. */
const SURE = [400, 401, 403, 413, 422, 429];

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
  if (response.status === 413) throw Object.assign(new Error(DRAFT_SIZE_HELP), { unstored: true });
  if (response.status === 409) throw new DraftConflict(CHANGED);
  if (response.ok) return response.json().catch((error) => { throw noAnswer(UNREACHABLE, error); });
  const data = await response.json().catch(() => ({}));
  // The server says why it refused. Something between it and the page doesn't, and knows nothing of what was stored.
  const { status } = response;
  if (!data.error && status >= 500) throw noAnswer('The editor’s server refused the request.', undefined, status);
  throw Object.assign(new Error(data.error || 'The editor’s server refused the request.'),
    { status, unstored: SURE.includes(status) });
}

/** Why Check page has no result. @param {Error} error */
export const notChecked = (error) => error.cause instanceof TypeError
  ? 'Check page couldn’t reach the editor’s server, so this version wasn’t checked. Try again.'
  : `This version wasn’t checked. ${error.message}`;

/** Asks, and waits no longer than `ms`. @param {string} path @param {RequestInit} [write] */
function ask(path, write, ms = LIMIT) {
  const stop = new AbortController();
  const signal = write?.signal ? AbortSignal.any([stop.signal, write.signal]) : stop.signal;
  return inTime(requestStandalone(path, { ...write, signal }), ms, stop);
}
/** The page as the server has it. @param {AbortSignal} signal @param {unknown[]} pages about as big as these
 * @returns {Promise<Draft>} */
export const readPage = (signal, ...pages) => ask('/api/draft', { signal }, limitOf(...pages));
/** Stores the page, or resets it when there is none. @param {object | null} section @param {string} body
 * @param {number} [ms] */
const sendDraft = (section, body, ms) =>
  ask(section ? '/api/draft' : '/api/reset', { method: section ? 'PUT' : 'POST', body }, ms);

/** A page to compare. @param {Pick<Draft, 'section' | 'fields' | 'values'>} page */
const held = ({ section, fields, values }) =>
  JSON.parse(JSON.stringify({ section, fields: fields ?? [], values: values ?? {} }));
/** Whether the page on the screen is just `saved`, marks and links too. @param {any} page the editor
 * @param {Draft | undefined} saved */
export const samePage = (page, saved) => Boolean(page.section && saved) && sameData(held(page), held(saved));
/** Whether what was read isn't what the page was built on. Whose another version is, the save itself finds out.
 * @param {Draft} now @param {Draft} saved */
export const unlike = (now, saved) => now.rev === saved.rev && !sameData(held(now), held(saved));
/** What it holds once `body` is stored on top of `base`: with the fields the server tidies, and the values it keeps
 * when none are sent. @param {string} body @param {Draft} base */
function heldOnce(body, base) {
  const { section, fields, values, missing } = JSON.parse(body);
  return held({ section, fields: savedFields({ section, fields, missing }, base).fields,
    values: values ?? base.values });
}

/** Whether `now` is a page the server has only started with, and the very page of `on`. One that is put back, by a
 * Reset too, is somebody's: they may still want to undo that. @param {Draft} now @param {Draft} on */
export const untouched = (now, on) => Boolean(now.fresh && on.start) && sameData(held(now), held(on));

/** Sends the author's changes, one at a time. */
export function draftSender() {
  /** What was sent for the version `base` and got no answer, or one from a server in trouble. Any of it may be
   * stored, or still arrive, until a change has been answered. The server takes one change to each version, so never
   * two of them.
   * @type {{ kind: SaveKind, page: object }[]} */
  let tries = [];
  let base = '';
  /** Whether something that was sent may be stored, or still arrive, and nothing has been confirmed since. */
  let doubt = false;
  const unclear = () => tries.some(({ kind }) => kind !== 'save');
  /** The page as the server has it, if one of them was stored, or if nobody has changed it and it is the one to
   * build on (`base`). Anybody else's is a conflict.
   * @param {Draft} on what the change is built on @param {number} ms how long that may take
   * @returns {Promise<{ now: Draft, kind: SaveKind | 'base' } | null>} */
  async function look(on, ms) {
    const now = await ask('/api/draft', undefined, ms);
    if (now.rev === base) return null;
    // The server counts its versions, so the very next one with just this in it is what was sent.
    const ours = now.rev === String(Number(base) + 1)
      && tries.find(({ kind, page }) => kind === 'reset' ? now.start : sameData(held(now), page));
    if (ours) return { now, kind: ours.kind };
    if (untouched(now, on)) return { now, kind: 'base' };
    throw new DraftConflict(CHANGED);
  }
  return {
    /** Whether nobody knows if the server has the author's page, or the one a Reset or an Undo reset gives. */
    get unclear() { return unclear(); },
    answered() { tries = []; doubt = false; },
    /** Whether nothing would go if the page were left: it is as it was last confirmed, and nothing sent is in doubt.
     * @param {any} page the editor @param {Draft | undefined} saved */
    has: (page, saved) => !doubt && samePage(page, saved),
    /** @param {SaveKind} kind @param {Pick<Draft, 'fields' | 'values'> & { section: Draft['section'] | null }} page
     * @param {Draft} saved what it is built on @param {(rev: string) => string} body
     * @param {(base: Draft, kind: SaveKind | 'base') => void} onto told when it is built on what the server turned out to have
     * @returns {Promise<Draft>} */
    async send(kind, page, saved, body, onto) {
      let on = saved, doubted = doubt;
      /** Whether what the server turned out to have is this very change. If not, it goes on top of that. */
      const done = (/** @type {NonNullable<Awaited<ReturnType<typeof look>>>} */ { now, kind: was }) => {
        if (kind === 'reset' ? was === kind : sameData(held(now), heldOnce(body(on.rev), on))) return true;
        onto(now, was); // Throws for a page the editor can't read: nothing is sent on top of that.
        doubt = doubted = false; // Now it is known.
        on = now;
        return false;
      };
      // An ordinary save waits for nothing: it is sent in the same step as it is asked for. If one before it was
      // stored without an answer, the server refuses it, and then the page is read. Else it is read first,
      // and is likely as big as what this one is built on, or as what was sent.
      const size = () => limitOf(on, ...tries.map((each) => each.page));
      const found = (kind === 'save' ? unclear() : tries.length > 0) ? await look(on, size()).catch((error) => {
        // The page couldn't be read, whatever the reason: what was sent before is as unclear as it was.
        const again = tries.some((each) => each.kind === kind);
        throw error instanceof DraftConflict ? error : Object.assign(error, { noAnswer: again, notSent: !again });
      }) : null;
      if (found && done(found)) return found.now;
      for (;;) {
        const { rev } = on, sent = body(rev);
        // The author writes on during a save, so it gets both.
        const ms = kind === 'save' ? LIMIT + sent.length / 10 : limitOf(sent);
        doubt = true;
        try { return await sendDraft(page.section, sent, ms); } catch (error) {
          const refused = error instanceof DraftConflict;
          if (error.unstored) doubt = doubted;
          if (!refused && !error.noAnswer && !(error.status >= 500)) throw error;
          const before = rev === base ? tries : [], mine = heldOnce(sent, on);
          base = rev;
          tries = before.some((each) => each.kind === kind && sameData(each.page, mine)) ? before
            : [...before, { kind, page: mine }];
          if (!refused) throw error;
          // Another version is there. It may be the author's own: one sent before this, which may have arrived just
          // now, or this one, which a browser sends twice when a connection breaks. Somebody else's can be of any size.
          const mended = await look(on, MOST).catch((why) => {
            // It couldn't be read, so nobody knows whose it is: the next save asks again.
            if (!(why instanceof DraftConflict)) throw Object.assign(why, { noAnswer: true });
            return null;
          });
          if (!mended) {
            tries = before;
            doubt = doubted;
            throw error;
          }
          if (done(mended)) return mended.now;
        }
      }
    },
  };
}
