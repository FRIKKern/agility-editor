// "Add field back" is one step in the page's history. It binds a block that was bound already, so its Undo leaves the
// section bound as before, and only the field list tells the two apart (binding-mount.js).
import { PERSON, STANDALONE_HISTORY } from '../history/stack.js';

/** @typedef {import('../history/stack.js').Step} Step */

/** The step's name. Its Undo and Redo are told by it too. @param {string} field */
export const backLabel = (field) => `Added field “${field}” back`;

/** The field that Add field back brought in, when the step just undone or redone is that one. The history says whose
 * step it was: an agent's step sends no event, and held moves send several for one step. The op alone would also be
 * another fill from the same field, and the label alone any app's own words.
 * @param {HTMLElement & { [STANDALONE_HISTORY]?: () => { steps: (side: 'undo' | 'redo') => Step[] } }} editor
 * @param {'undo' | 'redo'} side @param {any[]} ops
 * @returns {string | undefined} */
export function broughtBack(editor, side, ops) {
  const field = ops.length === 1 && ops[0].op === 'set-block-binding' ? ops[0].field : undefined;
  const step = editor[STANDALONE_HISTORY]?.().steps(side === 'undo' ? 'redo' : 'undo')[0];
  return field && step?.actor === PERSON && step.label === backLabel(field) ? field : undefined;
}
