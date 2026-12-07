import { fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { HistoryError, PERSON } from './stack.js';

/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/binding.js').BindingSection & { id: string, [key: string]: unknown }} Section */
/** @typedef {{ sections: Section[], doc: Data, schema: import('../model/binding.js').DocSchema }} Canonical */
/** @typedef {{ canonical: Canonical, taste: Record<Surface, Data | null> }} State */
/** @typedef {{ ifRev: string, rev: string }} Write */
/** @typedef {Write & { label?: string, actor?: string }} EditWrite */
/** @typedef {{ kind: 'canonical', canonical: Canonical } |
 *   { kind: 'taste', surface: Surface, taste: Data | null }} Edit */
/** @typedef {{ surfaces: Surface[], bindings: string[] }} Invalidation */
/** @typedef {{ kind: 'edit', label: string, actor: string, edits: Edit[] } |
 *   { kind: 'undo' | 'redo', editRev: string }} Entry */
/** @typedef {State & { rev: string, prevRev: string | null, entry: Entry | null, invalidated: Invalidation }} Point */
/** @typedef {{ before: Point, after: Point }} Step */

/** @type {readonly Surface[]} */
const SURFACES = ['web', 'email', 'tui'];
const named = (value) => typeof value === 'string' && Boolean(value.trim());

/** @param {unknown} value @param {string} path */
function snapshot(value, path) {
  return copyData(value, path, (at, message) => { throw new HistoryError(`${at}: ${message}`); });
}

/** @param {Canonical} value @returns {Canonical} */
function checkedCanonical(value) {
  if (!isDataRecord(value) || Object.keys(value).length !== 3 || !Array.isArray(value.sections)
    || !isDataRecord(value.doc) || !isDataRecord(value.schema) || !Array.isArray(value.schema.fields)
    || value.sections.some((section) => !named(section?.id) || !Array.isArray(section.blocks))
    || value.schema.fields.some((field) => !fieldPath(field?.name))) {
    throw new HistoryError('canonical data needs sections, field values and a field schema');
  }
  return value;
}

/** @param {unknown} a @param {unknown} b @returns {boolean} */
function sameData(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, index) => sameData(value, b[index]));
  if (!isDataRecord(a) || !isDataRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key]));
}

/** @param {Section[]} sections */
function attachments(sections) {
  /** @type {Map<string, string[]>} */
  const index = new Map();
  function add(field, path, binding) {
    if (!fieldPath(field)) return;
    if (!index.has(field)) index.set(field, []);
    index.get(field).push(JSON.stringify([path, binding]));
  }
  function walk(value, path) {
    if (Array.isArray(value)) {
      value.forEach((child, i) => walk(child, [...path, i]));
    } else if (isDataRecord(value)) {
      const { binding, intent, type } = value;
      if (isDataRecord(binding)) add(binding.field, [...path, 'binding'], [type, binding]);
      if (isDataRecord(intent) && Array.isArray(intent.boundFieldRefs)) {
        for (const field of new Set(intent.boundFieldRefs)) add(field, [...path, 'intent'], [type]);
      }
      for (const [key, child] of Object.entries(value)) {
        if (key === 'blocks' && Array.isArray(child)) {
          child.forEach((block, i) => walk(block, [...path, key, named(block?.id) ? block.id : i]));
        } else if (key !== 'binding' && key !== 'intent') {
          walk(child, [...path, key]);
        }
      }
    }
  }
  for (const section of sections) walk(section, [section.id]);
  for (const sites of index.values()) sites.sort();
  return index;
}

/** @param {Data} doc @param {string} field */
function fieldValue(doc, field) {
  return fieldPath(field).reduce((value, key) =>
    isDataRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined, /** @type {unknown} */ (doc));
}

/** @param {Canonical} before @param {Canonical} after @returns {string[]} */
function changedBindings(before, after) {
  const prior = attachments(before.sections), next = attachments(after.sections);
  const priorFields = new Map(before.schema.fields.map((field) => [field.name, field]));
  const nextFields = new Map(after.schema.fields.map((field) => [field.name, field]));
  return [...new Set([...prior.keys(), ...next.keys()])].sort().filter((field) =>
    !sameData(prior.get(field), next.get(field)) || !sameData(priorFields.get(field), nextFields.get(field)) ||
    !sameData(fieldValue(before.doc, field), fieldValue(after.doc, field))).map((field) => `doc.${field}`);
}

/** @param {State} before @param {State} after @returns {Invalidation} */
function invalidation(before, after) {
  if (!sameData(before.canonical, after.canonical)) {
    return { surfaces: [...SURFACES], bindings: changedBindings(before.canonical, after.canonical) };
  }
  const surfaces = SURFACES.filter((surface) => !sameData(before.taste[surface], after.taste[surface]));
  return { surfaces, bindings: [] };
}

/** Check that a rollback preserved canonical data and both sibling overlays. Compare detached points by value.
 * @param {State} before @param {State} after @param {Surface} surface
 * @returns {{ ok: boolean, findings: import('../model/types.js').Finding[] }}
 */
