// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/step-labels.js
// Adapted: the label rule only. Each label sits on its entry (no stack kept beside the entries by place), and names
// are data: the Undo and Redo titles and the history list are strings; drawing them is chrome's job (no HTML here).

// The undo history keeps the newest UNDO_LIMIT steps; the oldest drop with their labels and selections.
export const UNDO_LIMIT = 500;
// How many steps a history list names by default, nearest first.
export const HISTORY_ROWS = 15;

/** @typedef {{ label: string }} Named */

/** The label of the step on top of `stack`, '' when the stack is empty or the step has none. */
export function labelOf(/** @type {Named[]} */ stack) {
  return stack.at(-1)?.label || '';
}

/** The title of the Undo or Redo button: "Undo Moved a block", or plain "Undo" when the step has no label. */
export function titleOf(/** @type {'undo' | 'redo'} */ side, /** @type {string} */ label) {
  const verb = side === 'redo' ? 'Redo' : 'Undo';
  return label ? `${verb} ${label}` : verb;
}

/** The labels of up to `n` steps a button would take, nearest first; a step with no label reads 'Edit'. */
export function stepNames(/** @type {Named[]} */ stack, n = HISTORY_ROWS) {
  const out = [];
  for (let i = stack.length - 1; i >= 0 && out.length < n; i--) out.push(stack[i].label || 'Edit');
  return out;
}
