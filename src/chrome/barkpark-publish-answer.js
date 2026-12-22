// Barkpark's answers to a review and to a publish, in the author's words: what happened, and what to do instead. Only
// an answer's status, code and findings are read. Its own sentences never reach the page, and nor does the review code.
import { findingsOf, toFix } from '../core/save-findings.js';
import { starterFix } from '../core/starter-blocks.js';
import { answerError, problem } from './barkpark-answer.js';
import { DraftConflict } from './standalone-save-state.js';

/** @typedef {import('./barkpark-answer.js').DraftError} DraftError */
/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
/** Why a page wasn't published. `unsaved` and `unchecked`: something to do in the editor first. `nothing`: readers
 * already see it. `changed`: someone else changed it, so reload. `outdated`: go through the step again. `unsupported`
 * and `forbidden`: it can't be done from here. `to-fix`: starter words, or Barkpark's rules. `unconfirmed`: nobody
 * knows yet.
 * @typedef {'unsaved' | 'unchecked' | 'nothing' | 'changed' | 'outdated' | 'unsupported' | 'forbidden' | 'to-fix'
 *   | 'unconfirmed' | 'failed'} Reason */
/** @typedef {DraftError & { reason: Reason }} PublishError */

/** What there is to say, and to do. None of them says whether something was published: what is known about that is
 * decided in one place (standing in barkpark-publish.js), and `said` puts it first. */
export const SAY = Object.freeze({
  saveFirst: 'Save your changes first, then publish.',
  closeFirst: 'Apply or cancel the paragraph edit first, then publish.',
  checkFirst: 'Check the page first, then publish.',
  readOnly: 'This page can’t be edited now, so it can’t be published from here either.',
  reload: 'Reload the page to see what it holds now.',
  changed: 'This page changed elsewhere after you opened it. Reload the page to see the newer version, then publish.',
  outdated: 'The page changed, or more than 30 minutes went by. Look it over again, then publish.',
  notReviewed: 'Go through the step before publishing first.',
  slow: 'Barkpark didn’t answer in time. Try again in a moment.',
  unread: 'Barkpark’s answer couldn’t be read. Try again in a moment, or publish the page in Barkpark.',
  different: 'Barkpark would publish something else than the page you see here. Reload the page and look it over, or '
    + 'publish it in Barkpark.',
  unsupported: 'This Barkpark is too old for publishing from Agility. What you last saved is a draft in Barkpark. '
    + 'Publish it there, or ask for Barkpark to be updated.',
  forbidden: 'Barkpark says you can’t publish this page. What you last saved is a draft in Barkpark. Ask someone who '
    + 'can publish to look it over and publish it there.',
  signedOut: 'You are signed out of Barkpark. Sign in again, then publish.',
  refused: 'Barkpark refused to publish this page. What you last saved is a draft in Barkpark. Open it there to see '
    + 'what it needs.',
  notPassedOn: 'The server this editor runs on didn’t let the publish through. What you last saved is a draft in '
    + 'Barkpark. Publish it there.',
  again: 'Nothing is sent again by itself. When you press again, Agility first asks Barkpark what happened.',
});
/** These say it all. */
export const NOTHING = 'Readers already see this page as it is here, so there is nothing to publish.';
export const NO_DRAFTS = 'Pages of this kind have no drafts in Barkpark, so there is nothing to publish here.';

/** What is known about publishing this version of the page. @typedef {'published' | 'not published' | 'unknown'}
 * Standing */
/** @type {Record<Standing, string>} */
const KNOWN = {
  published: 'Your last publish went through.',
  'not published': 'Nothing was published.',
  unknown: 'It isn’t clear whether this page was published.',
};
/** What is known, and then what to do. @param {Standing} standing @param {string} what */
export const said = (standing, what) => `${KNOWN[standing]} ${what}`;

/** @param {Reason} reason @param {string} message @param {object} [more] @returns {PublishError} */
export const stopped = (reason, message, more = {}) => /** @type {PublishError} */ (reason === 'changed'
  ? Object.assign(new DraftConflict(message), { reason, ...more })
  : problem(message, /** @type {any} */ ({ reason, ...more })));
/** An answer that says no, before it is known what else is true. @typedef {{ reason: Reason, what: string,
 *   more?: object }} Refusal */
/** @param {Reason} reason @param {string} what @param {object} [more] @returns {Refusal} */
const no = (reason, what, more) => ({ reason, what, more });
/** Whoever asks for a publish: it can't be undone, and readers would get the starter words. Null when there are none.
 * @param {SentPage} page @returns {Refusal | null} */
export function starterRefusal({ sections, fields, values }) {
  const fix = starterFix({ section: sections[0], fields, values });
  return fix && no('to-fix', fix.text, { toFix: fix });
}
/** @param {SentPage} page @param {(no: Refusal) => Error} refuse */
export function checkStarters(page, refuse) {
  const starters = starterRefusal(page);
  if (starters) throw refuse(starters);
}
export const UNKNOWN = no('unconfirmed', SAY.again, { unconfirmed: true });

/** Barkpark is busy, down or has too many requests. @param {Response} response @param {any} data */
function troubled(response, data) {
  const { message, retryAfter } = /** @type {DraftError} */ (answerError(response, data));
  const what = response.status === 429 ? message.replace('too many saves', 'too many requests') : message;
  return no('failed', what, retryAfter ? { retryAfter } : {});
}

/** Why an answer to a review says no, or null for one to read. A 404 is not decided here: a server without
 * reviews and a page without a draft answer the same.
 * @param {Response} response @param {any} data @returns {Refusal | null} */
export function reviewError(response, data) {
  const { status } = response;
  if (status === 401) return no('forbidden', SAY.signedOut);
  if (status === 403) return no('forbidden', SAY.forbidden);
  if (status === 408) return no('failed', SAY.slow);
  if (status === 429 || status >= 500) return troubled(response, data);
  return response.ok ? null : no('unsupported', SAY.unsupported);
}

/** Why an answer to a publish says no, or null for one to read. Only a refusal says for sure that nothing was
 * published. @param {Response} response @param {any} data @param {SentPage} page @returns {Refusal | null} */
export function publishError(response, data, page) {
  const { status } = response, code = data?.error?.code;
  if (status === 401) return no('forbidden', SAY.signedOut);
  if (status === 403) return no('forbidden', SAY.forbidden);
  if (status === 412 || code === 'publish_review_stale' || code === 'rev_mismatch' || code === 'not_found') {
    return no('outdated', SAY.outdated);
  }
  if (status === 429) return troubled(response, data);
  if (status === 422) {
    const fix = toFix(findingsOf(data?.error), page);
    return fix ? no('to-fix', `Barkpark can’t publish this page yet. Fix this and save, then publish again:\n${
      fix.text}`, { toFix: fix }) : no('failed', SAY.refused);
  }
  if (status === 409) return no('failed', SAY.refused);
  // Something on the way gave up waiting. Barkpark may have done it all the same.
  if (status === 408) return UNKNOWN;
  // Barkpark asks for the review that was sent with this, or doesn't know the request: something between changed it.
  if (status >= 400 && status < 500) return no('unsupported', SAY.notPassedOn);
  return response.ok ? null : UNKNOWN;
}
