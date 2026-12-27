// A save of a draft whose answer never came. Barkpark may have stored it, or it may be on its way still. So the same
// save is sent again, before anything newer: the same key, content and version. Barkpark knows the key, and answers
// what it answered the first time, without storing anything twice. If the save never got there, this one is it. It
// still names the version it was for, so it can't be stored over anybody else's.
//
// Some saves never get an answer: one with a picture that is too big for the line and the app's time limit. After three
// tries the page is sent as it is now, for the same version. Only one save for a version is ever stored, whichever
// comes first, so this one can't be stored over the lost one, nor the lost one over this. If it is refused because the
// page is at another version, that can be the lost one's. Then nobody is blamed, and the lost one is asked for again.
//
// "Stored" is an old answer by then. So the page is read, and only the very version in that answer is the author's own.
// The same words in another version are somebody else's. The first save of a published page has its own rules
// (barkpark-first-save.js).
//
// Without `saveKeys` a save has no key, so it can't be known again, and isn't sent again. It is only remembered which
// version it was for: if that version has given way to another, nobody is blamed.
import { sameData } from '../ops/collection-fields.js';
import { CHANGED, problem, savedToFix } from './barkpark-answer.js';
import { DraftConflict } from './standalone-save-state.js';

/** @typedef {import('./barkpark-draft.js').Draft} Draft */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
/** A save without an answer: the version it named, what it held, and how many times it has been sent again in vain.
 * @typedef {{ key: string, rev: string, set: SentPage, asked?: number }} Sent */
const NEWER = 'Your last save is in Barkpark, but what you changed after it isn’t saved yet. Save again to save that '
  + 'too. Your edits are still here.';
const NO_WORD = 'Barkpark still hasn’t said whether your last save was stored, so your newest edit isn’t saved. Keep '
  + 'this page open and copy your words, then try again.';
const STOPPED = 'The save was stopped before Barkpark answered, so your newest edit may not be saved. Save again. Your '
  + 'edits are still here.';
const WHOSE = 'Barkpark has another version of this page now. It may be a save of your own that got no answer, or '
  + 'somebody else’s. Your newest edit isn’t saved. ';
const FIND_OUT = 'Save again to find out. If that doesn’t help, copy your words and open the page again. Your edits '
  + 'are still here.';
const OPEN_AGAIN = 'Copy your words, then open the page again. Your edits are still here.';
/** After this many, the author is told to copy the words, and the next save sends the page as it is by then. */
const TRIES = 3;
/** So many saves without an answer are kept: each one holds a whole page, with its pictures. */
const KEPT = 5;

/** A key nobody else has. `crypto.randomUUID` isn't there on plain http. */
export const newKey = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
/** The version an answer says was stored. @param {any} receipt @returns {string | undefined} */
export function storedRev(receipt) {
  const result = receipt.results?.[0], rev = receipt.rev ?? result?.rev ?? result?.document?._rev;
  return typeof rev === 'string' && rev ? rev : undefined;
}

/** @param {{ read: (signal?: AbortSignal) => Promise<Draft>, send: (lost: Sent, signal?: AbortSignal) => Promise<any>,
 *   gone: ReturnType<typeof import('./barkpark-draft-gone.js').goneDrafts> }} store */
