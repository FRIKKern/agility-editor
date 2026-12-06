// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/undo-select.js
// Adapted: the selection sits on its entry (no record kept beside the stack by place), and a transaction's close
// replaces Fluid Editor's commit(). Undo selects the blocks held just before the step, Redo those just after it.
// A step made with nothing selected leaves nothing selected. A text edit's step brings no selection back: the caller
// keeps its own rule then (undefined), as Fluid Editor lets the block go on a text step's Undo and Redo.

/** @typedef {{ section: string, ids: string[] }} Selection */

/** A copy of a selection, null for none. */
export function copySel(/** @type {Selection | null | undefined} */ sel) {
  return sel ? { section: sel.section, ids: [...sel.ids] } : null;
}

/**
 * The selection to bring back when `side` takes `entry`: `before` on Undo, `after` on Redo, undefined for a text step.
 * @param {'undo' | 'redo'} side @param {{ before: Selection | null, after: Selection | null, text?: boolean }} entry
 */
export function selFor(side, entry) {
  if (entry.text) return undefined;
  return copySel(side === 'undo' ? entry.before : entry.after);
}
