// What a step from the panel would take with it: the page is drawn anew, and what the author has written in Edit
// paragraph and not finished, or the numbers they have typed in Layout and not applied, would be gone without a word.
import { OPEN, openWords } from './open-words.js';

const NUMBERS = '[data-slot=agility-place-disclosure] ui-field[data-changed]';

/** @param {Element} editor @param {Element | null | undefined} inspector
 * @returns {() => string} why no step is taken now, or '' */
export function keepsWords(editor, inspector) {
  const open = openWords(editor, () => {});
  return () => open.others || inspector?.querySelector(NUMBERS) ? OPEN : '';
}
