// What Agility's own page says about a save, a Reset, an Undo reset and a load: on its way, refused, or without an
// answer (standalone-save-state.js).

/** An Undo reset the server refused because the page changed after the reset. */
export const AFTER_RESET = 'This page changed somewhere else after the reset, so the reset can’t be undone.';

/** A Reset, or a Redo of one, the server refused because the page changed after this tab last saw it. */
export const NOT_RESET = 'This page changed somewhere else, so it wasn’t reset.';

/** Said while it is on its way. */
export const ON_ITS_WAY = { save: 'Saving…', reset: 'Resetting…', restore: 'Undoing the reset…', load: 'Loading…' };
/** It may be done or not. */
const MAYBE = {
  reset: 'It isn’t clear whether the page was reset.', restore: 'It isn’t clear whether the reset was undone.',
};
/** Never sent: the page couldn't be read to find out what became of the last change. */
const NOT_SENT = { reset: 'The page wasn’t reset.', restore: 'The reset wasn’t undone.' };
const WAY_ON = {
  reset: 'Your edits are still here. Retry save keeps them.', restore: 'Press Undo reset again.',
};

/** Undo reset is stored, but its page can't be shown. */
export const UNREAD = `This editor can’t read the page returned by Undo reset. ${WAY_ON.restore}`;

/** Why Check page has no result. @param {Error} error */
export const notChecked = (error) => error.cause instanceof TypeError
  ? 'Check page couldn’t reach the editor’s server, so this version wasn’t checked. Try again.'
  : `This version wasn’t checked. ${error.message}`;

/** What is said of a Reset or an Undo reset that may be done or not, or was never sent, and '' when it surely isn’t
 * done. A server that fails says why, but not whether it was stored before that. `stands`: what is said of a save that
 * failed before it, and has its own way on.
 * @param {import('./standalone-shell.js').SaveKind} kind
 * @param {import('./standalone-request.js').RequestError} error */
export function notClear(kind, { noAnswer, notSent, status = 0, message }, stands = '', unread = false) {
  if (kind !== 'reset' && kind !== 'restore') return '';
  if (message === UNREAD) return message;
  const why = noAnswer || notSent ? 'There was no answer.' : status >= 500 ? message : '';
  if (!why) return '';
  return `${(notSent ? NOT_SENT : MAYBE)[kind]} ${why} ${stands || WAY_ON[unread ? 'restore' : kind]}`;
}

/** Why a save failed, when the page tries it again without a press (save-again.js). It stands for “Try again in a
 * moment.”: with both, at large text on a narrow phone, Retry save was out of sight. @param {string} why */
export const byItself = (why) => `${why.replace(/ Try again in a moment\.$/, '')} The page also tries again by itself.`;

const WHAT = { reset: 'reset the page', restore: 'undo the reset', load: 'load the newer version' };
/** What is said when that failed: always the reason too, whatever room there is.
 * @param {keyof typeof WHAT} kind @param {string} why */
export function couldNot(kind, why) {
  const first = `Could not ${WHAT[kind]}.`;
  return { text: `${first} The page is unchanged. ${why}`, how: { shown: `${first} ${why}`, whole: true } };
}
