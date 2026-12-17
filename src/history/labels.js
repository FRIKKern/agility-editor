// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/step-labels.js
// Adapted: the label rule only. Each label sits on its entry (no stack kept beside the entries by place), and names
// are data: the Undo and Redo titles and the history list are strings; drawing them is chrome's job (no HTML here).
// A stack and its steps are read as own data: Object.prototype, Array.prototype, a hole, a getter or a proxy trap never
// names a step, a spoofed length is never walked, and a label is only ever a string.
import { ownLength, ownList, ownRecord } from '../model/own-data.js';

// The undo history keeps the newest UNDO_LIMIT steps; the oldest drop with their labels and selections.
export const UNDO_LIMIT = 500;
// How many steps a history list names by default, nearest first.
export const HISTORY_ROWS = 15;

/** @typedef {{ label: string }} Named */

/** A step's own label, '' for none or one that is no string. @param {unknown} step */
function ownLabel(step) {
  const { label } = ownRecord(step);
  return typeof label === 'string' ? label : '';
}

/** The label of the step on top of `stack`, '' when the stack is empty or the step has none. One own read, at the
 * index below the own length: a hole or a getter there is no step. */
export function labelOf(/** @type {Named[]} */ stack) {
  const length = ownLength(stack);
  try {
    return length > 0 ? ownLabel(Object.getOwnPropertyDescriptor(stack, String(length - 1))?.value) : '';
  } catch {
    return '';
  }
}

/** The title of the Undo or Redo button: "Undo Moved a block", or plain "Undo" when the step has no label. */
export function titleOf(/** @type {'undo' | 'redo'} */ side, /** @type {string} */ label) {
  const verb = side === 'redo' ? 'Redo' : 'Undo';
  return typeof label === 'string' && label ? `${verb} ${label}` : verb;
}

/** The labels of up to `n` steps a button would take, nearest first; a step with no label reads 'Edit'. A hole is no
 * step, and `n` counts only as a nonnegative safe integer or Infinity: anything else names none, never coerced. */
export function stepNames(/** @type {Named[]} */ stack, n = HISTORY_ROWS) {
  const count = Number.isSafeInteger(n) && n >= 0 ? n : n === Infinity ? Infinity : 0;
  const { items } = ownList(stack);
  return items.slice(Math.max(0, items.length - count)).reverse().map((step) => ownLabel(step) || 'Edit');
}
