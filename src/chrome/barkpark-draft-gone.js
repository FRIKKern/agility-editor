// A save of a draft that Barkpark no longer has. It answers 404 when somebody has published the page, or deleted its
// draft, while the author wrote. The save changed nothing, and the page is read once to find out why:
//
// - The published page holds exactly what the author started from: nobody's words are in the way. The author is told,
//   and the next save makes a new draft of it (barkpark-first-save.js), with that route's own check of the version.
//   It isn't made by itself: a save that works has no words for the author, who would go on as if nothing was public.
//   What counts as the next save, when an app saves by itself or several at a time, is ../element/save-turns.js.
// - It holds anything else, or there is a new draft: somebody else's version, as after a 412.
// - It is gone, or can't be opened: said plainly.
//
// Every save is one try. Nothing here sends a change, and nothing asks again by itself.
import { CHANGED, problem, waitWords } from './barkpark-answer.js';
import { asSent, sameStored } from './barkpark-write.js';
import { DraftConflict } from './standalone-save-state.js';

/** @typedef {import('./barkpark-draft.js').Draft} Draft */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
const HERE = ' Your edits are still here.';
const NOT_YET = 'This page was published while you were writing, or its draft was removed, so your last edit wasn’t '
  + `saved yet. Save again to go on in a new draft. What readers see stays as it is.${HERE}`;
const NO_PAGE = 'This page isn’t in Barkpark any more, or you can’t open it, so your last edit wasn’t saved.'
  + `${HERE} Copy your words, and ask for access if the page should be there.`;
const NO_RIGHT = 'You are not authorized to open this page any more, so your last edit wasn’t saved. Sign in again, '
  + `or ask for access.${HERE}`;
/** @param {number} [wait] seconds */
const notKnown = (wait) => 'Your last edit wasn’t saved, and it couldn’t be found out what happened to the page. '
  + `Try again ${waitWords(wait)}.${HERE}`;

/** @param {{ read: (signal?: AbortSignal) => Promise<Draft>, contentOf: (draft: Draft) => SentPage,
 *   opened: (page: Draft) => void }} store */
export function goneDrafts({ read, contentOf, opened }) {
  /** What Barkpark held at the version the author writes on from.
   * @type {{ rev: string, content: SentPage | null } | undefined} */ let start;
  /** The published version that the draft `from` has given way to. @type {{ from: string, rev: string } | undefined} */
  let moved;
  const conflict = (/** @type {string} */ rev = undefined) => Object.assign(new DraftConflict(CHANGED), { rev });
  /** What a page holds, or nothing when it has a form that can't be stored. @param {Draft} page */
  function held(page) { try { return asSent(contentOf(page)); } catch { return null; } }

  return {
    /** The page was opened or saved, so this is what the next edit starts from. @param {Draft} page */
    known(page) {
      start = { rev: page.rev, content: held(page) };
      moved = undefined;
    },
    /** The page to save: the published one, once the author has heard that the draft is gone. @param {Draft} draft
     * @returns {Draft} */
    instead(draft) {
      return moved && draft.draft !== false && draft.rev === moved.from ? { ...draft, draft: false, rev: moved.rev }
        : draft;
    },
    /** What to tell the author of a save that was answered 404. @param {Draft} draft @param {Error} refused
     * @param {AbortSignal | undefined} signal @param {boolean} [again] whether the next save may make a new draft */
    async why(draft, refused, signal, again = true) {
      /** @type {Draft} */ let page;
      try { page = await read(signal); } catch (/** @type {any} */ error) {
        if (signal?.aborted) return error;
        if (error.unclear) return conflict();
        if (error.missing) return problem(NO_PAGE);
        if (error.denied) return problem(NO_RIGHT);
        return 'unconfirmed' in error || error.retryAfter
          ? problem(notKnown(error.retryAfter), { cause: error, retryAfter: error.retryAfter }) : error;
      }
      // The draft is there as it was, so something else said no.
      if (page.draft && page.rev === draft.rev) return refused;
      const known = start?.rev === draft.rev ? start.content : null, now = page.draft ? null : held(page);
      if (!again || !known || !now || !sameStored(known, now)) return conflict(page.rev);
      opened(page);
      moved = { from: draft.rev, rev: page.rev };
      return problem(NOT_YET, { hear: true, rev: page.rev });
    },
  };
}
