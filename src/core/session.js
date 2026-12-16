// One local timeline for user gestures and accepted draft revisions.

import { createAgentSync } from './agent-sync.js';
import { UNDO_LIMIT } from '../history/labels.js';
import { PERSON } from '../history/stack.js';
import { isRecord, validateBindings } from '../model/binding.js';
import { validateSection } from '../model/place.js';
import { applyBindingOp } from '../ops/binding.js';
import { checkIncomingOps } from '../ops/incoming-op.js';
import { applyOp, OpRefused } from '../ops/place.js';
import { applyTurnInto } from '../ops/turn-into.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('./agent-sync.js').Snapshot & { sections: Section[] }} Draft */
/** @typedef {import('./agent-sync.js').Edit & { ifRev?: string }} AgentEdit */
/** @typedef {{ ifRev: string, rev: string }} Write */
/** @typedef {Write & { label?: string }} UserWrite */
/** @typedef {(import('../ops/place.js').PlaceOp | import('../ops/turn-into.js').TurnIntoOp |
 *   import('../ops/place.js').SectionVariantOp | import('../ops/place.js').SiteStylesOp |
 *   import('../ops/binding.js').BindField | import('../ops/binding.js').UnbindField) &
 *   { section?: string, ifRev?: string }} UserOp */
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
    ? op.op !== 'set-section-variant' && op.op !== 'set-site-styles' && section.blocks.some(({ id }) => id === op.id)
    : section.id === op.section);
  if (matches.length !== 1) throw new OpRefused('section', 'the op must identify exactly one section');
  const [before] = matches;
  let section;
  switch (op.op) {
    case 'set-section-variant':
    case 'set-site-styles':
    case 'place': section = applyOp(before, op).section; break;
    case 'bind-field':
    case 'unbind-field': section = applyBindingOp({ section: before, doc, schema }, op).state.section; break;
    case 'turn-into': section = applyTurnInto(before, op).section; break;
    default: throw new OpRefused('op', 'unknown session op');
  }
  const next = { ...doc, sections: doc.sections.map((entry) => entry === before ? section : entry) };
  checkSection(section, next, schema);
  return next;
}

/** @param {unknown} error @param {'invalid-op' | 'invalid-edit'} reason */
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

    undo: (/** @type {Write} */ write) => take('undo', write),
    redo: (/** @type {Write} */ write) => take('redo', write),

    /** Detached draft, field schema, and history attribution, with the next undo and redo first. */
    getSnapshot() {
      return structuredClone({ doc, schema, rev: doc._rev, undo: rows(undos), redo: rows(redos) });
    },
  };
}
