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

// A full browser throws one of these; any other error, or no storage at all, means the browser blocks it here.
const full = (error) => ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error?.name);

/** @param {Window} win */
export function historyStore(win) {
  /** @param {Draft} draft */
  function drop(draft) {
    try { win.sessionStorage.removeItem(keyOf(draft)); } catch { /* storage can be disabled */ }
  }
  return {
    /** @param {Draft} draft @returns {{ history?: History, changed?: boolean, lost?: boolean }} */
    load(draft) {
      try {
        const raw = win.sessionStorage.getItem(keyOf(draft));
        if (!raw) return {};
        const { rev, undo, redo, fields, lost } = JSON.parse(raw);
        if (typeof rev !== 'string') throw new Error('Invalid history revision');
        if (rev !== draft.rev) { drop(draft); return { changed: true }; }
        if (lost === true) { drop(draft); return { lost }; }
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
    /**
     * Keeps the newest steps that fit: a full browser gets half as many each try, down to one step a side. When
     * not even that fits, a small marker tells the next load why Undo starts over.
     * @param {Draft} draft @param {History} history @returns {'full' | 'blocked' | undefined} why nothing was kept
     */
    save(draft, { undo, redo, fields }) {
      if (!undo.length && !redo.length) { drop(draft); return; }
      const encode = (entries, n) => entries.slice(-n)
        .map((entry) => ({ ...entry, ops: entry.ops.map(encodeHistoryOp) }));
      const write = (value) => win.sessionStorage.setItem(keyOf(draft), JSON.stringify({ rev: draft.rev, ...value }));
      for (let n = STORED_STEPS; n >= 1; n = Math.floor(n / 2)) {
        try {
          write({ undo: encode(undo, n), redo: encode(redo, n), fields });
          return;
        } catch (error) {
          drop(draft);
          if (!full(error)) return 'blocked';
        }
      }
      try { write({ lost: true }); } catch { drop(draft); }
      return 'full';
    },
    drop,
  };
}
