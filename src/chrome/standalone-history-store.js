// The Undo and Redo steps a tab keeps through a reload, in session storage: the steps for the revision the server last
// answered with, and beside them, while a save is on its way, the steps as they will be once it is stored. A reload in
// between never hears the answer, so the next load has to tell this tab's own save from someone else's change. It is
// ours only when the page is exactly what this tab sent AND its revision is the very next one: the server counts each
// stored change, so nothing else was stored in between. Anything less is an outside change, and the steps go.
import { sha256 } from '../history/checkpoint-store-hash.js';
import { fieldIssue } from '../model/doc-fields.js';
import { encodeHistoryOp, decodeHistoryOp } from '../ops/patch-block.js';

export const STORED_STEPS = 50;
const PREFIX = 'agility:standalone-history:v1:';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('../history/stack.js').Entry} Entry */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ undo: Entry[], redo: Entry[], fields: DocField[] }} History */
/** @typedef {{ section: unknown, fields?: unknown, values?: unknown }} Content */

// The endpoint stands in for the draft id on the singleton dev service. Each draft slot holds just one revision.
const keyOf = (/** @type {Draft} */ draft) => PREFIX + (draft.id ?? '/api/draft');
const sentKeyOf = (/** @type {Draft} */ draft) => `${keyOf(draft)}:sent`;

const byKey = (_, value) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value);
/** A page's words, layout, fields and values as one short mark, whatever order their keys come in. A copy of the page
 * would say the same, but a page may be 1 MB and session storage holds about 5. @param {Content} page */
const markOf = ({ section, fields, values }) =>
  sha256(JSON.stringify({ section, fields: fields ?? [], values: values ?? {} }, byKey));
/** Whether `rev` is the one the server gives the first change after `base`. Revisions that aren't its counter never do.
 * @param {string} rev @param {unknown} base */
const isNext = (rev, base) => typeof base === 'string' && /^\d+$/.test(base) && rev === String(Number(base) + 1);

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
  /** @param {string} key */
  function remove(key) {
    try { win.sessionStorage.removeItem(key); } catch { /* storage can be disabled */ }
  }
  /** @param {Draft} draft */
  function drop(draft) {
    remove(keyOf(draft));
    remove(sentKeyOf(draft));
  }
  /** @param {string} key */
  function read(key) {
    const raw = win.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  }
  /**
   * Keeps the newest steps that fit: a full browser gets half as many each try, down to one step a side. When
   * not even that fits, a small marker tells the next load why Undo starts over.
   * @param {string} key @param {Record<string, string>} head @param {History} history
   * @returns {'full' | 'blocked' | undefined} why nothing was kept
   */
  function write(key, head, { undo, redo, fields }) {
    const encode = (entries, n) => entries.slice(-n)
      .map((entry) => ({ ...entry, ops: entry.ops.map(encodeHistoryOp) }));
    const put = (value) => win.sessionStorage.setItem(key, JSON.stringify({ ...head, ...value }));
    for (let n = STORED_STEPS; n >= 1; n = Math.floor(n / 2)) {
      try {
        put({ undo: encode(undo, n), redo: encode(redo, n), fields });
        return;
      } catch (error) {
        remove(key);
        if (!full(error)) return 'blocked';
      }
    }
    try { put({ lost: true }); } catch { remove(key); }
    return 'full';
  }
  /** What was kept for this page: null when nothing was, undefined when it was kept for another version of it.
   * @param {Draft} draft */
  function keptFor(draft) {
    const kept = read(keyOf(draft));
    if (kept && typeof kept.rev !== 'string') throw new Error('Invalid history revision');
    const same = kept?.rev === draft.rev;
    const sent = same ? undefined : read(sentKeyOf(draft));
    // The page opens as it was before the save, so the edit is given up here. If the save arrives after this, it can't
    // be told from someone else's save of the same words, and the page says what it says of theirs.
    if (same || sent?.base === draft.rev) remove(sentKeyOf(draft));
    if (same) return kept;
    // Nothing was kept, or the first edit's save never got to the server: there is nothing to say.
    if (!kept && (!sent || sent.base === draft.rev)) return null;
    if (!sent || !isNext(draft.rev, sent.base) || sent.mark !== markOf(draft)) return undefined;
    // Our own save, stored. From here on these are the steps for its revision, as if the answer had come.
    const { undo, redo, fields, lost } = sent;
    const settled = { undo, redo, fields, lost };
    drop(draft);
    try { win.sessionStorage.setItem(keyOf(draft), JSON.stringify({ rev: draft.rev, ...settled })); }
    catch { /* they work until the next reload */ }
    return settled;
  }
  return {
    /** @param {Draft} draft @returns {{ history?: History, changed?: boolean, lost?: boolean }} */
    load(draft) {
      try {
        const kept = keptFor(draft);
        if (kept === null) return {};
        if (!kept) { drop(draft); return { changed: true }; }
        const { undo, redo, fields, lost } = kept;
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
    /** Keeps the steps for a page the server has answered for.
     * @param {Draft} draft @param {History} history @returns {'full' | 'blocked' | undefined} why nothing was kept */
    save(draft, history) {
      remove(sentKeyOf(draft));
      if (!history.undo.length && !history.redo.length) { drop(draft); return; }
      return write(keyOf(draft), { rev: draft.rev }, history);
    },
    /** Keeps the steps beside a save that is about to be sent on top of `draft`. What is kept for `draft` stays, for a
     * save that never gets there. A browser without room keeps fewer steps, or only what tells our save apart.
     * @param {Draft} draft @param {Content} page what is sent @param {History} history */
    sending(draft, page, history) {
      remove(sentKeyOf(draft));
      if (!history.undo.length && !history.redo.length) return;
      write(sentKeyOf(draft), { base: draft.rev, mark: markOf(page) }, history);
    },
    drop,
  };
}
