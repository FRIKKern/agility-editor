// The binding audit's walks over its copied input (binding-audit-read.js): the blocks of a checkpoint, each block's
// field references, the schema's fields by name and a doc's value at a field path. Every part works on copies only,
// reads with the saved built-ins and builds what it returns by definition, so no iterator, spread, prototype member
// or setter takes part. Each step is charged to the call's budget, so a part shared many times over cannot make a walk
// or a compare run long.
import { fieldPath } from '../model/binding.js';
import { allKeys, append, get, has, keys, listed, mapAt, mapHolds, mapPut, matches, newMap, put, shown }
  from './binding-audit-read.js';

/** @typedef {import('./binding-audit-read.js').Reader} Reader */
/** @typedef {{ block: Record<PropertyKey, unknown>, path: string, id: string | null, parent: unknown,
 *   hidden: boolean }} Entry */
/** @typedef {{ path: string, primary: boolean, snapshot: unknown, field: string | null, mode: unknown,
 *   type: unknown, role: unknown, fallback: unknown }} Ref */
/** @typedef {{ map: Map<unknown, unknown>, names: string[], sorted: string[] | null }} Fields */

const CHILD_LISTS = ['blocks', 'nodes', 'chunks'];
const VISIBLE = /[^\s\p{Cf}\p{Cc}]/u;

/** Whether `value` is text with something to see. @param {unknown} value */
export const visible = (value) => typeof value === 'string' && matches(VISIBLE, value);
/** A copied record: an object that is no list.
 * @param {unknown} value @returns {value is Record<PropertyKey, unknown>} */
export const isCopy = (value) => value !== null && typeof value === 'object' && !listed(value);

/** Copies `source`'s enumerable own keys onto `target`, as an object spread does: a string gives one key per UTF-16
 * code unit, and any other primitive gives none.
 * @param {object} target @param {unknown} source @param {Reader} reader */
function spread(target, source, reader) {
  if (typeof source === 'string') {
    reader.charge(source.length);
    for (let i = 0; i < source.length; i++) put(target, `${i}`, source[i]);
    return;
  }
  if (source === null || typeof source !== 'object') return;
  const all = allKeys(source);
  reader.charge(all.length);
  for (let i = 0; i < all.length; i++) if (shown(source, all[i])) put(target, all[i], source[all[i]]);
}

/** The blocks under `root`, in the order the audit visits them, appended to `out`. @param {unknown} root
 * @param {string} path @param {unknown} parent @param {boolean} hidden @param {Entry[]} out @param {Reader} reader */
export function walk(root, path, parent, hidden, out, reader) {
  reader.charge(1);
  if (!isCopy(root)) return;
  const inner = get(root, 'block');
  /** @type {Record<PropertyKey, unknown>} */ let block = root;
  if (isCopy(inner)) {
    block = { __proto__: null };
    spread(block, inner, reader);
    put(block, 'binding', get(root, 'binding') ?? undefined);
  } else if (get(root, 'sourceType')) {
    block = { __proto__: null };
    spread(block, root, reader);
    spread(block, get(root, 'content'), reader);
    put(block, 'type', get(root, 'sourceType'));
  }
  const id = typeof get(block, 'id') === 'string' ? get(block, 'id') : null;
  const under = hidden || get(root, 'hidden') === true || get(root, 'visible') === false;
  append(out, /** @type {Entry} */ ({ __proto__: null, block, path, id, parent, hidden: under }));
  const scope = id ?? get(get(root, 'source'), 'id') ?? parent;
  for (let k = 0; k < CHILD_LISTS.length; k++) {
    const key = CHILD_LISTS[k], list = get(block, key);
    if (!listed(list)) continue;
    for (let i = 0; i < list.length; i++) walk(get(list, `${i}`), `${path}.${key}[${i}]`, scope, under, out, reader);
  }
  walk(get(block, 'child'), `${path}.child`, scope, under, out, reader);
}

/** The field references of one walked block: its binding first, then bound field refs, then email snapshots.
 * @param {Entry} entry @param {Reader} reader @returns {Ref[]} */
