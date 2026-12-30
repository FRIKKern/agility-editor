// The first save of a page that is published and has no draft. It makes the draft and leaves the published page alone.
//
// 1. Nothing is sent before there is a real change.
// 2. The save is rehearsed (`dryRun`): Barkpark runs all of it, says which document it would store and keeps nothing.
//    That is how a type without drafts (`liveEdit`) is known, where the same save would be published at once.
// 3. The save itself names the published version it starts from. Barkpark refuses it when somebody has made a draft or
//    published since, so theirs stands.
// 4. The answer must name the draft. If it doesn't, nothing more is sent from here. Without an answer, only a draft
//    with those words is the save that arrived. If they are public and there is no draft, nothing is sent before the
//    page is opened again: somebody published the draft, or the save changed the published page itself.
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
const PUBLIC = 'An edit you saved here is public: the published page holds it, and there is no draft. Nothing newer is '
  + `saved until the page is opened again. Check the published page in Barkpark.${HERE}`;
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
   *   unanswered: (SentPage | null)[], past?: { rev: string, why?: string } } | undefined} */
  let at;
  /** What was sent without an answer, by the version it was for. A deleted draft can bring one of them back. */
  const late = /** @type {Map<string, SentPage[]>} */ (new Map());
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
  const conflict = (/** @type {string} */ rev, why = CHANGED) => Object.assign(new DraftConflict(why), { rev });
  /** What Barkpark holds, after a save nobody confirmed. @param {AbortSignal} [signal] */
  const held = (signal) => read(signal).catch(error => { throw Object.assign(error, { unconfirmed: true }); });

  /** What to say when the page is at another version. A first save may have gone public, also one that the author gave
   * up by opening the page again. @param {Draft} found @param {SentPage} content */
  const why = (found, content) => !at.draft && !found.draft && !at.starts.includes(found.rev)
    && late.get(at.rev)?.some(one => sameStored(one, content)) ? PUBLIC : CHANGED;

  /** Finds out where the page stands now. Another version is the author's own only when it holds what an unanswered
   * save sent, or when their draft was published as it was. Back at a version the page has left, the author's draft was
   * deleted by somebody. @param {AbortSignal} [signal] */
  async function look(signal) {
    const found = await (at.unanswered.length ? held : read)(signal);
    if (found.rev === at.rev) return;
    const content = asSent(contentOf(found));
    const arrived = at.unanswered.some(one => one && sameStored(one, content));
    const published = at.draft && !found.draft && sameStored(at.content, content);
    const told = why(found, content);
    if (at.starts.includes(found.rev) || !(arrived || published) || told === PUBLIC) throw conflict(found.rev, told);
    move(found.rev, Boolean(found.draft), content);
  }

  /** Why a first save was refused as a conflict: a save without an answer may have gone public after the page was read.
   * Reads at most once and sends nothing. @param {DraftConflict} refused @param {AbortSignal} [signal] */
  async function reason(refused, signal) {
    if (at.draft || !late.has(at.rev)) return refused;
    try {
      const found = await read(signal);
      return why(found, asSent(contentOf(found))) === PUBLIC ? conflict(found.rev, PUBLIC) : refused;
    } catch { return refused; }
  }

  /** One press on Save, one try. If an unanswered save arrives right after the page was read, this one is refused, and
   * the author is told that the page changed, though it was their own. Trying again here could take somebody else's
   * version for theirs. @param {Draft} draft @param {AbortSignal} [signal] @returns {Promise<Draft>} */
  async function first(draft, signal) {
    const content = contentOf(draft), now = asSent(content);
    const done = (/** @type {Draft['toFix']} */ toFix = undefined) => ({ ...draft, toFix, draft: at.draft, rev: at.rev,
      sections: /** @type {any} */ (content.sections) });
    // Without a change nothing is sent, but nothing is said either before the page is known to be as it was.
    if (at.unanswered.length || at.rev !== draft.rev || sameStored(now, at.content)) await look(signal);
    let set = changesIn(at.content, now);
    if (sameStored(now, at.content)) {
      if (!at.unanswered.length) return done();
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
        late.set(at.rev, [...late.get(at.rev) ?? [], now]);
      }
      throw error instanceof DraftConflict ? await reason(error, signal) : error;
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
    const same = sameStored(now, asSent(contentOf(found)));
    // The answer said that the save was stored. The same words in a newer published version are that save.
    if (same && !found.draft && !at.starts.includes(found.rev)) throw conflict(found.rev, PUBLIC);
    if (!found.draft || !same) throw conflict(found.rev);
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
      if (at.past || !at.starts.includes(draft.rev)) {
        throw await reason(conflict(at.past?.rev ?? at.rev, at.past?.why), signal);
      }
      return first(draft, signal).catch((/** @type {any} */ error) => {
        const { rev, message: why } = error;
        // An unnamed refusal can be tried again on the same published version. After a lost answer,
        // another look could mistake somebody else's draft with the same words for ours.
        if (error instanceof DraftConflict && (rev || at.unanswered.length || at.rev !== draft.rev)) {
          at.past = { rev: rev || at.rev, why };
          if (!rev) Object.assign(error, { reopen: true });
        }
        throw error;
      });
    },
    /** @param {Draft} draft @param {AbortSignal} [signal] */
    async reconcile(draft, signal) {
      const found = await read(signal);
      const landed = Boolean(found.draft) && found.rev !== draft.rev
        && sameStored(asSent(contentOf(draft)), asSent(contentOf(found)));
      return { landed, draft: landed ? found : draft };
    },
  };
}
