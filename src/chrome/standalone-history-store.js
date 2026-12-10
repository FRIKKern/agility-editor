import { fieldIssue } from '../model/doc-fields.js';
import { encodeHistoryOp, decodeHistoryOp } from '../ops/patch-block.js';

export const STORED_STEPS = 50;
const PREFIX = 'agility:standalone-history:v1:';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('../history/stack.js').Entry} Entry */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ undo: Entry[], redo: Entry[], fields: DocField[] }} History */

// The endpoint stands in for the draft id on the singleton dev service. Each draft slot holds just one revision.
const keyOf = (/** @type {Draft} */ draft) => PREFIX + (draft.id ?? '/api/draft');
const selection = (value) => value === null || (typeof value?.section === 'string'
  && Array.isArray(value.ids) && value.ids.every((id) => typeof id === 'string'));

/** @returns {Entry[]} */
function decodeSteps(steps) {
  if (!Array.isArray(steps) || steps.length > STORED_STEPS) throw new Error('Invalid history stack');
  return steps.map((entry) => {
    const { label, actor, text, before, after, ops } = entry;
    if (typeof label !== 'string' || typeof actor !== 'string' || typeof text !== 'boolean'
      || !selection(before) || !selection(after) || !Array.isArray(ops) || !ops.length) {
      throw new Error('Invalid history entry');
    }
    return { label, actor, text, before, after, ops: ops.map(decodeHistoryOp) };
  });
}

/** @param {Window} win */
export function historyStore(win) {
  /** @param {Draft} draft */
  function drop(draft) {
    try { win.sessionStorage.removeItem(keyOf(draft)); } catch { /* storage can be disabled */ }
  }
  return {
    /** @param {Draft} draft @returns {{ history?: History, changed?: boolean }} */
    load(draft) {
      try {
        const raw = win.sessionStorage.getItem(keyOf(draft));
        if (!raw) return {};
        const { rev, undo, redo, fields } = JSON.parse(raw);
        if (typeof rev !== 'string') throw new Error('Invalid history revision');
        if (rev !== draft.rev) { drop(draft); return { changed: true }; }
        if (!Array.isArray(fields)) throw new Error('Invalid history fields');
        const seen = new Set();
        for (const field of fields) {
          if (fieldIssue(seen, field)) throw new Error('Invalid history field');
          seen.add(field.name);
        }
        return { history: { undo: decodeSteps(undo), redo: decodeSteps(redo), fields } };
      } catch {
        drop(draft);
        return {};
      }
    },
    /** @param {Draft} draft @param {History} history */
    save(draft, { undo, redo, fields }) {
      if (!undo.length && !redo.length) { drop(draft); return; }
      const encode = (entries) => entries.slice(-STORED_STEPS)
        .map((entry) => ({ ...entry, ops: entry.ops.map(encodeHistoryOp) }));
      try {
        win.sessionStorage.setItem(keyOf(draft), JSON.stringify({
          rev: draft.rev, undo: encode(undo), redo: encode(redo), fields,
        }));
      } catch { drop(draft); }
    },
    drop,
  };
}