export function lostAnswers({ read, send, gone }) {
  /** The saves without an answer, all for one version. The last one is asked for. @type {Sent[]} */ let lost = [];
  /** Whether there were more than are kept. */ let more = false;
  /** How many times one was sent again in vain. */ let vain = 0;
  /** Another version is there, and it may be one of these. @type {{ rev?: string } | undefined} */ let moved;
  /** The author's own newest version, for a caller that still saves from the one before it.
   * @type {{ from: string, at: string } | undefined} */ let own;
  /** The version that a save without a key was for, when nobody knows what became of it.
   * @type {string | undefined} */ let keyless;
  const conflict = (/** @type {string} */ rev = undefined, why = CHANGED) =>
    Object.assign(new DraftConflict(why), { rev });
  function known() {
    lost = [];
    more = false;
    vain = 0;
    moved = undefined;
  }

  /** Nobody knows yet, so nobody is blamed, and the next save asks again. @param {any} error
   * @param {AbortSignal} [signal] */
  function unsure(error, signal) {
    if (!(error instanceof Error)) return error;
    const { retryAfter, cause } = /** @type {import('./barkpark-answer.js').DraftError} */ (error);
    // To sign in, or to wait: that is what helps, however many times it is said.
    const helps = !('unconfirmed' in error || 'missing' in error);
    if (moved && !helps) return problem(WHOSE + FIND_OUT, { cause: error, unconfirmed: true, rev: moved.rev });
    if (vain >= TRIES && !helps) return problem(NO_WORD, { cause: error, unconfirmed: true, retryAfter });
    if (signal?.aborted) return problem(STOPPED, { cause, unconfirmed: true });
    return Object.assign(error, { unconfirmed: true });
  }

  return {
    /** The page was opened or saved, so its version is known. */
    clear() {
      known();
      own = keyless = undefined;
    },
    /** A save without a key got no answer. @param {string} from the version it was for */
    unheard(from) { keyless = from; },
    /** The version to save for. @param {string} rev the one the caller saves from */
    at: (rev) => own && own.from === rev ? own.at : rev,
    /** What to tell the author of a new save that nobody confirmed. @param {Sent} sent @param {any} error
     * @param {AbortSignal} [signal] */
    note(sent, error, signal) {
      if (lost[0]?.rev !== sent.rev) known();
      lost.push(sent);
      if (lost.length > KEPT) more = Boolean(lost.shift());
      return unsure(error, signal);
    },
    /** What to tell the author when a save for `from` is refused, as the page is at another version. It is somebody
     * else's only when it can't be a save without an answer. @param {any} refused @param {string} from */
    whose(refused, from) {
      if (keyless === from) return conflict(refused.rev, WHOSE + OPEN_AGAIN);
      if (!more && lost[0]?.rev !== from) return refused;
      moved = { rev: refused.rev };
      if (!lost.length) return conflict(refused.rev, WHOSE + OPEN_AGAIN);
      // Each of them is asked for in turn.
      lost = [lost.at(-1), ...lost.slice(0, -1)].map((sent) => ({ ...sent, asked: 0 }));
      return problem(WHOSE + FIND_OUT, { cause: refused, unconfirmed: true, rev: refused.rev });
    },
    /** Finds out what became of the save without an answer, when there is one for this version. Sends that one and
     * nothing else. Resolves when the page is known to hold `now`, and rejects when it doesn't. Does nothing when that
     * one has been sent enough times, and the page is another by now.
     * @param {Draft} draft @param {SentPage} now @param {AbortSignal} [signal] */
    async settle(draft, now, signal) {
      const sent = lost.at(-1);
      if (sent?.rev !== draft.rev || (sent.asked >= TRIES && !sameData(sent.set, now))) return undefined;
      const { rev: from, set } = sent;
      const inVain = (/** @type {any} */ error) => {
        sent.asked = (sent.asked ?? 0) + 1;
        vain += 1;
        return unsure(error, signal);
      };
      const receipt = await send(sent, signal).catch(async (error) => {
        if (!error?.answered) throw inVain(error);
        lost.pop();
        if (error.missing) {
          known();
          throw await gone.why(draft, error, signal);
        }
        throw error instanceof DraftConflict ? this.whose(error, from) : error;
      });
      const rev = storedRev(receipt);
      // Stored, but not as which version: the words alone don't tell whose the page is now.
      if (!rev) {
        known();
        throw conflict();
      }
      const page = await read(signal).catch((error) => {
        if (error.missing || error.unclear) return undefined;
        throw inVain(error);
      });
      known();
      if (!page?.draft) throw await gone.why(draft, conflict(), signal);
      if (page.rev !== rev) throw conflict(page.rev);
      own = { from: own?.at === from ? own.from : from, at: rev };
      gone.known(page);
      if (!sameData(set, now)) throw problem(NEWER);
      return { rev, toFix: savedToFix(receipt, set) };
    },
  };
}
