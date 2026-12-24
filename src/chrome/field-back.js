// "Add field back" is one step in the page's history. It binds a block that was bound already, so its Undo leaves the
// section bound as before, and only the field list tells the two apart (binding-mount.js).
import { PERSON, STANDALONE_HISTORY } from '../history/stack.js';

/** @typedef {import('../history/stack.js').Entry} Entry */
/** @typedef {{ undo: Entry[], redo: Entry[] }} Steps the steps that stand, and those undone, each oldest first */
/** @typedef {HTMLElement & { [STANDALONE_HISTORY]?: () => { snapshot: (count: number) => Steps } }} Editor */

/** The step's name. Its Undo and Redo are told by it too. @param {string} field */
export const backLabel = (field) => `Added field “${field}” back`;

/** @param {object | undefined} editor @returns {Steps | undefined} */
const stepsOf = (editor) => /** @type {Editor} */ (editor)?.[STANDALONE_HISTORY]?.().snapshot(Infinity);
const binds = (/** @type {any} */ op, /** @type {string} */ field) =>
  op.op === 'set-block-binding' && op.field === field;
/** The op alone would also be another fill from the same field, and the label alone any app's own words.
 * @param {Entry | undefined} step @param {string} field */
const isBack = (step, field) => step?.actor === PERSON && step.label === backLabel(field)
  && step.ops.length === 1 && binds(step.ops[0], field);

/** The field that Add field back brought in, when the step just undone or redone is that one. The history says whose
 * step it was: an agent's step sends no event, and held moves send several for one step. A field that an earlier such
 * step brought in too stays with that one.
 * @param {object} editor @param {'undo' | 'redo'} side @param {any[]} ops @returns {string | undefined} */
export function broughtBack(editor, side, ops) {
  const steps = stepsOf(editor), field = ops[0]?.field;
  if (!steps || !field) return undefined;
  const { undo, redo } = steps;
  if (side === 'redo') return isBack(undo.at(-1), field) ? field : undefined;
  return isBack(redo.at(-1), field) && !undo.some((step) => isBack(step, field)) ? field : undefined;
}

/** Whether the Undo just taken takes along `field`, which no block is filled from now. It does when that step filled a
 * block from it, and no step that stands did, or brought it back: the first to do so is the one that made the field.
 * Without a history to ask, it does. @param {object | undefined} editor @param {string} field */
export function leavesWith(editor, field) {
  const steps = stepsOf(editor);
  if (!steps) return true;
  const { undo, redo } = steps;
  if (!redo.at(-1)?.ops.some((op) => binds(op, field))) return false;
  // Back through the steps that stand: `filled` holds the blocks filled from the field before each. A step whose Undo
  // ends that for one of them is the step that filled it.
  /** @type {Set<string>} */ const filled = new Set();
  for (const step of undo.toReversed()) {
    if (isBack(step, field)) return false;
    for (const op of step.ops.toReversed()) {
      if (binds(op, field)) filled.add(op.id);
      else if (op.block?.binding?.field === field) filled.add(op.block.id); // a deleted block comes back
      else if (/^(set|clear)-block-binding$/.test(op.op) && filled.has(op.id)) return false;
    }
  }
  return true;
}
