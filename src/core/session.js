// One local timeline for user gestures and accepted draft revisions.

import { createAgentSync } from './agent-sync.js';
import { UNDO_LIMIT } from '../history/labels.js';
import { PERSON } from '../history/stack.js';
import { mergeDraftTraces } from '../history/draft-merge.js';
import { isRecord, validateBindings } from '../model/binding.js';
import { validateSection } from '../model/place.js';
import { applyBindingOp } from '../ops/binding.js';
import { checkIncomingOp, checkIncomingOps } from '../ops/incoming-op.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp, OpRefused } from '../ops/place.js';
import { applyRemoveBlock } from '../ops/remove-block.js';
import { applyTurnInto } from '../ops/turn-into.js';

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

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && Boolean(value.trim());

/** @param {Section} section @param {Draft} doc @param {DocSchema} schema */
function checkSection(section, doc, schema) {
  if (!named(section?.id) || !Array.isArray(section.blocks)
    || [...section.blocks].some((block) => !named(block?.id) || !named(block?.type))) {
    throw new OpRefused('section', 'a section needs an id and a list of named blocks');
  }
  if (new Set(section.blocks.map(({ id }) => id)).size !== section.blocks.length) {
    throw new OpRefused('block', 'block ids must be unique within a section');
  }
  const findings = [...validateSection(section), ...validateBindings(section, doc, schema)];
  if (findings.length) throw new OpRefused(findings[0].code, findings[0].message, findings);
}

/** @param {Draft} doc @param {DocSchema} schema */
function checkDraft(doc, schema) {
  if (!isRecord(doc) || !named(doc._rev) || !Array.isArray(doc.sections)) {
    throw new OpRefused('draft', 'a draft needs a revision and a list of sections');
  }
  const ids = new Set();
  for (const section of doc.sections) {
    checkSection(section, doc, schema);
    if (ids.has(section.id)) throw new OpRefused('section', 'section ids must be unique in a draft');
    ids.add(section.id);
  }
}

/** @param {Draft} doc @param {DocSchema} schema @param {UserOp} op */
function applyToDraft(doc, schema, op) {
  if (!op || typeof op !== 'object' || Array.isArray(op)) throw new OpRefused('op', 'a user op is an object');
  const matches = doc.sections.filter((section) => op.section === undefined
    ? op.op !== 'set-section-variant' && op.op !== 'set-site-styles'
      && section.blocks.some(({ id }) => id === /** @type {{ id?: unknown }} */ (op).id)
    : section.id === op.section);
  if (matches.length !== 1) throw new OpRefused('section', 'the op must identify exactly one section');
  const [before] = matches;
  let section;
  switch (op.op) {
    case 'set-section-variant': case 'set-site-styles': case 'place': case 'pin-frame': case 'relate':
    case 'unrelate': section = applyOp(before, op).section; break;
    case 'insert-after': section = applyInsertAfter(before, op).section; break;
    // The session keeps whole drafts for undo, so a remove may take a block's places and close its rows.
    case 'remove-block': section = applyRemoveBlock(before, op, true).section; break;
    case 'bind-field':
    case 'unbind-field': section = applyBindingOp({ section: before, doc, schema }, op).state.section; break;
    case 'turn-into': section = applyTurnInto(before, op).section; break;
    default: throw new OpRefused('op', 'unknown session op');
  }
  const next = { ...doc, sections: doc.sections.map((entry) => entry === before ? section : entry) };
  checkSection(section, next, schema);
  return next;
}

/** @param {unknown} error @param {'invalid-op' | 'invalid-edit' | 'invalid-trace'} reason */
function refusal(error, reason) {
  if (error instanceof OpRefused) {
    return { ok: false, reason, code: error.code, findings: error.findings };
  }
  if (error instanceof Error && error.name === 'DataCloneError') return { ok: false, reason };
  throw error;
}

/** @param {Step[]} steps */
function rows(steps) {
  return steps.map(({ before, after, attribution }) =>
    ({ prevRev: before._rev, rev: after._rev, ...attribution })).reverse();
}

const stale = () => ({ ok: false, reason: 'stale-revision' });
const accepted = () => ({ ok: true });

/**
 * A synchronous session on a page draft. Document fields live on the draft and attachments on its blocks.
 * Writes take the current revision and a fresh revision from the caller. Undo and redo also stamp a fresh
 * revision, while their history rows keep the revision and attribution of the original edit.
 * @param {Draft} initial @param {DocSchema} docSchema
 */
