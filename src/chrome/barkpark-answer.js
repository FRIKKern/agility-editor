// Barkpark's answers to a draft request, in the author's words. Two things that must never be mixed up: a page that
// was saved but has something to fix before it can be published, and a page that was not saved. The answer is
// untrusted: only its status, and codes, paths and numbers in it, are read (core/save-findings.js). Its own sentences,
// ids and HTML never reach the page.
import { findingsOf, toFix } from '../core/save-findings.js';
import { fieldsError, TOO_MANY_FIELDS } from '../model/doc-fields.js';
import { DraftConflict } from './standalone-save-state.js';

/** @typedef {import('../core/save-findings.js').SentPage} SentPage */
/** @typedef {import('../core/save-findings.js').ToFix} ToFix */
/** A refused or unconfirmed request. `toFix` names the fields a refused save has to fix, `retryAfter` is how many
 * seconds to wait, and `unconfirmed` means the save may or may not have reached Barkpark. `missing`: what was asked for
 * isn't there. `denied`: the author may not open the page. `unclear`: an answer to a read that says nothing certain.
 * `hear`: saves that wait get this one too, so that the author hears it first (../element/save-turns.js). `answered`:
 * Barkpark has said no to a save that has a key, so what became of it is known.
 * @typedef {Error & { toFix?: ToFix, retryAfter?: number, unconfirmed?: boolean, missing?: boolean, denied?: boolean,
 *   unclear?: boolean, hear?: boolean, answered?: boolean, rev?: string }} DraftError */

const AGAIN = 'Try again in a moment.';
const WRONG_FORM = 'This page has a form Barkpark can’t use, so it wasn’t sent. '
  + 'Undo your last change, then save again.';
/** A type with `liveEdit`. */
export const LIVE = 'Pages of this kind have no drafts in Barkpark, so a save would change the published page at '
  + 'once. Nothing was saved. Your edits are still here.';
const NO_RIGHT = 'You are not authorized to save a draft of this page, so nothing was saved. '
  + 'Sign in again, or ask for the right to change it. Your edits are still here.';
const NOT_PASSED_ON = 'Barkpark didn’t take this page as a draft, so nothing was saved. It may have been deleted, or '
  + 'the server this editor runs on doesn’t let the first save through. Your edits are still here.';
const STILL_SAVING = `Barkpark is still working on your last save. ${AGAIN} Your edits are still here.`;
/** Somebody else's version is there. */
export const CHANGED = 'This page changed elsewhere, so your last edit wasn’t saved. Your edits are still here.';
/** Barkpark's note that a save made a draft of a published page, which is what was asked for. */
const DRAFT_MADE = 'patch.forked_published';
/** Longest wait a server can ask of the author's next automatic save, in seconds. */
const MAX_WAIT = 300;

/** @param {string} message @param {Partial<DraftError>} [more] @returns {DraftError} */
export const problem = (message, more = {}) => Object.assign(new Error(message), more);
/** @param {unknown} value */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** @param {unknown} value */
const count = (value) => Number.isSafeInteger(value) && /** @type {number} */ (value) > 0
  ? /** @type {number} */ (value) : 0;
/** @param {number} bytes */
const megabytes = (bytes) => `${Math.round(bytes / 100_000) / 10} MB`;

/** @param {any} details */
function tooBig(details) {
  const limit = count(details?.limit_bytes), size = count(details?.size_bytes);
  const most = megabytes(limit), now = megabytes(size);
  const numbers = limit < 100_000 ? '' : size > limit && now !== most ? `: ${now}, and it can be at most ${most}`
    : `: it can be at most ${most}`;
  return problem(`The page is too big for Barkpark${numbers}. Use smaller images or shorten the page.`);
}

/** @param {number} [seconds] */
export const waitWords = (seconds = 0) =>
  seconds < 10 ? 'in a moment' : seconds <= 90 ? `in ${seconds} seconds` : 'in a few minutes';
/** @param {unknown} asked */
function tooMany(asked) {
  const retryAfter = Math.min(count(asked) || 1, MAX_WAIT);
  return problem(`Barkpark is getting too many saves right now. Try again ${waitWords(retryAfter)}.`, { retryAfter });
}

/** Why Barkpark can't be asked, or didn't answer. @param {unknown} cause @param {boolean} aborted
 * @param {boolean} write */
export function unreachable(cause, aborted, write) {
  return problem(aborted ? 'Draft request canceled.' : 'Could not reach Barkpark. Check your connection and try again.',
    { cause, unconfirmed: write });
}

/** The error an answer stands for, or null when Barkpark did what it was asked.
 * @param {Response} response @param {any} data its JSON, or null when it has none
 * @param {SentPage} [sent] the page a save sent; none for a read
 * @param {'try' | 'first'} [step] of the save that makes a draft of a published page: its rehearsal, which stores
 *   nothing, or the save itself @returns {DraftError | null} */
