// The first save of a page that is published and has no draft. It makes the draft and leaves the published page alone.
//
// 1. Nothing is sent before there is a real change.
// 2. The save is rehearsed (`dryRun`): Barkpark runs all of it, says which document it would store and keeps nothing.
//    That is how a type without drafts (`liveEdit`) is known, where the same save would be published at once.
// 3. The save itself names the published version it starts from. Barkpark refuses it when somebody has made a draft or
//    published since, so theirs stands.
// 4. The answer must name the draft. If it doesn't, nothing more is sent from here.
//
// After a save nobody confirmed, the page is read before anything is sent again.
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
/** How many unconfirmed saves are remembered. */
const REMEMBERED = 5;

/** The one document an answer says was stored, or undefined. @param {any} answer */
function storedIn(answer) {
  const { results } = answer;
  return Array.isArray(results) && results.length === 1 ? results[0] : undefined;
}

/** @param {{ routes: import('./barkpark-write.js').Routes, contentOf: (draft: Draft) => SentPage,
 *   load: (signal?: AbortSignal) => Promise<Draft>, save: (draft: Draft, signal?: AbortSignal) => Promise<Draft>,
 *   send: (url: string, signal: AbortSignal | undefined, sent: SentPage, rev: string,
 *     set: Record<string, unknown>) => Promise<any> }} store */
export function firstSaves({ routes, contentOf, load, save, send }) {
  /** @type {Map<string, SentPage>} each published version that was opened, as it was */ const opened = new Map();
  /** @type {{ from: string, content: SentPage, rev?: string }[]} what may be stored, the version the caller started
   * from, and its own version once it was seen in Barkpark */
  let sent = [];
  /** Why nothing more is sent, once something is wrong. */ let stopped = '';

  const remember = (/** @type {string} */ from, /** @type {SentPage} */ content) => {
    sent = [...sent, { from, content }].slice(-REMEMBERED);
  };
  /** @param {string} why @returns {never} */
  function stop(why) {
    stopped = why;
    throw problem(why, { unconfirmed: true });
  }
  const conflict = (/** @type {string} */ rev) => Object.assign(new DraftConflict(CHANGED), { rev });
  /** What Barkpark holds, after a save nobody confirmed. @param {AbortSignal} [signal] */
  const held = (signal) => load(signal).catch(error => { throw Object.assign(error, { unconfirmed: true }); });

  /** @param {Draft} draft @param {AbortSignal} [signal] @param {boolean} [again] @returns {Promise<Draft>} */
  async function first(draft, signal, again = false) {
    const content = contentOf(draft), now = asSent(content);
    const done = (/** @type {Partial<Draft>} */ more) => ({ ...draft, sections: /** @type {any} */ (content.sections),
      toFix: undefined, ...more });
    const mine = sent.filter(({ from }) => from === draft.rev);
    if (mine.length) {
      const found = await held(signal);
      if (found.draft || found.rev !== draft.rev) {
        const theirs = asSent(contentOf(found));
        // A save seen before is ours only at the version it had then. The same words later are somebody else's.
        const stored = mine.find(one => (!one.rev || one.rev === found.rev) && sameStored(one.content, theirs));
        if (!stored) throw conflict(found.rev);
        // It was ours. It is remembered for as long as nothing newer is confirmed, however many saves fail meanwhile.
        sent = [...sent.filter(one => one !== stored), { ...stored, rev: found.rev }];
        // What was written since is saved on top of it.
        const from = { draft: found.draft, rev: found.rev };
        if (sameStored(now, theirs)) return done(from);
        try {
          return await save({ ...draft, ...from }, signal);
        } catch (error) {
          // The caller doesn't know of this draft yet, so its next save must know this one too.
          if (error.unconfirmed) remember(draft.rev, now);
          else if (!again && error instanceof DraftConflict) return first(draft, signal, true);
          throw error;
        }
      }
    }
    const before = opened.get(draft.rev);
    if (!before) throw new Error('Open the page before saving.');
    const set = changesIn(before, now);
    if (!Object.keys(set).length) return done({});
    try {
      await rehearse(now, draft.rev, set, signal);
      const { rev, toFix } = await make(content, now, draft.rev, set, signal);
      return done({ draft: true, rev, toFix });
    } catch (error) {
      // An earlier save may have arrived after the page was read. Then the newer draft is ours.
      if (!again && mine.length && error instanceof DraftConflict) return first(draft, signal, true);
      throw error;
    }
  }
  /** @param {SentPage} now @param {string} rev @param {Record<string, unknown>} set @param {AbortSignal} [signal] */
  async function rehearse(now, rev, set, signal) {
    const answer = await send(routes.tryUrl, signal, now, rev, set).catch(error => {
      if (error.unconfirmed) remember(rev, now);
      throw error;
    });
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
    const earlier = sent;
    // Remembered also when it is confirmed: the caller may have stopped listening, and save the same page again.
    remember(from, now);
    const answer = await send(routes.firstUrl, signal, content, from, set).catch(error => {
      if (!error.unconfirmed) sent = earlier;
      throw error;
    });
    const stored = storedIn(answer);
    if (stored?.id !== routes.draftId) stop(stored?.id === routes.id ? PUBLISHED : NOT_A_DRAFT);
    const toFix = savedToFix(answer, content);
    const rev = stored.rev ?? stored.document?._rev;
    if (typeof rev === 'string' && rev) return { rev, toFix };
    const found = await held(signal);
    if (!found.draft || !sameStored(now, asSent(contentOf(found)))) throw conflict(found.rev);
    return { rev: found.rev, toFix };
  }

  return {
    /** Every save asks this first, so that a page that went wrong is left alone. */
    check() { if (stopped) throw problem(stopped, { unconfirmed: true }); },
    /** @param {Draft} page a published page, as it was read */
    open(page) { opened.set(page.rev, asSent(contentOf(page))); },
    save: (/** @type {Draft} */ draft, /** @type {AbortSignal} */ signal) => first(draft, signal),
    /** @param {Draft} draft @param {AbortSignal} [signal] */
    async reconcile(draft, signal) {
      const found = await load(signal);
      const landed = found.rev !== draft.rev && sameStored(asSent(contentOf(draft)), asSent(contentOf(found)));
      return { landed, draft: landed ? found : draft };
    },
  };
}