export function createSession(initial, docSchema) {
  let doc = structuredClone(initial);
  const schema = structuredClone(docSchema);
  if (!isRecord(schema) || !named(schema.type) || !Array.isArray(schema.fields)
    || [...schema.fields].some((field) => !isRecord(field) || !named(field.name))) {
    throw new OpRefused('field-schema', 'the session needs a document field schema');
  }
  checkDraft(doc, schema);

  const seen = new Set([doc._rev]);
  /** @type {Step[]} */ const undos = [];
  /** @type {Step[]} */ const redos = [];

  /** @param {string} ifRev @param {string} rev */
  const canWrite = (ifRev, rev) => ifRev === doc._rev && named(rev) && !seen.has(rev);

  /** @param {Draft} after @param {Attribution} attribution */
  function commit(after, attribution) {
    undos.push({ before: doc, after, attribution });
    if (undos.length > UNDO_LIMIT) undos.shift();
    redos.length = 0;
    doc = after;
    seen.add(doc._rev);
    return accepted();
  }

  /** The draft at `rev`: the current one, or one still held by undo or redo. @param {unknown} rev */
  const draftAt = (rev) => rev === doc._rev ? doc
    : [...undos, ...redos].flatMap(({ before, after }) => [before, after]).find((draft) => draft._rev === rev);

  /** @param {'undo' | 'redo'} side @param {Write} write */
  function take(side, write) {
    const { ifRev, rev } = structuredClone(write) ?? {};
    if (!canWrite(ifRev, rev)) return stale();
    const [from, to] = side === 'undo' ? [undos, redos] : [redos, undos];
    const step = from.pop();
    if (!step) return { ok: false, reason: `nothing-to-${side}` };
    doc = { ...(side === 'undo' ? step.before : step.after), _rev: rev };
    to.push(step);
    seen.add(rev);
    return accepted();
  }

  return {
    /** A single op or a batch forms one user gesture. All supplied op fences refer to its starting revision.
     * @param {UserOp | UserOp[]} input @param {UserWrite} write
     */
    applyUserOp(input, write) {
      try {
        const { ifRev, rev, label = 'Edit' } = structuredClone(write) ?? {};
        checkIncomingOps(input);
        const ops = structuredClone(Array.isArray(input) ? input : [input]);
        if (!canWrite(ifRev, rev) || ops.some((op) => op?.ifRev !== undefined && op.ifRev !== ifRev)) return stale();
        if (!ops.length || typeof label !== 'string') return { ok: false, reason: 'invalid-op' };
        let next = doc;
        for (const op of ops) next = applyToDraft(next, schema, op);
        return commit({ ...next, _rev: rev }, { actor: PERSON, label });
      } catch (error) {
        return refusal(error, 'invalid-op');
      }
    },

    /** Record one accepted, non-person draft revision with the same envelope as agent-sync.
     * @param {AgentEdit} input
     */
    applyAgentEdit(input) {
      try {
        const edit = structuredClone(input);
        if (!isRecord(edit) || edit.actor === PERSON) return { ok: false, reason: 'invalid-edit' };
        if (!canWrite(edit.prevRev, edit.rev) || (edit.ifRev !== undefined && edit.ifRev !== doc._rev)) return stale();
        // Reuse agent-sync's envelope and before-image validation. Only the session retains history.
        const sync = createAgentSync(doc);
        const result = sync.record(edit);
        if (result.ok === false) return result;
        const after = /** @type {Draft} */ (sync.snapshot);
        checkDraft(after, schema);
        const { actor, label, editLabel, fields } = sync.steps()[0];
        return commit(after, { actor, label, editLabel, fields });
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
        const { baseRev, ifRev, rev, label = 'Merge' } = structuredClone(write) ?? {};
        if (!canWrite(ifRev, rev)) return stale();
        if (typeof label !== 'string') return { ok: false, reason: 'invalid-trace' };
        const base = draftAt(baseRev);
        if (!base) return { ok: false, reason: 'unknown-base' };
        const step = (/** @type {Draft} */ draft, /** @type {any} */ op) => {
          checkIncomingOp(op);
          return applyToDraft(draft, schema, op);
        };
        const merged = mergeDraftTraces(base, traces, step);
        const after = { ...merged.doc, _rev: rev };
        checkDraft(after, schema);
        const { applied, rejected, restores } = structuredClone(merged);
        commit(after, { actor: PERSON, label });
        return { ok: true, applied, rejected, restores };
      } catch (error) {
        return refusal(error, 'invalid-trace');
      }
    },

    undo: (/** @type {Write} */ write) => take('undo', write),
    redo: (/** @type {Write} */ write) => take('redo', write),

    /** Detached draft, field schema, and history attribution, with the next undo and redo first. */
    getSnapshot() {
      return structuredClone({ doc, schema, rev: doc._rev, undo: rows(undos), redo: rows(redos) });
    },
  };
}