export function answerError(response, data, sent, step) {
  const { status } = response;
  const unconfirmed = Boolean(sent) && step !== 'try';
  const details = data?.error?.details;
  // The same save, sent again while the first one is still running.
  if (sent && status === 409 && data?.error?.code === 'idempotency_key_in_use')
    return problem(STILL_SAVING, { unconfirmed: true });
  if (status === 409 || status === 412) {
    const rev = details?.actual ?? data?.rev;
    return Object.assign(new DraftConflict(CHANGED), { rev });
  }
  if (status === 401 || status === 403) {
    // Only a draft was asked for. A refusal because the key can't publish means that a save would have been public.
    if (step) return problem(data?.error?.reason === 'publish_not_permitted' ? LIVE : NO_RIGHT);
    if (!sent) return problem('You are not authorized to open this page. Sign in again, or ask for access.',
      { denied: true });
    return problem('You are not authorized to access this draft. Sign in again, or ask for access.');
  }
  if (status === 413) return tooBig(details);
  if (status === 429) return tooMany(count(details?.retry_after) || Number(response.headers.get('retry-after')));
  if (status === 422 && sent) {
    const fix = toFix(findingsOf(data?.error), sent);
    return fix ? problem(`Barkpark rejected this page. Fix this, then save again:\n${fix.text}`, { toFix: fix })
      : problem('Barkpark rejected this page, but didn’t say which field. '
        + 'Check the fields and words, then save again.');
  }
  // Something on the way gave up waiting. Barkpark may have done it all the same.
  if (status >= 500 || (status === 408 && (step === 'first' || !sent))) {
    const why = `Barkpark had a problem${unconfirmed ? ', so the save isn’t confirmed' : ''}. ${AGAIN}`;
    return problem(why, { unconfirmed });
  }
  if (!response.ok) {
    if (step) return problem(NOT_PASSED_ON);
    return problem('Barkpark refused the request. Check that this page still exists and that you can edit it.',
      { missing: Boolean(sent) && status === 404, unclear: !sent });
  }
  if (!isRecord(data) || data.error) {
    const why = `Barkpark’s answer couldn’t be read${unconfirmed ? ', so the save isn’t confirmed' : ''}. ${AGAIN}`;
    return problem(why, { unconfirmed });
  }
  return null;
}

const FIELD = '): each field should have a name of its own, such as author.name, a title and a type: string, text, '
  + 'portableDoc, image, url, boolean or number';
/** Why the page that was asked for can't be opened: up to three places, and what should be there. An id, a name or a
 * value that the page holds stays out. @param {import('../model/types.js').Finding[]} findings none: no section */
export function whyNotOpen(findings) {
  // A frame's own name can look like any path. When there is one, nothing is said of where in the frames.
  const cut = findings.some(({ code }) => /^frame-/.test(code)) ? /(\.frames)\..*/s : /(\.places)\..*/s;
  const wrong = findings.map(({ code, path, message }) => {
    // Only in a page that is all JSON is `sections` known to be a list, and its number a position.
    const place = code === 'data' ? 'the page'
      : path.replace(/^(stored-data|unsafe-key)$/.test(code) ? /^(sections\.\d+).*/s : cut, '$1') || 'the page';
    const words = /^(fields|unsafe-key)$/.test(code) ? message.replace(/\)\.$/, FIELD)
      : /^area-/.test(code) ? message.replace(/ \S*\d\S*/g, '')
        : message.replace(/^.* is not /s, 'something here is not ');
    return `${place}: ${words.replace(/\.$/, '').replace(/ (is|has) (?!not |past |over |a reserved )/,
      (_, verb) => ` should ${verb === 'is' ? 'be' : 'have'} `)}`;
  });
  return wrong.length ? ` Put this right in Barkpark: ${[...new Set(wrong)].slice(0, 3).join('; ')}.`
    : ' It has no section, and the editor needs one. Add a first section to it in Barkpark. docs/SDK.md shows one.';
}

/** What a saved page must have fixed before it can be published, or undefined. A warning whose findings can't be read
 * still says there is one. @param {any} receipt @param {SentPage} sent @returns {ToFix | undefined} */
export function savedToFix(receipt, sent) {
  if (!Array.isArray(receipt.warnings)) return undefined;
  const warnings = receipt.warnings.filter((/** @type {any} */ warning) => warning?.code !== DRAFT_MADE);
  if (!warnings.length) return undefined;
  const findings = warnings.slice(0, 50).flatMap((warning) =>
    Array.isArray(warning?.findings) ? warning.findings.slice(0, 200) : []);
  return toFix(findings, sent) ?? toFix([{}], sent) ?? undefined;
}

/** Refuses a page whose parts have the wrong shape before it is sent. A dataset that doesn't enforce its rules takes
 * `sections` as text and replaces the stored list with it.
 * @param {{ section: unknown, sections: unknown, fields: unknown, values: unknown }} draft */
export function checkShape({ section, sections, fields, values }) {
  const isSection = (/** @type {any} */ item) => isRecord(item) && Array.isArray(item.blocks)
    && item.blocks.every(isRecord);
  if (!isSection(section) || !Array.isArray(sections) || !sections.slice(1).every(isSection) || !isRecord(values)) {
    throw problem(WRONG_FORM);
  }
  const wrong = fieldsError(fields);
  if (wrong) throw problem(wrong === TOO_MANY_FIELDS ? wrong : WRONG_FORM);
}
