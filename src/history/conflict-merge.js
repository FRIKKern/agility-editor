// A three-way merge of one block's revisions. Each call reads its caller's revisions and field paths once, through
// one reader (conflict-merge-read.js), into detached JSON copies; everything after works on those copies with
// built-ins taken at load (conflict-merge-parts.js), so a replaced prototype member or iterator decides nothing.
import { fieldPath } from '../model/binding.js';
import { sortStrings } from './conflict-merge-read.js';
import { add, append, apply, child, deepFreeze, equal, has, isList, isRecordCopy, joined, keysOf, own, pointer, put,
  refuse, stringSet } from './conflict-merge-parts.js';
import { copier, revision } from './conflict-merge-revision.js';
import { PERSON } from './stack.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ block: Data, doc: Data, surfaces: Data }} Payload */
/** @typedef {import('./conflict-merge-revision.js').Revision} Revision */
/** @typedef {{ checkpointId: string, baseRev: string, leftRev: string, rightRev: string,
 *   leftActor: string, rightActor: string }} Lineage */
/** @typedef {'keep-left' | 'keep-right' | 'prefer-human' | 'restore-base'} Choice */
/** @typedef {Readonly<{ id: string, path: readonly string[], kind: 'property' | 'binding' | 'surface',
 *   humanAgent: boolean, base?: unknown, left?: unknown, right?: unknown }>} Conflict */
/** @typedef {Readonly<{ lineage: Readonly<Lineage>, conflicts: readonly Conflict[] } & (
 *   { ok: true, merged: Readonly<Payload> } | { ok: false, merged: null })>} Result */
/** @typedef {import('./conflict-merge-revision.js').Copy} Copy */

const OBJECT = globalThis.Object, freeze = OBJECT.freeze, SavedWeakMap = globalThis.WeakMap;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
/** @type {WeakMap<Result, Payload>} */
const pending = new SavedWeakMap();

/** @param {Revision} base @param {Revision} left @param {Revision} right */
function lineageOf(base, left, right) {
  const tips = [left, right], points = [base, left, right];
  for (let i = 0; i < tips.length; i++) {
    const tip = tips[i];
    if (tip.checkpointId !== base.checkpointId) refuse('checkpointId', 'the Stage 1 checkpoint changed');
    if (own(tip.block, 'id') !== own(base.block, 'id')) refuse('block.id', 'the block identity changed');
    if (tip.rev !== base.rev && tip.prevRev !== base.rev) refuse('prevRev', 'expected a branch of the base revision');
  }
  /** @type {Record<string, Revision>} */ const seen = { __proto__: null };
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    if (has(seen, point.rev) && !equal(seen[point.rev], point)) refuse('rev', 'different data for the same revision');
    put(seen, point.rev, point);
  }
  return freeze({ checkpointId: base.checkpointId, baseRev: base.rev, leftRev: left.rev,
    rightRev: right.rev, leftActor: left.actor, rightActor: right.actor });
}

/** @param {Lineage} lineage @returns {'left' | 'right' | undefined} */
function humanSide(lineage) {
  const left = lineage.leftActor === PERSON, right = lineage.rightActor === PERSON;
  if (left !== right) return left ? 'left' : 'right';
}

/** @param {Lineage} lineage @param {Conflict[]} conflicts @param {Payload} payload @returns {Result} */
function finish(lineage, conflicts, payload) {
  /** @type {Result} */ const result = conflicts.length
    ? { ok: false, merged: null, conflicts, lineage }
    : { ok: true, merged: payload, conflicts, lineage };
  deepFreeze(result);
  if (!result.ok) apply(weakSet, pending, [result, payload]);
  return result;
}

/** @param {Copy} copy @param {unknown} names @param {Revision[]} revisions */
function atomicFields(copy, names, revisions) {
  const list = copy(names, 'fieldPaths');
  if (!isList(list)) refuse('fieldPaths', 'expected a list of safe field paths');
  const fields = stringSet();
  for (let i = 0; i < list.length; i++) {
    if (!fieldPath(list[i])) refuse('fieldPaths', 'expected a list of safe field paths');
  }
  for (let i = 0; i < list.length; i++) add(fields, /** @type {string} */ (list[i]));
  for (let i = 0; i < revisions.length; i++) {
    const block = revisions[i].block;
    const direct = own(own(block, 'binding'), 'field');
    if (typeof direct === 'string') add(fields, direct);
    const refs = own(own(block, 'intent'), 'boundFieldRefs');
    if (!isList(refs)) continue;
    for (let j = 0; j < refs.length; j++) if (fieldPath(refs[j])) add(fields, /** @type {string} */ (refs[j]));
  }
  return fields;
}

/** The value at `path` in a copy. @param {unknown} record @param {string[]} path */
function at(record, path) {
  let value = record;
  for (let i = 0; i < path.length; i++) value = own(value, path[i]);
  return value;
}

