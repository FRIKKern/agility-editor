// One local timeline for user gestures and accepted draft revisions. Every argument is read once per call through
// session-read.js, as own data, so no getter, setter, proxy trap or prototype member of the caller's runs twice.

import { createAgentSync } from './agent-sync.js';
import { UNDO_LIMIT } from '../history/labels.js';
import { PERSON } from '../history/stack.js';
import { mergeDraftTraces } from '../history/draft-merge.js';
import { isRecord } from '../model/binding.js';
import { checkIncomingOp, checkIncomingOps } from '../ops/incoming-op.js';
import { OpRefused } from '../ops/place.js';
import { add, applyToDraft, checkDraft, has, named, newSet, refusal, rows } from './session-draft.js';
import { put, sessionReader } from './session-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('./agent-sync.js').Snapshot & { sections: Section[] }} Draft */
/** @typedef {import('./agent-sync.js').Edit & { ifRev?: string }} AgentEdit */
/** @typedef {{ ifRev: string, rev: string }} Write */
/** @typedef {Write & { label?: string }} UserWrite */
/** @typedef {(import('../ops/place.js').ArrangeOp | import('../ops/turn-into.js').TurnIntoOp |
 *   import('../ops/insert-after.js').InsertAfterOp | import('../ops/insert-after.js').RemoveBlockOp |
 *   import('../ops/binding.js').BindField | import('../ops/binding.js').UnbindField) &
 *   { section?: string, ifRev?: string }} UserOp */
/** @typedef {import('../history/trace-merge.js').StampedOp} StampedOp */
/** @typedef {UserWrite & { baseRev: string }} MergeWrite */
/** @typedef {{ actor: string, label: string, editLabel?: string, fields?: string[] }} Attribution */
/** @typedef {{ before: Draft, after: Draft, attribution: Attribution }} Step */

const GLOBAL = globalThis, isArray = GLOBAL.Array.isArray, clone = GLOBAL.structuredClone;

/** Puts `step` last in `list` as an own item, past any planted Array.prototype index.
 * @param {Step[]} list @param {Step} step */
const append = (list, step) => put(list, list.length, step);
/** Takes the last own item off `list`, never one a prototype supplies. @param {Step[]} list */
function takeLast(list) {
  const n = list.length;
  if (n === 0) return undefined;
  const step = list[n - 1];
  list.length = n - 1;
  return step;
}
/** Drops the first item of `list`, moving each own item down one. @param {Step[]} list */
function dropFirst(list) {
  const n = list.length;
  for (let i = 1; i < n; i++) put(list, i - 1, list[i]);
  list.length = n - 1;
}

const stale = () => ({ ok: false, reason: 'stale-revision' });
const accepted = () => ({ ok: true });

/** A fence's own fields: the copy of a record, else a record with none, so no prototype answers a missing field.
 * @param {ReturnType<typeof sessionReader>} reader @param {unknown} value @param {string} code */
function fence(reader, value, code) {
  const copy = reader.read(value);
  if (copy === reader.unread) throw new OpRefused(code, `the ${code} is not plain data`);
  return /** @type {Record<string, unknown>} */ (isRecord(copy) ? copy : { __proto__: null });
}

/**
 * A synchronous session on a page draft. Document fields live on the draft and attachments on its blocks.
 * Writes take the current revision and a fresh revision from the caller. Undo and redo also stamp a fresh
 * revision, while their history rows keep the revision and attribution of the original edit.
 * @param {Draft} initial @param {DocSchema} docSchema
 */