export function references({ block, path }, reader) {
  /** @type {Ref[]} */ const refs = [];
  const binding = get(block, 'binding'), intent = get(block, 'intent'), fallback = get(block, 'fallback');
  const role = get(intent, 'role') ?? get(block, 'role');
  /** @param {unknown} name */
  const known = (name) => {
    for (let i = 0; i < refs.length; i++) {
      reader.charge(1);
      if (refs[i].field === name) return refs[i];
    }
    return undefined;
  };
  /** @param {unknown} entry @param {string} at @param {boolean} [primary] @param {unknown} [snapshot] */
  const add = (entry, at, primary = false, snapshot = undefined) => {
    reader.charge(1);
    if (!primary && typeof entry === 'string' && known(entry)) return;
    const ref = typeof entry === 'string' && !primary ? { __proto__: null, field: entry }
      : entry ?? { __proto__: null };
    const field = get(ref, 'field');
    append(refs, /** @type {Ref} */ ({ __proto__: null, path: at, primary, snapshot,
      field: typeof field === 'string' ? field : null, mode: get(ref, 'mode'), type: get(ref, 'type'),
      role: get(ref, 'role') ?? (primary ? role : undefined),
      fallback: get(ref, 'fallback') ?? (primary && typeof fallback === 'string' ? fallback : undefined) }));
  };
  if (binding !== undefined) add(binding, `${path}${get(block, 'sourceType') ? '.content' : ''}.binding`, true);
  for (let k = 0; k < 2; k++) {
    const refList = get(k === 0 ? block : intent, 'boundFieldRefs');
    if (!listed(refList)) continue;
    const key = k === 0 ? '' : 'intent.';
    for (let i = 0; i < refList.length; i++) add(get(refList, `${i}`), `${path}.${key}boundFieldRefs[${i}]`);
  }
  const snapshots = get(block, 'boundFields');
  for (let i = 0; listed(snapshots) && i < snapshots.length; i++) {
    reader.charge(1);
    const snapshot = get(snapshots, `${i}`), described = get(snapshot, 'field');
    const name = get(described, 'name'), type = get(described, 'type');
    const prior = known(name);
    if (prior) {
      prior.type = prior.type === undefined ? type : prior.type;
      prior.snapshot = snapshot;
    } else add({ __proto__: null, field: name, type }, `${path}.boundFields[${i}]`, false, snapshot);
  }
  if (refs.length === 1) refs[0].role ??= role;
  return refs;
}

/** The schema's fields by name, a name given twice holding null, and the names in the order first given (sorted
 * later, once, by the first picker that needs them).
 * @param {unknown} fields @param {Reader} reader @returns {Fields} */
export function indexSchema(fields, reader) {
  const map = newMap(), names = /** @type {string[]} */ ([]);
  for (let i = 0; listed(fields) && i < fields.length; i++) {
    reader.charge(1);
    const field = get(fields, `${i}`), name = get(field, 'name');
    if (!fieldPath(name)) continue;
    if (mapHolds(map, name)) mapPut(map, name, null);
    else {
      mapPut(map, name, field);
      append(names, name);
    }
  }
  return /** @type {Fields} */ ({ __proto__: null, map, names, sorted: null });
}

/** The field's definition: an object, null for a name given twice, undefined for none. @param {Fields} fields
 * @param {unknown} name */
export const fieldAt = (fields, name) => mapAt(fields.map, name);
/** @param {Fields} fields @param {unknown} name */
export const hasField = (fields, name) => mapHolds(fields.map, name);

/** The doc's own value at a safe field path, through records only. @param {unknown} doc @param {unknown} field
 * @param {Reader} reader */
export function readPath(doc, field, reader) {
  const parts = fieldPath(field);
  if (!parts) return undefined;
  reader.charge(parts.length);
  let value = doc;
  for (let i = 0; i < parts.length; i++) value = isCopy(value) ? get(value, parts[i]) : undefined;
  return value;
}

/** Whether two copies hold the same data: Object.is, or both records or both lists with the same enumerable own
 * keys, each value the same. @param {unknown} a @param {unknown} b @param {Reader} reader @returns {boolean} */
export function same(a, b, reader) {
  reader.charge(1);
  if (a === b ? a !== 0 || 1 / /** @type {number} */ (a) === 1 / /** @type {number} */ (b) : a !== a && b !== b) {
    return true;
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || listed(a) !== listed(b)) return false;
  const names = keys(a);
  if (names.length !== keys(b).length) return false;
  for (let i = 0; i < names.length; i++) {
    if (!has(b, names[i]) || !same(get(a, names[i]), get(b, names[i]), reader)) return false;
  }
  return true;
}
