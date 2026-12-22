// The first save of a page that is published and has no draft. It makes the draft and leaves the published page alone.
//
// 1. Nothing is sent before there is a real change.
// 2. The save is rehearsed (`dryRun`): Barkpark runs all of it, says which document it would store and keeps nothing.
//    That is how a type without drafts (`liveEdit`) is known, where the same save would be published at once.
// 3. The save itself names the published version it starts from. Barkpark refuses it when somebody has made a draft or
//    published since, so theirs stands.
// 4. The answer must name the draft. If it doesn't, nothing more is sent from here.
//
// After a save nobody confirmed, the page is read before anything is sent again. Every save names the version it is
// for, and Barkpark takes it only while the page is at that version. So a save without an answer can still arrive as
// long as the page is there. Once the page has moved, that save is either what moved it, or it can't arrive, with one
// exception: when somebody deletes the draft, the published page is back at its old version.
import { LIVE, problem, savedToFix } from './barkpark-answer.js';
import { asSent, changesIn, sameStored } from './barkpark-write.js';
import { DraftConflict } from './standalone-save-state.js';

/** @typedef {import('./barkpark-draft.js').Draft} Draft */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */

const HERE = ' Your edits are still here.';
const PUBLISHED = 'Barkpark changed the published page instead of making a draft. Nothing more is saved from here. '
  + `Check the published page in Barkpark.${HERE}`;
const NOT_A_DRAFT = 'Barkpark’s answer doesn’t say that a draft was saved. Nothing more is saved from here. '
  + `Check the page in Barkpark, then reload.${HERE}`;
const NOT_REHEARSED = 'The server this editor runs on changed the save on its way to Barkpark. Nothing more is saved '
  + `from here. Check the page in Barkpark, then reload.${HERE}`;
const NO_ANSWER = `Barkpark’s answer couldn’t be read, so nothing was saved. Try again in a moment.${HERE}`;
const CHANGED = `This page changed elsewhere, so your last edit wasn’t saved.${HERE}`;

/** The one document an answer says was stored, or undefined. @param {any} answer */
function storedIn(answer) {
  const { results } = answer;
  return Array.isArray(results) && results.length === 1 ? results[0] : undefined;
}

/** @param {{ routes: import('./barkpark-write.js').Routes, contentOf: (draft: Draft) => SentPage,
 *   read: (signal?: AbortSignal) => Promise<Draft>, save: (draft: Draft, signal?: AbortSignal) => Promise<Draft>,
 *   send: (url: string, signal: AbortSignal | undefined, sent: SentPage, rev: string,
 *     set: Record<string, unknown>) => Promise<any> }} store */