export function createSession(initial, docSchema) {
  const reader = sessionReader();
  let doc = /** @type {Draft} */ (reader.read(initial));
  if (/** @type {unknown} */ (doc) === reader.unread) {
    throw new OpRefused('draft', 'a draft needs a revision and a list of sections');
  }
  const schema = /** @type {DocSchema} */ (reader.read(docSchema));
  const fields = isRecord(schema) ? schema.fields : undefined;
  let fit = /** @type {unknown} */ (schema) !== reader.unread && isRecord(schema) && named(schema.type)
    && isArray(fields);
  for (let i = 0; fit && i < /** @type {unknown[]} */ (fields).length; i++) {
    const field = /** @type {unknown[]} */ (fields)[i];
    fit = isRecord(field) && named(field.name);
  }
  if (!fit) throw new OpRefused('field-schema', 'the session needs a document field schema');
  checkDraft(doc, schema);

  const seen = newSet();
  add(seen, doc._rev);
  /** @type {Step[]} */ const undos = [];
  /** @type {Step[]} */ const redos = [];

  /** @param {unknown} ifRev @param {unknown} rev @returns {rev is string} */
  const canWrite = (ifRev, rev) => ifRev === doc._rev && named(rev) && !has(seen, rev);

  /** @param {Draft} after @param {Attribution} attribution */
  function commit(after, attribution) {
    append(undos, /** @type {Step} */ ({ __proto__: null, before: doc, after, attribution }));
    if (undos.length > UNDO_LIMIT) dropFirst(undos);
    redos.length = 0;
    doc = after;
    add(seen, doc._rev);
    return accepted();
  }

  /** The draft at `rev`: the current one, or one still held by undo or redo. @param {unknown} rev */
  const draftAt = (rev) => {
    if (rev === doc._rev) return doc;
    for (let side = 0; side < 2; side++) {
      const steps = side === 0 ? undos : redos;
      for (let i = 0; i < steps.length; i++) {
        if (steps[i].before._rev === rev) return steps[i].before;
        if (steps[i].after._rev === rev) return steps[i].after;
      }
    }
    return undefined;
  };

  /** @param {'undo' | 'redo'} side @param {Write} write */
  function take(side, write) {
    const reader = sessionReader(), copy = reader.read(write);
    // A fence that cannot be read names no revision.
    if (copy === reader.unread) return stale();
    const { ifRev, rev } = /** @type {Record<string, unknown>} */ (isRecord(copy) ? copy : { __proto__: null });
    if (!canWrite(ifRev, rev)) return stale();
    const from = side === 'undo' ? undos : redos, to = side === 'undo' ? redos : undos;
    const step = takeLast(from);
    if (!step) return { ok: false, reason: side === 'undo' ? 'nothing-to-undo' : 'nothing-to-redo' };
    doc = { __proto__: null, ...(side === 'undo' ? step.before : step.after), _rev: rev };
    append(to, step);
    add(seen, rev);
    return accepted();
  }

  return {
    /** A single op or a batch forms one user gesture. All supplied op fences refer to its starting revision.
     * @param {UserOp | UserOp[]} input @param {UserWrite} write
     */
    applyUserOp(input, write) {
      try {
        const reader = sessionReader();
        const { ifRev, rev, label = 'Edit' } = fence(reader, write, 'write');
        const copy = reader.read(input);
        if (copy === reader.unread) throw new OpRefused('op', 'a user op is plain data');
        checkIncomingOps(copy);
        const ops = /** @type {UserOp[]} */ (isArray(copy) ? copy : [copy]);
        if (!canWrite(ifRev, rev)) return stale();
        for (let i = 0; i < ops.length; i++) {
          const op = /** @type {unknown} */ (ops[i]), opRev = isRecord(op) ? op.ifRev : undefined;
          if (opRev !== undefined && opRev !== ifRev) return stale();
        }
        if (!ops.length || typeof label !== 'string') return { ok: false, reason: 'invalid-op' };
        let next = doc;
        for (let i = 0; i < ops.length; i++) next = applyToDraft(next, schema, ops[i]);
        const by = /** @type {Attribution} */ ({ __proto__: null, actor: PERSON, label });
        return commit({ __proto__: null, ...next, _rev: rev }, by);
      } catch (error) {
        return refusal(error, 'invalid-op');
      }
    },

    /** Record one accepted, non-person draft revision with the same envelope as agent-sync.
     * @param {AgentEdit} input
     */
    applyAgentEdit(input) {
      try {
        const reader = sessionReader(), edit = /** @type {AgentEdit} */ (reader.read(input));
        if (/** @type {unknown} */ (edit) === reader.unread) throw new OpRefused('edit', 'an agent edit is plain data');
        if (!isRecord(edit) || edit.actor === PERSON) return { ok: false, reason: 'invalid-edit' };
        if (!canWrite(edit.prevRev, edit.rev) || (edit.ifRev !== undefined && edit.ifRev !== doc._rev)) return stale();
        // Reuse agent-sync's envelope and before-image validation. Only the session retains history.
        const sync = createAgentSync(doc);
        const result = sync.record(edit);
        if (result.ok === false) return result;
        // agent-sync hands back a structuredClone with ordinary prototypes: copy it again as own data with none.
        const own = sessionReader(), after = /** @type {Draft} */ (own.read(sync.snapshot));
        if (/** @type {unknown} */ (after) === own.unread) throw new OpRefused('edit', 'an agent edit is plain data');
        checkDraft(after, schema);
        const { actor, label, editLabel, fields } = sync.steps()[0];
        return commit(after, /** @type {Attribution} */ ({ __proto__: null, actor, label, editLabel, fields }));
      } catch (error) {
        return refusal(error, 'invalid-edit');
      }
    },

    /** Merges client traces made from the draft at `baseRev` (M6), each a list of stamped user ops. The base with
     * every op folded in stamp order replaces the current draft as one step, so clients that hold the same base and
     * ops reach the same draft in any order. An op that would leave an invalid draft is refused and reported; a
     * write replaced by another client's comes back as a restore op that applies to the merged draft (or null when
     * a later op took its block away).
     * @param {StampedOp[][]} traces @param {MergeWrite} write
     */
    mergeTraces(traces, write) {
      try {
        const reader = sessionReader();
        const { baseRev, ifRev, rev, label = 'Merge' } = fence(reader, write, 'write');
        const read = reader.read(traces);
        if (read === reader.unread) throw new OpRefused('trace', 'the traces are not plain data');
        if (!canWrite(ifRev, rev)) return stale();
        if (typeof label !== 'string') return { ok: false, reason: 'invalid-trace' };
        const base = draftAt(baseRev);
        if (!base) return { ok: false, reason: 'unknown-base' };
        const step = (/** @type {Draft} */ draft, /** @type {unknown} */ op) => {
          checkIncomingOp(op);
          return applyToDraft(draft, schema, /** @type {UserOp} */ (op));
        };
        const merged = mergeDraftTraces(base, /** @type {StampedOp[][]} */ (read), step);
        const after = { __proto__: null, ...merged.doc, _rev: rev };
        checkDraft(after, schema);
        const { applied, rejected, restores } = clone(merged);
        commit(after, /** @type {Attribution} */ ({ __proto__: null, actor: PERSON, label }));
        return { ok: true, applied, rejected, restores };
      } catch (error) {
        return refusal(error, 'invalid-trace');
      }
    },

    undo: (/** @type {Write} */ write) => take('undo', write),
    redo: (/** @type {Write} */ write) => take('redo', write),

    /** Detached draft, field schema, and history attribution, with the next undo and redo first. */
    getSnapshot() {
      return clone({ doc, schema, rev: doc._rev, undo: rows(undos), redo: rows(redos) });
    },
  };
}
