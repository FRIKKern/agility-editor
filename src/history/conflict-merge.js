import { fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';
import { PERSON } from './stack.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ block: Data, doc: Data, surfaces: Data }} Payload */
/** @typedef {Payload & { rev: string, actor: string, checkpointId: string, prevRev?: string | null }} Revision */
/** @typedef {{ checkpointId: string, baseRev: string, leftRev: string, rightRev: string,
 *   leftActor: string, rightActor: string }} Lineage */
/** @typedef {'keep-left' | 'keep-right' | 'prefer-human' | 'restore-base'} Choice */
/** @typedef {Readonly<{ id: string, path: readonly string[], kind: 'property' | 'binding' | 'surface',
 *   humanAgent: boolean, base?: unknown, left?: unknown, right?: unknown }>} Conflict */
/** @typedef {Readonly<{ lineage: Readonly<Lineage>, conflicts: readonly Conflict[] } & (
 *   { ok: true, merged: Readonly<Payload> } | { ok: false, merged: null })>} Result */

/** @type {WeakMap<Result, Payload>} */
const pending = new WeakMap();

/** @param {string} path @param {string} message @returns {never} */
function refuse(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

/** @param {unknown} record @param {string} key @returns {unknown} */
function own(record, key) {
  if (record === null || typeof record !== 'object') return;
  const slot = Object.getOwnPropertyDescriptor(record, key);
  return slot && Object.hasOwn(slot, 'value') ? slot.value : undefined;
}

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

/** @param {unknown} a @param {unknown} b @returns {boolean} */
function equal(a, b) {
  if (a === b) return true;
  if (!(Array.isArray(a) && Array.isArray(b)) && !(isDataRecord(a) && isDataRecord(b))) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) &&
    equal(own(a, key), own(b, key)));
}

/** @param {unknown} value */
function freeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}

/** @param {unknown} value @param {string} path @returns {Data} */
function surfaceMap(value, path) {
  if (value === undefined) return {};
  if (!isDataRecord(value)) refuse(path, 'expected a surface map');
  const surfaces = new Map();
  for (const [key, entry] of Object.entries(value)) {
    const id = normalizeSurfaceId(key);
    if (surfaces.has(id) && !equal(surfaces.get(id), entry)) refuse(path, 'email aliases disagree');
    surfaces.set(id, entry);
  }
  return Object.fromEntries(surfaces);
}

/** @param {unknown} value @param {string} path @returns {Revision} */
function revision(value, path) {
  // copyData rejects custom prototypes and accessor, hidden, cyclic or non-JSON data before merging.
  const data = copyData(value, path, refuse);
  if (!isDataRecord(data)) refuse(path, 'expected a revision record');
  const rev = own(data, 'rev'), actor = own(data, 'actor'), checkpointId = own(data, 'checkpointId');
  const prevRev = own(data, 'prevRev'), block = own(data, 'block'), doc = own(data, 'doc');
  if (!named(rev) || !named(actor) || !named(checkpointId) || (prevRev != null && !named(prevRev)))
    refuse(path, 'expected a revision, actor and Stage 1 checkpoint id');
  if (!isDataRecord(block) || !named(own(block, 'id')) || !named(own(block, 'type')) || !isDataRecord(doc))
    refuse(path, 'expected an identified Universal Block and a doc field record');
  const binding = own(block, 'binding');
  if (binding !== undefined && (!isDataRecord(binding) || !fieldPath(own(binding, 'field'))))
    refuse(`${path}.block.binding`, 'expected a binding with a safe field path');
  const surfaces = surfaceMap(own(data, 'surfaces'), `${path}.surfaces`);
  return { rev, actor, checkpointId, block, doc, surfaces,
    prevRev: /** @type {string | null | undefined} */ (prevRev) };
}

/** @param {Revision} base @param {Revision} left @param {Revision} right */
function lineageOf(base, left, right) {
  for (const tip of [left, right]) {
    if (tip.checkpointId !== base.checkpointId) refuse('checkpointId', 'the Stage 1 checkpoint changed');
    if (own(tip.block, 'id') !== own(base.block, 'id')) refuse('block.id', 'the block identity changed');
    if (tip.rev !== base.rev && tip.prevRev !== base.rev) refuse('prevRev', 'expected a branch of the base revision');
  }
  const seen = new Map();
  for (const point of [base, left, right]) {
    if (seen.has(point.rev) && !equal(seen.get(point.rev), point))
      refuse('rev', 'different data for the same revision');
    seen.set(point.rev, point);
  }
  return Object.freeze({ checkpointId: base.checkpointId, baseRev: base.rev, leftRev: left.rev,
    rightRev: right.rev, leftActor: left.actor, rightActor: right.actor });
}

/** @param {Lineage} lineage @returns {'left' | 'right' | undefined} */
function humanSide({ leftActor, rightActor }) {
  const left = leftActor === PERSON, right = rightActor === PERSON;
  if (left !== right) return left ? 'left' : 'right';
}

/** @param {Lineage} lineage @param {Conflict[]} conflicts @param {Payload} payload @returns {Result} */
function finish(lineage, conflicts, payload) {
  /** @type {Result} */ const result = conflicts.length
    ? { ok: false, merged: null, conflicts, lineage }
    : { ok: true, merged: payload, conflicts, lineage };
  freeze(result);
  if (!result.ok) pending.set(result, payload);
  return result;
}

