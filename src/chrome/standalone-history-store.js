// The Undo and Redo steps a tab keeps through a reload, in session storage, with what they were kept for: the page (its
// address), the revision the server last answered with, and a mark of the content. They are offered only when all three
// are the same. In doubt they are not: no Undo is better than another page's words.
// While a save is on its way, the steps as they will be once it is stored are kept beside them. A reload in between
// never hears the answer, so the next load has to tell this tab's own save from someone else's change. It is ours only
// when the page is exactly what this tab sent and its revision can be the very next one.
// How long: until the next save, which replaces them. A Reset, a Load, a page that turns out to be another one, and an
// editor page opened anew in this tab (not by a reload or Back) throw them out. A tab that is closed takes them along.
import { sha256 } from '../history/checkpoint-store-hash.js';
import { ADDED_TEXT } from '../history/stack.js';
import { fieldIssue } from '../model/doc-fields.js';
import { encodeHistoryOp, decodeHistoryOp } from '../ops/patch-block.js';

export const STORED_STEPS = 50;
const PREFIX = 'agility:standalone-history:v1:';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('../history/stack.js').Entry} Entry */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ undo: Entry[], redo: Entry[], fields: DocField[] }} History */
/** @typedef {{ section: any, sections?: any[], fields?: unknown, values?: unknown }} Content */
/** What is on its way to the server: a page with its steps, or no page for a Reset. `doubt`: the answer to an earlier
 * one never came, so the server may hold that instead.
 * @typedef {{ page?: Content, steps: History, doubt: boolean }} Sent */

// The endpoint stands in for the draft id on the singleton dev service. Each draft slot holds just one revision.
const keyOf = (/** @type {Draft} */ draft) => PREFIX + (draft.id ?? '/api/draft');
const sentKeyOf = (/** @type {Draft} */ draft) => `${keyOf(draft)}:sent`;

const byKey = (_, value) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value);
// Barkpark adds `_type` to a section and its blocks when they are read, also when they were sent without one.
const bare = (/** @type {any} */ { _type, ...rest }) => rest;
const plain = (/** @type {any} */ section) => ({ ...bare(section), blocks: section.blocks.map(bare) });
/** A page's words, layout, fields and values as one short mark, whatever order their keys come in. A copy of the page
 * would say the same, but a page may be 1 MB and session storage holds about 5. @param {Content} page */
const markOf = ({ section, sections = [], fields, values }) => sha256(JSON.stringify(
  { sections: [section, ...sections.slice(1)].map(plain), fields: fields ?? [], values: values ?? {} }, byKey));
const COUNTER = /^\d+$/;
/** Whether `rev` can be the server's first change after `base`. Agility's own server counts; Barkpark's revisions have
 * no order. @param {string} rev @param {unknown} base */