export function firstSaves({ routes, contentOf, read, save, send }) {
  /** Where the page stands, as far as this handle knows: its version, whether it is a draft, and what it holds.
   * `starts` are the versions a caller may still save from, as it may not have heard of the newest. `unanswered` is
   * what was sent for this very version without an answer; null for one the author has given up by opening the page
   * again. `past` is somebody else's version, once one was seen: theirs stands until the page is opened again.
   * @type {{ rev: string, draft: boolean, content: SentPage, starts: string[],
   *   unanswered: (SentPage | null)[], past?: string } | undefined} */
  let at;
  /** Versions something was sent for without an answer. A deleted draft can bring one of them back. */
  const late = /** @type {Set<string>} */ (new Set());
  /** Why nothing more is sent, once something is wrong. */ let stopped = '';

  /** The page is at a new version of the author's, so nothing sent for an older one can arrive any more.
   * @param {string} rev @param {boolean} draft @param {SentPage} content */
  function move(rev, draft, content) {
    at = { rev, draft, content, starts: draft ? at.starts : [...at.starts, rev], unanswered: [] };
  }
  /** @param {string} why @returns {never} */
  function stop(why) {
    stopped = why;
    throw problem(why, { unconfirmed: true });
  }
  const conflict = (/** @type {string} */ rev) => Object.assign(new DraftConflict(CHANGED), { rev });
  /** What Barkpark holds, after a save nobody confirmed. @param {AbortSignal} [signal] */
  const held = (signal) => read(signal).catch(error => { throw Object.assign(error, { unconfirmed: true }); });

  /** Finds out where the page stands now. Another version is the author's own only when it holds what an unanswered
   * save sent, or when their draft was published as it was. Back at a version the page has left, the author's draft was
   * deleted by somebody. @param {AbortSignal} [signal] */
  async function look(signal) {
    const found = await (at.unanswered.length ? held : read)(signal);
    if (found.rev === at.rev) return;
    const content = asSent(contentOf(found));
    const arrived = at.unanswered.some(one => one && sameStored(one, content));
    const published = at.draft && !found.draft && sameStored(at.content, content);
    if (at.starts.includes(found.rev) || !(arrived || published)) throw conflict(found.rev);
    move(found.rev, Boolean(found.draft), content);
  }

  /** @param {Draft} draft @param {AbortSignal} [signal] @param {boolean} [again] @returns {Promise<Draft>} */
  async function first(draft, signal, again = false) {
    const content = contentOf(draft), now = asSent(content);
    const done = (/** @type {Draft['toFix']} */ toFix = undefined) => ({ ...draft, toFix, draft: at.draft, rev: at.rev,
      sections: /** @type {any} */ (content.sections) });
    // Without a change nothing is sent, but nothing is said either before the page is known to be as it was.
    if (at.unanswered.length || at.rev !== draft.rev || sameStored(now, at.content)) await look(signal);
    const waiting = at.unanswered.length > 0;
    let set = changesIn(at.content, now);
    if (sameStored(now, at.content)) {
      if (!waiting) return done();
      // The page holds this already, but an unanswered save may still change it. Only a newer version keeps that out.
      set = { 'sections[0]': now.sections[0] };
    }
    try {
      let made;
      if (at.draft) made = await save({ ...draft, draft: true, rev: at.rev }, signal);
      else {
        await rehearse(now, at.rev, set, signal);
        made = await make(content, now, at.rev, set, signal);
      }
      move(made.rev, true, now);
      return done(made.toFix);
    } catch (error) {
      if (error.unconfirmed) {
        at.unanswered.push(now);
        late.add(at.rev);
      }
      // The unanswered save may have arrived after the page was read. Then the newer version is the author's own.
      else if (!again && waiting && !at.past && error instanceof DraftConflict) return first(draft, signal, true);
      throw error;
    }
  }
  /** @param {SentPage} now @param {string} rev @param {Record<string, unknown>} set @param {AbortSignal} [signal] */
  async function rehearse(now, rev, set, signal) {
    const answer = await send(routes.tryUrl, signal, now, rev, set);
    if (answer.dryRun !== true) stop(NOT_REHEARSED);
    const id = storedIn(answer)?.id;
    if (id === routes.id) throw problem(LIVE);
    const { warnings } = answer;
    const missed = Array.isArray(warnings) && warnings.some(warning => warning?.code === 'patch.path_unmatched');
    if (id !== routes.draftId || missed) throw problem(NO_ANSWER);
  }
  /** @param {SentPage} content @param {SentPage} now @param {string} from @param {Record<string, unknown>} set
   * @param {AbortSignal} [signal] */
  async function make(content, now, from, set, signal) {
    const answer = await send(routes.firstUrl, signal, content, from, set);
    const stored = storedIn(answer);
    if (stored?.id !== routes.draftId) stop(stored?.id === routes.id ? PUBLISHED : NOT_A_DRAFT);
    const toFix = savedToFix(answer, content);
    const rev = stored.rev ?? stored.document?._rev;
    if (typeof rev === 'string' && rev) return { rev, toFix };
    const found = await held(signal);
    // It was stored, so whatever stands there instead was put there after it.
    if (!found.draft || !sameStored(now, asSent(contentOf(found)))) throw conflict(at.past = found.rev);
    return { rev: found.rev, toFix };
  }

  return {
    /** Every save asks this first, so that a page that went wrong is left alone. */
    check() { if (stopped) throw problem(stopped, { unconfirmed: true }); },
    /** @param {Draft} page a published page, as it was read */
    open(page) {
      const unanswered = late.has(page.rev) ? [null] : [];
      at = { rev: page.rev, draft: false, content: asSent(contentOf(page)), starts: [page.rev], unanswered };
    },
    /** After somebody else's version was seen, in whatever way, nothing is sent before the page is opened again.
     * @param {Draft} draft @param {AbortSignal} [signal] */
    async save(draft, signal) {
      if (!at) throw new Error('Open the page before saving.');
      contentOf(draft); // Refuses a page without a version, or with a form that can't be stored.
      if (at.past || !at.starts.includes(draft.rev)) throw conflict(at.past ?? at.rev);
      return first(draft, signal).catch(error => {
        if (error instanceof DraftConflict) at.past = /** @type {any} */ (error).rev || at.rev;
        throw error;
      });
    },
    /** @param {Draft} draft @param {AbortSignal} [signal] */
    async reconcile(draft, signal) {
      const found = await read(signal);
      const landed = found.rev !== draft.rev && sameStored(asSent(contentOf(draft)), asSent(contentOf(found)));
      return { landed, draft: landed ? found : draft };
    },
  };
}
