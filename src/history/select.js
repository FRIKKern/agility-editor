// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/undo-select.js
// Adapted: the selection sits on its entry (no record kept beside the stack by place), and a transaction's close
// replaces Fluid Editor's commit(). Undo selects the blocks held just before the step, Redo those just after it.
// A step made with nothing selected leaves nothing selected. A text edit's step brings no selection back: the caller
// keeps its own rule then (undefined), as Fluid Editor lets the block go on a text step's Undo and Redo.
// Selections are read as own data: no getter or proxy get trap runs, no prototype supplies a field or an id, and a
// trap that throws reads as nothing selected.

/** @typedef {{ section: string, ids: string[] }} Selection */

/** The own data value at `key`, or undefined: a missing key, an accessor or a trap that throws has none.
 * @param {unknown} value @param {string} key */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A dense list's own string items, or null. The length is checked before any arithmetic, and the own keys must be
 * exactly the indices and `length`, so a hole, a stray key or a spoofed length is refused in O(n).
 * @param {unknown} list @returns {string[] | null} */
function ownIds(list) {
  try {
    if (!Array.isArray(list)) return null;
    const length = own(list, 'length');
    if (!Number.isSafeInteger(length) || length < 0 || length > 0xffffffff) return null;
    if (Reflect.ownKeys(list).length !== length + 1) return null;
    /** @type {string[]} */ const ids = [];
    for (let index = 0; index < length; index++) {
      const id = own(list, String(index));
      if (typeof id !== 'string') return null;
      // Defined, not assigned, so a setter on Array.prototype never sees the id.
      Object.defineProperty(ids, index, { value: id, writable: true, enumerable: true, configurable: true });
    }
    return ids;
  } catch {
    return null;
  }
}

/** A copy of a selection, null for none. A value that is not a record of a string section and a dense list of
 * string ids is none. */
export function copySel(/** @type {Selection | null | undefined} */ sel) {
  if (sel === null || typeof sel !== 'object') return null;
  try {
    if (Array.isArray(sel)) return null;
  } catch {
    return null;
  }
  const section = own(sel, 'section');
  const ids = typeof section === 'string' ? ownIds(own(sel, 'ids')) : null;
  return ids ? { section, ids } : null;
}

/**
 * The selection to bring back when `side` takes `entry`: `before` on Undo, `after` on Redo, undefined for a text step.
 * @param {'undo' | 'redo'} side @param {{ before: Selection | null, after: Selection | null, text?: boolean }} entry
 */
export function selFor(side, entry) {
  if (own(entry, 'text')) return undefined;
  return copySel(own(entry, side === 'undo' ? 'before' : 'after'));
}
