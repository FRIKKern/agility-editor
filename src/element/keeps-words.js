// Why a step from the panel, Move up or Move down, waits. The page would be drawn anew, and what the author has written
// in Edit paragraph and not finished would be gone. The numbers they have typed in Layout and not applied would give
// way to the move, and the bar would only name them (../chrome/place-later.js).
import { NUMBERS, OPEN, openWords } from './open-words.js';

/** @param {Element} editor @param {Element | null | undefined} inspector
 * @returns {() => string} why no step is taken now, or '' */
export function keepsWords(editor, inspector) {
  const open = openWords(editor, () => {});
  return () => open.others || inspector?.querySelector(NUMBERS) ? OPEN : '';
}
