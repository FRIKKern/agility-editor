// Barkpark's answers to a review and to a publish, in the author's words: what happened, and what to do instead. Only
// an answer's status, code and findings are read. Its own sentences never reach the page, and nor does the review code.
import { findingsOf, toFix } from '../core/save-findings.js';
import { answerError, problem } from './barkpark-answer.js';
import { DraftConflict } from './standalone-save-state.js';

/** @typedef {import('./barkpark-answer.js').DraftError} DraftError */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
/** Why a page wasn't published. `unsaved` and `unchecked`: something to do in the editor first. `nothing`: readers
 * already see it. `changed`: someone else changed it, so reload. `outdated`: look at the changes again. `unsupported`
 * and `forbidden`: it can't be done from here. `to-fix`: Barkpark's rules. `unconfirmed`: nobody knows yet.
 * @typedef {'unsaved' | 'unchecked' | 'nothing' | 'changed' | 'outdated' | 'unsupported' | 'forbidden' | 'to-fix'
 *   | 'unconfirmed' | 'failed'} Reason */
/** @typedef {DraftError & { reason: Reason }} PublishError */

export const SAY = Object.freeze({
  unsaved: 'Save your changes first, then publish. Nothing was published.',
  unchecked: 'This version hasn’t passed Check page, so nothing was published. Check the page first, then publish.',
  nothing: 'Readers already see this page as it is here, so there is nothing to publish.',
  noDrafts: 'Pages of this kind have no drafts in Barkpark, so there is nothing to publish here.',
  changed: 'This page changed elsewhere after you opened it, so nothing was published. '
    + 'Reload the page to see the newer version, then publish.',
  outdated: 'What you looked at is out of date, so nothing was published. The page changed, or more than 30 minutes '
    + 'went by. Look at the changes again.',
  unclear: 'The page has changed since, so it isn’t clear whether your version was published. '
    + 'Reload the page to see what it holds now.',
  landed: 'The version you looked at is published. Save what you have written since, then look at the changes again.',
  slow: 'Barkpark didn’t answer in time. Nothing was published. Try again in a moment.',
  notReviewed: 'Look at what will change for readers before you publish. Nothing was published.',
  unsupported: 'Agility can’t publish here, because this Barkpark can’t show first what readers would get. '
    + 'Nothing was published. What you looked at is saved as a draft. Publish the page in Barkpark instead, or ask '
    + 'for Barkpark to be updated.',
  forbidden: 'Barkpark says you can’t publish this page, so nothing was published. '
    + 'What you looked at is saved as a draft. Ask someone who can publish to look it over and publish it in Barkpark.',
  signedOut: 'You are signed out of Barkpark, so nothing was published. '
    + 'What you looked at is saved as a draft. Sign in again, then publish.',
  closeFirst: 'Apply or cancel the paragraph edit first, then publish.',
  readOnly: 'This page can’t be edited now, so it can’t be published from here either.',
  saveFirst: 'Save your changes first, then publish.',
  checkFirst: 'Check the page first, then publish.',
  different: 'Barkpark would publish something else than the page you see here, so nothing was published. '
    + 'Reload the page and look it over, or publish it in Barkpark.',
  undrawn: 'Agility can’t draw this page as readers would get it, so it can’t show what would change. Nothing was '
    + 'published. Look the page over, or publish it in Barkpark.',
  unread: 'Barkpark’s answer couldn’t be read, so nothing was published. '
    + 'Try again in a moment, or publish the page in Barkpark.',
  unconfirmed: 'No clear answer came back, so the page may or may not be published. Nothing is sent again by itself. '
    + 'When you publish again, Agility first asks Barkpark what happened.',
  refused: 'Barkpark refused to publish this page, so nothing was published. '
    + 'What you looked at is saved as a draft. Open the page in Barkpark to see what it needs.',
  notPassedOn: 'The server this editor runs on didn’t let the publish through, so nothing was published. '
    + 'What you looked at is saved as a draft. Publish the page in Barkpark instead.',
});

/** @param {Reason} reason @param {string} message @param {object} [more] @returns {PublishError} */
export const stopped = (reason, message, more = {}) =>
  /** @type {PublishError} */ (problem(message, /** @type {any} */ ({ reason, ...more })));
/** @param {unknown} [rev] the version Barkpark has now */
export const changed = (rev) => Object.assign(new DraftConflict(SAY.changed), { reason: 'changed', rev });
/** The page is another now, after a publish that nobody confirmed. Nobody can say whether ours was there between. */
export const unclear = () => Object.assign(new DraftConflict(SAY.unclear), { reason: 'changed' });

/** Barkpark is busy, down or has too many requests. @param {Response} response @param {any} data */
function troubled(response, data) {
  const { message, retryAfter } = /** @type {DraftError} */ (answerError(response, data));
  const said = response.status === 429 ? message.replace('too many saves', 'too many requests') : message;
  return stopped('failed', `${said} Nothing was published.`, retryAfter ? { retryAfter } : {});
}

/** The error an answer to a review stands for, or null for one to read. A 404 is not decided here: a server without
 * reviews and a page without a draft answer the same.
 * @param {Response} response @param {any} data @returns {PublishError | null} */
export function reviewError(response, data) {
  const { status } = response;
  if (status === 401) return stopped('forbidden', SAY.signedOut);
  if (status === 403) return stopped('forbidden', SAY.forbidden);
  if (status === 408) return stopped('failed', SAY.slow);
  if (status === 429 || status >= 500) return troubled(response, data);
  return response.ok ? null : stopped('unsupported', SAY.unsupported);
}

/** The error an answer to a publish stands for, or null for one to read. Only a refusal says for sure that nothing was
 * published. @param {Response} response @param {any} data @param {SentPage} page @returns {PublishError | null} */
export function publishError(response, data, page) {
  const { status } = response, code = data?.error?.code;
  if (status === 401) return stopped('forbidden', SAY.signedOut);
  if (status === 403) return stopped('forbidden', SAY.forbidden);
  if (status === 412 || code === 'publish_review_stale' || code === 'rev_mismatch' || code === 'not_found') {
    return stopped('outdated', SAY.outdated);
  }
  if (status === 429) return troubled(response, data);
  if (status === 422) {
    const fix = toFix(findingsOf(data?.error), page);
    return fix ? stopped('to-fix', `Barkpark can’t publish this page yet. Fix this and save, then publish again:\n${
      fix.text}`, { toFix: fix }) : stopped('failed', SAY.refused);
  }
  if (status === 409) return stopped('failed', SAY.refused);
  // Something on the way gave up waiting. Barkpark may have done it all the same.
  if (status === 408) return stopped('unconfirmed', SAY.unconfirmed, { unconfirmed: true });
  // Barkpark asks for the review that was sent with this, or doesn't know the request: something between changed it.
  if (status >= 400 && status < 500) return stopped('unsupported', SAY.notPassedOn);
  return response.ok ? null : stopped('unconfirmed', SAY.unconfirmed, { unconfirmed: true });
}
