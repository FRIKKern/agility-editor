// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/step-labels.js
// Adapted: the label rule only. Each label sits on its entry (no stack kept beside the entries by place), and names
// are data: the Undo and Redo titles and the history list are strings; drawing them is chrome's job (no HTML here).
// A stack and its steps are read as own data: Object.prototype, Array.prototype, a hole, a getter or a proxy trap never
// names a step, a spoofed length is never walked, and a label is only ever a string.
import { ownLength, ownRecord } from '../model/own-data.js';

const INDEX = /^(0|[1-9]\d*)$/;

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

/** The own data value at `index`; none for a hole, an accessor (no getter runs, and Object.prototype.value never
 * answers for it) or a trap that throws. @param {unknown} list @param {number} index */
function ownAt(list, index) {
  try {
    const entry = Object.getOwnPropertyDescriptor(list, String(index));
    return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** The label of the step on top of `stack`, '' when the stack is empty or the step has none. One own read, at the
 * index below the own length: a hole or a getter there is no step. */
export function labelOf(/** @type {Named[]} */ stack) {
  const length = ownLength(stack);
  return length > 0 ? ownLabel(ownAt(stack, length - 1)) : '';
}

/** Whether `stack` has exactly as many own index keys below its own length as that length: one pass, no sort.
 * @param {unknown} stack @param {number} length */
function dense(stack, length) {
  try {
    let count = 0;
    for (const key of Reflect.ownKeys(/** @type {object} */ (stack))) {
      if (typeof key === 'string' && INDEX.test(key) && Number(key) < length) count++;
    }
    return count === length;
  } catch {
    return false;
  }
}

/** The title of the Undo or Redo button: "Undo Moved a block", or plain "Undo" when the step has no label. */
export function titleOf(/** @type {'undo' | 'redo'} */ side, /** @type {string} */ label) {
  const verb = side === 'redo' ? 'Redo' : 'Undo';
  return typeof label === 'string' && label ? `${verb} ${label}` : verb;
}

/** The labels of up to `n` steps a button would take, nearest first; a step with no label reads 'Edit'. Only a dense
 * stack names steps, read by index from the top, so a hole or a spoofed length is never walked; a getter is no step.
 * `n` counts only as a nonnegative safe integer or Infinity: anything else names none, never coerced. O(n). */
export function stepNames(/** @type {Named[]} */ stack, n = HISTORY_ROWS) {
  const count = Number.isSafeInteger(n) && n >= 0 ? n : n === Infinity ? Infinity : 0;
  const length = ownLength(stack);
  /** @type {string[]} */ const names = [];
  if (length < 1 || count < 1 || !dense(stack, length)) return names;
  for (let index = length - 1; index >= Math.max(0, length - count); index--) {
    const step = ownAt(stack, index);
    if (step !== undefined) names.push(ownLabel(step) || 'Edit');
  }
  return names;
}