const isNext = (rev, base) => typeof base === 'string' && (COUNTER.test(base) ? rev === String(Number(base) + 1)
  : !COUNTER.test(rev));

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
    return { label, actor, text, before, after, ops: ops.map(decodeHistoryOp),
      ...(entry.addedText === true && { of: ADDED_TEXT }) };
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
  /** Lets go of what is kept for every page. */
  function clear() {
    try { for (const key of Object.keys(win.sessionStorage)) if (key.startsWith(PREFIX)) remove(key); }
    catch { /* storage can be disabled */ }
  }
  /** Whether the page was opened anew: whoever does that needn't be the one who wrote here before. A browser that
   * doesn't say how it came here counts as a reload. */
  function isVisit() {
    const [came] = /** @type {any[]} */ (win.performance?.getEntriesByType?.('navigation') ?? []);
    return Boolean(came) && !['reload', 'back_forward'].includes(came.type);
  }
  /** @param {string} key */
  function read(key) {
    const raw = win.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  }
  /**
   * Keeps the newest steps that fit: a full browser gets half as many each try, down to one step a side. When
   * not even that fits, a small marker tells the next load why Undo starts over.
   * @param {string} key @param {Record<string, unknown>} head what the marker says too
   * @param {History & { mark?: string }} history
   * @returns {'full' | 'blocked' | undefined} why nothing was kept
   */
  function write(key, head, { undo, redo, ...rest }) {
    const encode = (entries, n) => entries.slice(-n)
      .map(({ of, ...entry }) => ({ ...entry, ops: entry.ops.map(encodeHistoryOp),
        ...(of === ADDED_TEXT && { addedText: true }) }));
    const put = (value) => win.sessionStorage.setItem(key, JSON.stringify({ ...head, ...value }));
    for (let n = STORED_STEPS; n >= 1; n = Math.floor(n / 2)) {
      try {
        put({ undo: encode(undo, n), redo: encode(redo, n), ...rest });
        return;
      } catch (error) {
        remove(key);
        if (!full(error)) return 'blocked';
      }
    }
    try { put({ lost: true }); } catch { remove(key); }
    return 'full';
  }
  /** What was kept for this page: null when nothing was, or when the page is what this tab made of it and has no steps;
   * undefined when it was kept for another version of it, or another page.
   * @param {Draft} draft */
  function keptFor(draft) {
    const kept = read(keyOf(draft)), sent = read(sentKeyOf(draft));
    if (kept && typeof kept.rev !== 'string') throw new Error('Invalid history revision');
    // The page opens as it was before the save, so the edit is given up here. If the save arrives after this, it can't
    // be told from someone else's save of the same words, and the page says what it says of theirs.
    if (kept?.rev === draft.rev || sent?.base === draft.rev) {
      remove(sentKeyOf(draft));
      if (!kept || kept.lost || kept.mark === markOf(draft)) return kept ?? null;
      return kept.mark ? undefined : null; // An older editor kept no mark: it can't be told what the steps are for.
    }
    const next = isNext(draft.rev, sent?.base);
    if (next && sent.mark && sent.mark === markOf(draft)) {
      // Our own save, stored. From here on these are the steps for its revision, as if the answer had come.
      const { undo, redo, fields, lost, mark } = sent;
      if (!lost && !undo.length && !redo.length) return null; // An Undo reset takes no steps along.
      const settled = { undo, redo, fields, lost, mark };
      drop(draft);
      try { win.sessionStorage.setItem(keyOf(draft), JSON.stringify({ rev: draft.rev, ...settled })); }
      catch { /* they work until the next reload */ }
      return settled;
    }
    // No steps were kept, or this tab reset the page itself, or it can't be told whose version this is.
    return !kept || sent?.doubt || (next && sent.start && draft.start) ? null : undefined;
  }
  // Before the page is read: that may fail, and the reload after it is no visit.
  if (isVisit()) clear();
  return {
    /** @param {Draft} draft @returns {{ history?: History, changed?: boolean, lost?: boolean }} */
    load(draft) {
      try {
        const kept = keptFor(draft);
        if (kept === null) { drop(draft); return {}; }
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
      return write(keyOf(draft), { rev: draft.rev }, { mark: markOf(draft), ...history });
    },
    /** Keeps the steps beside a save that is about to be sent on top of `draft`. What is kept for `draft` stays, for a
     * save that never gets there. A browser without room keeps fewer steps, or only what tells our save apart. Of a
     * Reset only that it is one is kept.
     * @param {Draft} draft @param {Sent} sent */
    sending(draft, { page, steps, doubt }) {
      remove(sentKeyOf(draft));
      const head = { base: draft.rev, ...(doubt && { doubt }) };
      if (!page) {
        try { win.sessionStorage.setItem(sentKeyOf(draft), JSON.stringify({ ...head, start: true })); }
        catch { /* a reload may then say that the page was changed */ }
      } else {
        write(sentKeyOf(draft), { ...head, mark: markOf({ ...page, sections: draft.sections }) }, steps);
      }
    },
    /** `draft` is on the server, and what is kept is now for that, or for nothing.
     * @param {Draft} draft @returns {boolean} whether it is for that */
    settle(draft) {
      try { if (keptFor(draft)) return true; } catch { /* it can't be read */ }
      drop(draft);
      return false;
    },
    /** What was sent on top of `draft` was refused: its steps are not kept. @param {Draft} draft */
    refused(draft) { remove(sentKeyOf(draft)); },
    drop,
  };
}