export function verifyTasteRollback(before, after, surface) {
  if (!SURFACES.includes(surface)) throw new HistoryError('unknown Tier-1 surface');
  const findings = [];
  const add = (path) => findings.push({ code: 'taste-rollback', path, message: 'rollback changed protected data' });
  for (const key of ['sections', 'doc', 'schema']) {
    if (!sameData(before.canonical[key], after.canonical[key])) add(`canonical.${key}`);
  }
  for (const sibling of SURFACES) {
    if (sibling !== surface && !sameData(before.taste[sibling], after.taste[sibling])) add(`taste.${sibling}`);
  }
  return { ok: findings.length === 0, findings };
}

/** @param {State} state @param {Edit} edit @returns {State} */
function applyEdit(state, edit) {
  if (edit?.kind === 'canonical' && Object.keys(edit).length === 2) {
    return { ...state, canonical: checkedCanonical(edit.canonical) };
  }
  if (edit?.kind === 'taste' && Object.keys(edit).length === 3 && SURFACES.includes(edit.surface)
    && (edit.taste === null || isDataRecord(edit.taste))) {
    return { ...state, taste: { ...state.taste, [edit.surface]: edit.taste } };
  }
  throw new HistoryError('expected a canonical edit or one Tier-1 taste overlay');
}

/**
 * Replay accepted JSON model snapshots and per-surface presentation overlays. A null overlay uses the safe
 * checkpoint. Canonical data is shared by all projections. Binding invalidations name sorted, unique doc paths
 * whose value, schema entry or attachments changed. A batch publishes only its net invalidation and is one step.
 * Every successful write uses a fresh revision, including undo and redo. A new edit clears redo while earlier
 * points remain addressable by revision. All returned points are detached copies.
 * @param {string} rev @param {Canonical} initial
 */
export function createSurfaceReplay(rev, initial) {
  if (!named(rev)) throw new HistoryError('the starting point needs a revision');
  /** @type {Point} */ let current = {
    rev, prevRev: null, entry: null, canonical: checkedCanonical(snapshot(initial, 'canonical')),
    taste: { web: null, email: null, tui: null }, invalidated: { surfaces: [], bindings: [] },
  };
  const points = new Map([[rev, current]]);
  /** @type {Step[]} */ const undos = [];
  /** @type {Step[]} */ const redos = [];

  /** @param {Write} write */
  function checkWrite(write) {
    const { ifRev, rev } = write ?? {};
    if (ifRev !== current.rev || !named(rev) || points.has(rev)) {
      throw new HistoryError('stale revision or revision already in use');
    }
    return rev;
  }

  /** @param {string} rev @param {State} state @param {Entry} entry */
  function publish(rev, state, entry) {
    const { canonical, taste } = state;
    current = { canonical, taste, rev, prevRev: current.rev, entry, invalidated: invalidation(current, state) };
    points.set(rev, current);
    return current;
  }

  /** Record one canonical edit, one taste edit, or a transaction of both. @param {Edit | Edit[]} input
   * @param {EditWrite} write */
  function record(input, write) {
    const rev = checkWrite(write);
    const { actor = PERSON, label = 'Edit' } = write;
    if (!named(actor) || typeof label !== 'string') throw new HistoryError('an edit needs an actor and a string label');
    /** @type {Edit[]} */ const edits = snapshot(Array.isArray(input) ? input : [input], 'edits');
    if (!edits.length) throw new HistoryError('a transaction needs an edit');
    const before = current;
    const after = publish(rev, edits.reduce(applyEdit, before), { kind: 'edit', actor, label, edits });
    undos.push({ before, after });
    redos.length = 0;
    return structuredClone(after);
  }

  /** @param {'undo' | 'redo'} side @param {Write} write */
  function take(side, write) {
    const rev = checkWrite(write);
    const [from, to] = side === 'undo' ? [undos, redos] : [redos, undos];
    const step = from.at(-1);
    if (!step) return null;
    const state = side === 'undo' ? step.before : step.after;
    const point = publish(rev, state, { kind: side, editRev: step.after.rev });
    from.pop();
    to.push(step);
    return structuredClone(point);
  }

  return {
    record,
    /** Read a historical point without moving the live cursor, or null for an unknown revision. */
    replay(rev = current.rev) { return points.has(rev) ? structuredClone(points.get(rev)) : null; },
    undo: (/** @type {Write} */ write) => take('undo', write),
    redo: (/** @type {Write} */ write) => take('redo', write),
    /** Restore just the target overlay from a checkpoint, even after subsequent canonical edits.
     * @param {Surface} surface @param {string} targetRev @param {EditWrite} write
     */
    rollbackTaste(surface, targetRev, write) {
      if (!SURFACES.includes(surface)) throw new HistoryError('unknown Tier-1 surface');
      const point = points.get(targetRev);
      if (!point) throw new HistoryError('unknown checkpoint revision');
      return record({ kind: 'taste', surface, taste: point.taste[surface] }, write);
    },
  };
}
