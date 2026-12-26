// What the bar has just said of somebody else's change, or of a letter that was not written, stands in the note
// (key-note.js) until it can have been read: the next click or letter doesn't take it. The author has gone on by then,
// so it says what was, and not "this text" or "no text is open". It isn't read out again. Anything else that is said
// takes its place, as ever. Only how a text ends doesn't (edit-hint.js): that is said of the next one.
import { toRead } from '../chrome/fields-said.js';
import { sayIn } from '../chrome/said-place.js';

/** What is said once the author has gone on, in all its words and in few, and how it is drawn; null when it isn't true
 * any more. @typedef {() => [string, string, import('../chrome/said-fit.js').Fewer?] | null} Later */
/** `gone`: the author has gone on, and it is said as `later` has it. `left`: how long they still need to read it, in
 * ms.
 * @typedef {{ note: HTMLElement, later?: Later, gone?: boolean, left?: () => number }} Said */

/** @param {HTMLElement} note @param {Later} [later] */
export const saidNow = (note, later) => ({ later, gone: false, left: later && toRead(note.ownerDocument) });

/** For its place (../chrome/said-place.js): once the author has gone on, it goes by itself when it is read.
 * @param {Said} said */
export function untilRead(said) {
  const until = () => said.gone && said.note.textContent ? said.left?.() ?? 0 : 0;
  return { until, speaks: () => !!said.note.textContent && (!said.gone || until() > 0) };
}

/** Whether another answer has something to say there. It is never covered by what was said before it.
 * @param {HTMLElement} note */
function covers(note) {
  const box = note.parentElement;
  return [...box?.parentElement?.children ?? []].some((/** @type {any} */ each) => each !== box
    && each.dataset.kind === 'answer'
    && (each.firstElementChild?.textContent || each.querySelector('ui-button:not([hidden])')));
}

/** The author goes on: whether what the note says stands still. @param {Said} said */
export function stillSaid(said) {
  const { note, later, left } = said;
  if (!note.textContent || !later || !left?.() || covers(note)) return false;
  const [text, short, how] = later() ?? [''];
  if (!text) return false;
  said.gone = true;
  note.toggleAttribute('data-quiet', true);
  if (note.textContent !== text) sayIn(note, text, { ...how, short, beside: true });
  return true;
}
