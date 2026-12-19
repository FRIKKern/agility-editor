// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/undo-select.js
// Adapted: the selection sits on its entry (no record kept beside the stack by place), and a transaction's close
// replaces Fluid Editor's commit(). Undo selects the blocks held just before the step, Redo those just after it.
// A step made with nothing selected leaves nothing selected. A text edit's step brings no selection back: the caller
// keeps its own rule then (undefined), as Fluid Editor lets the block go on a text step's Undo and Redo.
// Selections are read as own data through one reader per call (select-read.js): no getter or proxy get trap runs,
// no prototype supplies a field or an id, each key is described once, and a trap that throws, or a selection too
// large or too deep to read within the reader's budget, reads as nothing selected.

import { UNREADABLE, withReader } from './select-read.js';

/** @typedef {import('./select-read.js').Selection} Selection */

/** A copy of a selection, null for none. A value that is not a record of a string section and a dense list of
 * string ids is none. */
export function copySel(/** @type {Selection | null | undefined} */ sel) {
  if (sel === null || typeof sel !== 'object') return null;
  return withReader((read) => read.selection(sel, 1), null);
}

/**
 * The selection to bring back when `side` takes `entry`: `before` on Undo, `after` on Redo, undefined for a text step.
 * @param {'undo' | 'redo'} side @param {{ before: Selection | null, after: Selection | null, text?: boolean }} entry
 */
export function selFor(side, entry) {
  if (entry === null || typeof entry !== 'object') return null;
  return withReader((read) => {
    const text = read.field(entry, 'text', 1);
    if (text === UNREADABLE) return null;
    if (!!text) return undefined;
    const sel = read.field(entry, side === 'undo' ? 'before' : 'after', 1);
    return sel === UNREADABLE ? null : read.selection(sel, 2);
  }, null);
}
