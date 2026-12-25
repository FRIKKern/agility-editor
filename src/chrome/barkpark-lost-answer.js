// A save of a draft whose answer never came. Barkpark may have stored it, and then the author's next save is refused,
// for the version it starts from is no longer the newest. So a save without an answer is remembered, and a save that is
// refused as a conflict reads the page, once. When the draft holds just what was sent, nobody else has been there, and
// the save is sent once more, for the version that was read, unless the draft holds that too. Barkpark still refuses it
// when somebody has saved in between. Anything else is a conflict, also in doubt: a page that can't be compared may be
// somebody else's.
//
// Barkpark's versions can't be counted, so only the content tells. The same words put back by somebody else count as
// the author's. The first save of a published page has its own rules (barkpark-first-save.js).
import { problem } from './barkpark-answer.js';
import { asSent, sameStored } from './barkpark-write.js';

/** @typedef {import('./barkpark-draft.js').Draft} Draft */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
const NOT_REACHED = 'Barkpark couldn’t be reached to see what became of your last save, so your newest edit isn’t '
  + 'saved yet. Try again in a moment. Your edits are still here.';

/** @param {{ read: (signal?: AbortSignal) => Promise<Draft>, contentOf: (draft: Draft) => SentPage }} store */
export function lostAnswers({ read, contentOf }) {
  /** `from` is the version the caller saves from, as it hasn't heard of a newer one. `at` is the author's newest known
   * version, and `sent` what was sent for that very version without an answer.
   * @type {{ from: string, at: string, sent: SentPage[] } | undefined} */ let own;
  /** A version that has given way to somebody else's. Nothing sent from it can be stored any more. */
  let past = '';

  /** Somebody else's version is there. Every later save from `from` is refused until the page is opened again.
   * @param {string} from */
  function over(from) {
    past = from;
    if (own?.from === from) own = undefined;
  }
  /** Whether the draft holds one of these. @param {SentPage[]} sent @param {Draft} page */
  function holds(sent, page) {
    try {
      const content = asSent(contentOf(page));
      return sent.some(one => sameStored(one, content));
    } catch { return false; }
  }

  return {
    over,
    /** The page was opened or saved, so its version is known. */
    clear() { own = undefined; past = ''; },
    /** Remembers a save nobody confirmed. `stored`: Barkpark took it, so none before it can be stored any more.
     * @param {string} from @param {string} at the version it was sent for @param {SentPage} content
     * @param {boolean} [stored] */
    note(from, at, content, stored = false) {
      const known = own?.from === from ? own : undefined;
      // The page has left `at` already, so this save can't have been stored.
      if (past === from || (known && known.at !== at)) return;
      own = { from, at, sent: [...(stored ? [] : known?.sent ?? []), asSent(content)] };
    },
    /** The author's own version that a refused save met. `done`: it holds `content` already, and nothing on its way can
     * change that. Else it rejects, with the refusal or with why the page couldn't be read. Reads at most once and
     * sends nothing. @param {string} from @param {SentPage} content @param {Error & { rev?: string }} refused
     * @param {AbortSignal} [signal] @returns {Promise<{ rev: string, done: boolean }>} */
    async find(from, content, refused, signal) {
      const known = own?.from === from ? own : undefined;
      if (!known) {
        if (refused.rev && refused.rev !== from) over(from);
        throw refused;
      }
      /** @type {Draft} */ let page;
      try { page = await read(signal); } catch (/** @type {any} */ error) {
        if (error.unclear) {
          over(from);
          throw refused;
        }
        const { message, retryAfter, denied, away } = error;
        throw problem(away && !signal?.aborted ? NOT_REACHED : message,
          { cause: error, unconfirmed: true, retryAfter, denied });
      }
      // The very version that was refused: something else said no, and sending it again would only ask the same.
      if (page.rev === from) throw refused;
      if (!page.draft || (page.rev !== known.at && !holds(known.sent, page))) {
        over(from);
        throw Object.assign(refused, { rev: page.rev });
      }
      const sent = page.rev === known.at ? known.sent : [];
      own = { from, at: page.rev, sent };
      return { rev: page.rev, done: !sent.length && holds([asSent(content)], page) };
    },
  };
}