/** A concurrent edit to the old or new target can change what a rebind shows.
 * @param {Revision} base @param {Revision} changed @param {unknown} before @param {unknown} after
 */
function editsBindingTarget(base, changed, before, after) {
  const bindings = [before, after];
  for (let i = 0; i < bindings.length; i++) {
    const path = fieldPath(own(bindings[i], 'field'));
    if (path && !equal(at(base.doc, path), at(changed.doc, path))) return true;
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
 * Every input is read once, by one reader with one budget for the call.
 * @param {unknown} baseInput @param {unknown} leftInput @param {unknown} rightInput
 * @param {readonly string[]} [fieldPaths] @returns {Result}
 */
export function mergeBlockRevisions(baseInput, leftInput, rightInput, fieldPaths = []) {
  const copy = copier();
  const base = revision(copy, baseInput, 'base'), left = revision(copy, leftInput, 'left');
  const right = revision(copy, rightInput, 'right');
  const lineage = lineageOf(base, left, right);
  const fields = atomicFields(copy, fieldPaths, [base, left, right]);
  const humanAgent = humanSide(lineage) !== undefined;
  /** @type {Conflict[]} */ const conflicts = [];

  /** @param {string[]} path @param {Data} a @param {Data} b @param {Data} c @returns {Data} */
  function record(path, a, b, c) {
    const union = stringSet(), sides = [a, b, c];
    /** @type {string[]} */ const keys = [];
    for (let s = 0; s < sides.length; s++) {
      const names = keysOf(sides[s]);
      for (let i = 0; i < names.length; i++) {
        if (has(union, names[i])) continue;
        add(union, names[i]);
        append(keys, names[i]);
      }
    }
    const order = sortStrings(keys);
    /** @type {Data} */ const out = {};
    for (let i = 0; i < order.length; i++) {
      const key = order[i], value = merge(child(path, key), own(a, key), own(b, key), own(c, key));
      if (value !== undefined) put(out, key, value);
    }
    return out;
  }

  /** @param {string[]} path @param {unknown} a @param {unknown} b @param {unknown} c @returns {unknown} */
  function merge(path, a, b, c) {
    if (equal(b, c)) return b;
    const binding = path[0] === 'block' && path[1] === 'binding';
    if (equal(a, c) && !(binding && editsBindingTarget(base, right, a, b))) return b;
    if (equal(a, b) && !(binding && editsBindingTarget(base, left, a, c))) return c;
    const prior = a === undefined ? {} : a;
    if (path[0] === 'doc' && !has(fields, joined(path, 1)) &&
        isRecordCopy(prior) && isRecordCopy(b) && isRecordCopy(c)) return record(path, prior, b, c);

    const kind = path[0] === 'surfaces' ? 'surface' : binding ? 'binding' : 'property';
    /** @type {Record<string, unknown>} */ const conflict = { id: pointer(path), path, kind, humanAgent };
    if (a !== undefined) put(conflict, 'base', a);
    if (b !== undefined) put(conflict, 'left', b);
    if (c !== undefined) put(conflict, 'right', c);
    append(conflicts, conflict);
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

/** A new record with `value` at `path`, its keys sorted; undefined deletes the key.
 * @param {unknown} record @param {readonly string[]} path @param {number} from @param {unknown} value
 * @returns {Data} */
function replace(record, path, from, value) {
  const key = path[from];
  const next = from + 1 < path.length ? replace(own(record, key), path, from + 1, value) : value;
  const names = keysOf(record);
  /** @type {string[]} */ const keys = [];
  for (let i = 0; i < names.length; i++) if (names[i] !== key) append(keys, names[i]);
  if (next !== undefined) append(keys, key);
  const order = sortStrings(keys);
  /** @type {Data} */ const out = {};
  for (let i = 0; i < order.length; i++) put(out, order[i], order[i] === key ? next : own(record, order[i]));
  return out;
}

/** Apply one explicit choice against the original in-memory merge result or its successor.
 * @param {Result} result @param {string} id @param {Choice} choice @returns {Result}
 */
export function resolveConflictChoice(result, id, choice) {
  const payload = /** @type {Payload | undefined} */ (apply(weakGet, pending, [result]));
  if (!payload) refuse('result', 'expected an unresolved merge from this module');
  const all = result.conflicts;
  /** @type {Conflict | undefined} */ let conflict;
  for (let i = 0; i < all.length && conflict === undefined; i++) if (all[i].id === id) conflict = all[i];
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
  const chosen = replace(payload, conflict.path, 0, own(conflict, side));
  const next = /** @type {Payload} */ (/** @type {unknown} */ (chosen));
  /** @type {Conflict[]} */ const rest = [];
  for (let i = 0; i < all.length; i++) if (all[i] !== conflict) append(rest, all[i]);
  return finish(result.lineage, rest, next);
}