/** @param {unknown} names @param {Revision[]} revisions */
function atomicFields(names, revisions) {
  const list = copyData(names, 'fieldPaths', refuse);
  if (!Array.isArray(list) || !list.every((name) => fieldPath(name)))
    refuse('fieldPaths', 'expected a list of safe field paths');
  const fields = new Set(/** @type {string[]} */ (list));
  for (const { block } of revisions) {
    const direct = own(own(block, 'binding'), 'field');
    if (typeof direct === 'string') fields.add(direct);
    const refs = own(own(block, 'intent'), 'boundFieldRefs');
    if (Array.isArray(refs)) for (const ref of refs) if (fieldPath(ref)) fields.add(ref);
  }
  return fields;
}

/** A concurrent edit to the old or new target can change what a rebind shows.
 * @param {Revision} base @param {Revision} changed @param {unknown} before @param {unknown} after
 */
function editsBindingTarget(base, changed, before, after) {
  for (const binding of [before, after]) {
    const path = fieldPath(own(binding, 'field'));
    if (path && !equal(path.reduce(own, base.doc), path.reduce(own, changed.doc))) return true;
  }
  return false;
}

/**
 * Merge snapshots of one block, nested document field values and optional Tier-1 surface overlays.
 * The caller supplies an established Stage 1 checkpoint id and revisions with `rev`, `actor`, and `checkpointId`.
 * Each tip is the base itself or has `prevRev` equal to the base's `rev`. History's `person` actor is human.
 * Block properties, bindings, arrays and each surface overlay are atomic. Document records merge by nested path.
 * Pass schema field names as `fieldPaths` to keep object-valued fields atomic. Block binding paths are inferred.
 * A binding change also conflicts with a concurrent value edit at its old or new target.
 * An unresolved merge has no publishable payload. Missing conflict slots denote deletion.
 * @param {unknown} baseInput @param {unknown} leftInput @param {unknown} rightInput
 * @param {readonly string[]} [fieldPaths] @returns {Result}
 */
export function mergeBlockRevisions(baseInput, leftInput, rightInput, fieldPaths = []) {
  const base = revision(baseInput, 'base'), left = revision(leftInput, 'left'), right = revision(rightInput, 'right');
  const lineage = lineageOf(base, left, right);
  const fields = atomicFields(fieldPaths, [base, left, right]);
  const humanAgent = humanSide(lineage) !== undefined;
  /** @type {Conflict[]} */ const conflicts = [];

  /** @param {string[]} path @param {Data} a @param {Data} b @param {Data} c @returns {Data} */
  function record(path, a, b, c) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(c)])].sort();
    const entries = keys.map((key) => [key, merge([...path, key], own(a, key), own(b, key), own(c, key))]);
    return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
  }

  /** @param {string[]} path @param {unknown} a @param {unknown} b @param {unknown} c @returns {unknown} */
  function merge(path, a, b, c) {
    if (equal(b, c)) return b;
    const binding = path[0] === 'block' && path[1] === 'binding';
    if (equal(a, c) && !(binding && editsBindingTarget(base, right, a, b))) return b;
    if (equal(a, b) && !(binding && editsBindingTarget(base, left, a, c))) return c;
    const prior = a === undefined ? {} : a;
    if (path[0] === 'doc' && !fields.has(path.slice(1).join('.')) &&
        isDataRecord(prior) && isDataRecord(b) && isDataRecord(c)) return record(path, prior, b, c);

    const kind = path[0] === 'surfaces' ? 'surface' : binding ? 'binding' : 'property';
    const id = '/' + path.map((key) => key.replaceAll('~', '~0').replaceAll('/', '~1')).join('/');
    conflicts.push({ id, path, kind, humanAgent, ...(a !== undefined && { base: a }),
      ...(b !== undefined && { left: b }), ...(c !== undefined && { right: c }) });
    return a;
  }

  return finish(lineage, conflicts, {
    block: record(['block'], base.block, left.block, right.block),
    doc: record(['doc'], base.doc, left.doc, right.doc),
    surfaces: record(['surfaces'], base.surfaces, left.surfaces, right.surfaces),
  });
}

/** Return deterministic conflicts with values from the common base and both tips.
 * @param {unknown} base @param {unknown} left @param {unknown} right @param {readonly string[]} [fieldPaths]
 */
export function classifyMergeConflicts(base, left, right, fieldPaths) {
  return mergeBlockRevisions(base, left, right, fieldPaths).conflicts;
}

/** @param {Data} record @param {readonly string[]} path @param {unknown} value @returns {Data} */
function replace(record, [key, ...tail], value) {
  const next = tail.length ? replace(/** @type {Data} */ (own(record, key)), tail, value) : value;
  const entries = new Map(Object.entries(record));
  if (next === undefined) entries.delete(key);
  else entries.set(key, next);
  return Object.fromEntries([...entries.keys()].sort().map((name) => [name, entries.get(name)]));
}

/** Apply one explicit choice against the original in-memory merge result or its successor.
 * @param {Result} result @param {string} id @param {Choice} choice @returns {Result}
 */
export function resolveConflictChoice(result, id, choice) {
  const payload = pending.get(result);
  if (!payload) refuse('result', 'expected an unresolved merge from this module');
  const conflict = result.conflicts.find((entry) => entry.id === id);
  if (!conflict) refuse('id', 'expected a pending conflict id');

  let side;
  switch (choice) {
    case 'keep-left': side = 'left'; break;
    case 'keep-right': side = 'right'; break;
    case 'restore-base': side = 'base'; break;
    case 'prefer-human':
      side = humanSide(result.lineage);
      if (side) break;
      refuse('choice', 'prefer-human needs exactly one human tip');
    default: refuse('choice', 'unknown conflict choice');
  }
  const next = /** @type {Payload} */ (replace(payload, conflict.path, own(conflict, side)));
  return finish(result.lineage, result.conflicts.filter((entry) => entry !== conflict), next);
}
