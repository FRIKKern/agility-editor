import { acceptsFieldValue, fieldPath, isFieldType } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @import {FieldBinding, FieldSchema} from '../model/binding.js' */
/** @import {SurfaceIdInput} from '../model/surface-id.js' */
/** @typedef {null | boolean | number | string | Readonly<Record<string, unknown>> | readonly unknown[]} Json */
/** @typedef {{readonly [key: string]: Json}} Data */
/** @typedef {Readonly<{
 *   version?: 1, doc: {id?: string, rev: number, fields: readonly (FieldSchema & {value?: Json})[]},
 *   bindings: readonly (FieldBinding & {elementId: string, slot?: string})[],
 *   surfaces: Partial<Record<SurfaceIdInput, Data>>
 * }>} SpineSnapshot */
/** @typedef {{surfaces?: readonly SurfaceIdInput[]}} Options */
/** @typedef {(typeof kinds)[number]} Kind */
/** @typedef {Readonly<{path: string, kind: Kind, before?: Json, after?: Json}>} Change */
/** @typedef {Readonly<{equal: boolean, changes: readonly Change[]}>} SpineDelta */
/** @typedef {Readonly<{path: string, left: Change, right: Change}>} Conflict */
/** @typedef {Map<string, {kind: Kind, value: Json}>} Slots */

const kinds = /** @type {const} */ (['binding', 'field-definition', 'field-value', 'placement', 'revision']);
const modes = ['text', 'rich', 'media', 'link', 'value'];
const at = (path, key) => path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');

/** @returns {never} */
function invalid(path, message) {
  throw new TypeError(`${path || '/'}: ${message}`);
}

/** @param {unknown} value @returns {value is Data} */
const plain = (value) => !Array.isArray(value) && isDataRecord(value);

/** @returns {Json | undefined} */
function own(object, key) {
  const desc = Object.getOwnPropertyDescriptor(object, key);
  return desc && Object.hasOwn(desc, 'value') ? desc.value : undefined;
}

/** @param {unknown} value @returns {Json} */
function copy(value, path, parents = new Set()) {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : plain(value))) invalid(path, 'expected plain data');
  if (parents.has(value) || parents.size >= 128) invalid(path, 'cyclic or deeply nested data');
  const length = list ? Number(own(value, 'length')) : 0;
  if (list && length && (!Object.hasOwn(value, 0) || !Object.hasOwn(value, length - 1))) invalid(path, 'sparse array');
  const keys = Reflect.ownKeys(/** @type {object} */ (value));
  if (list && keys.length !== length + 1) invalid(path, 'sparse array');
  if (list) keys.pop();
  if (!keys.every((key) => typeof key === 'string')) invalid(path, 'expected string keys');
  const names = /** @type {string[]} */ (keys);
  parents.add(value);
  const entries = (list ? names : names.sort()).map((key, index) => {
    if (list && key !== String(index)) invalid(path, 'expected a dense array');
    const child = at(path, key), desc = Object.getOwnPropertyDescriptor(value, key);
    if (!desc?.enumerable || !Object.hasOwn(desc, 'value')) invalid(child, 'expected enumerable data');
    return /** @type {const} */ ([key, copy(desc.value, child, parents)]);
  });
  parents.delete(value);
  return Object.freeze(list ? entries.map(([, item]) => item) : Object.fromEntries(entries));
}

function record(value, path) {
  return plain(value) ? value : invalid(path, 'expected a record');
}

function rows(value, path) {
  return Array.isArray(value) ? value : invalid(path, 'expected an array');
}

/** @param {unknown} value @returns {value is string} */
const id = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

function selected(options = {}) {
  const surfaces = own(record(copy(options, '/options'), '/options'), 'surfaces');
  return new Set(surfaces === undefined ? TIER1_SURFACE_IDS
    : rows(surfaces, '/options/surfaces').map(normalizeSurfaceId));
}

function equal(a, b) {
  if (a === b) return true;
  if (!(Array.isArray(a) ? Array.isArray(b) : plain(a) && plain(b))) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => equal(own(a, key), own(b, key)));
}

function index(snapshot, surfaces) {
  const data = record(copy(snapshot, ''), ''), doc = record(own(data, 'doc'), '/doc');
  const rev = own(doc, 'rev'), docId = own(doc, 'id');
  if (docId !== undefined && !id(docId)) invalid('/doc/id', 'expected a document ID');
  if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0)
    invalid('/doc/rev', 'expected a nonnegative safe integer');
  /** @type {Slots} */ const slots = new Map([['/doc/rev', { kind: 'revision', value: rev }]]);
  /** @param {Kind} kind */
  function put(path, kind, value) {
    if (slots.has(path)) invalid(path, 'duplicate identity');
    slots.set(path, { kind, value });
  }
  for (const row of rows(own(doc, 'fields'), '/doc/fields')) {
    const field = record(row, '/doc/fields'), name = own(field, 'name'), type = own(field, 'type');
    if (typeof name !== 'string' || !fieldPath(name)) invalid('/doc/fields', 'expected a safe field name');
    const path = '/doc/fields/' + name, required = own(field, 'required');
    if (!isFieldType(type) || typeof own(field, 'title') !== 'string' ||
        (required !== undefined && typeof required !== 'boolean')) invalid(path, 'invalid field definition');
    const value = own(field, 'value');
    const definition = Object.fromEntries(Object.entries(field).filter(([key]) => key !== 'value'));
    put(path + '/definition', 'field-definition', Object.freeze(definition));
    if (value !== undefined) {
      if (value !== null && !acceptsFieldValue(type, value)) invalid(path + '/value', 'invalid field value');
      put(path + '/value', 'field-value', value);
    }
  }
  for (const row of rows(own(data, 'bindings'), '/bindings')) {
    const binding = record(row, '/bindings'), element = own(binding, 'elementId'), slot = own(binding, 'slot');
    const field = own(binding, 'field'), mode = own(binding, 'mode'), fallback = own(binding, 'fallback');
    if (!id(element) || (slot !== undefined && !id(slot))) invalid('/bindings', 'invalid element or slot ID');
    const path = at('/bindings', element);
    if (!fieldPath(field) || (mode !== undefined && !modes.some((name) => name === mode)) ||
        (fallback !== undefined && typeof fallback !== 'string')) invalid(path, 'invalid field binding');
    put(slot === undefined ? path : at(path, slot), 'binding', binding);
  }
  const profiles = record(own(data, 'surfaces'), '/surfaces'), seen = new Set();
  for (const key of Object.keys(profiles)) {
    const surface = normalizeSurfaceId(key), path = '/surfaces/' + surface;
    if (seen.has(surface)) invalid(path, 'duplicate surface');
    seen.add(surface);
    const places = own(record(own(profiles, key), path), 'placements');
    if (places === undefined) continue;
    for (const [element, placement] of Object.entries(record(places, path + '/placements'))) {
      const target = at(path + '/placements', element);
      if (!id(element)) invalid(target, 'invalid element ID');
      const value = record(placement, target);
      if (surfaces.has(surface)) put(target, 'placement', value);
    }
  }
  return { docId, slots };
}

/** @returns {Change[]} */
function changes(base, next) {
  if (base.docId !== next.docId) invalid('/doc/id', 'snapshots must identify the same document');
  return unionPaths(base.slots, next.slots).flatMap((path) => {
    const prior = base.slots.get(path), later = next.slots.get(path);
    const before = prior?.value, after = later?.value;
    return equal(before, after) ? [] : [Object.freeze({
      path, kind: (prior ?? later).kind, ...(prior && { before }), ...(later && { after }),
    })];
  });
}

/** Diff by field name, element/slot and placement ID. Omission means absence. Paths are JSON Pointers.
 * @param {SpineSnapshot} base @param {SpineSnapshot} next @param {Options} [options] @returns {SpineDelta}
 */
export function diffSpineSnapshots(base, next, options) {
  const surfaces = selected(options), edits = changes(index(base, surfaces), index(next, surfaces));
  return Object.freeze({ equal: edits.length === 0, changes: Object.freeze(edits) });
}

const unionPaths = (left, right) => [...new Set([...left.keys(), ...right.keys()])].sort();

/** @returns {Change | undefined} */
function incompatibleDefinition(edit, other) {
  const after = own(edit, 'after'), binding = edit.kind === 'binding';
  if (after === undefined || (!binding && edit.kind !== 'field-value')) return;
  const name = binding ? own(after, 'field') : edit.path.split('/')[3];
  const definition = other.get(`/doc/fields/${name}/definition`);
  if (!definition) return;
  const target = own(definition, 'after');
  if (!target) return definition;
  const type = own(target, 'type');
  if (!binding && after !== null && isFieldType(type) && !acceptsFieldValue(type, after)) return definition;
}

/** Find incompatible edits. Revision counters are metadata and excluded from mergeChanges.
 * @param {SpineSnapshot} base @param {SpineSnapshot} left @param {SpineSnapshot} right @param {Options} [options]
 */
export function detectSpineConflicts(base, left, right, options) {
  const surfaces = selected(options), prior = index(base, surfaces);
  const [leftEdits, rightEdits] = [left, right].map((side) =>
    new Map(changes(prior, index(side, surfaces)).map((edit) => [edit.path, edit])));
  const paths = unionPaths(leftEdits, rightEdits);
  /** @type {Conflict[]} */ const conflicts = [];
  const blocked = new Set();
  for (const path of paths) {
    const lhs = leftEdits.get(path), rhs = rightEdits.get(path);
    if ((lhs ?? rhs).kind === 'revision') continue;
    const leftDefinition = rhs && incompatibleDefinition(rhs, leftEdits);
    const rightDefinition = lhs && incompatibleDefinition(lhs, rightEdits);
    if (leftDefinition) blocked.add(leftDefinition.path);
    if (rightDefinition) blocked.add(rightDefinition.path);
    const divergent = lhs && rhs && !equal(own(lhs, 'after'), own(rhs, 'after'));
    if (divergent || leftDefinition || rightDefinition) {
      blocked.add(path);
      conflicts.push(Object.freeze({
        path, left: divergent ? lhs : leftDefinition ?? lhs, right: divergent ? rhs : rightDefinition ?? rhs,
      }));
    }
  }
  const mergeChanges = paths.map((path) => leftEdits.get(path) ?? rightEdits.get(path))
    .filter(({ kind, path }) => kind !== 'revision' && !blocked.has(path));
  return Object.freeze({
    mergeable: conflicts.length === 0, conflicts: Object.freeze(conflicts), mergeChanges: Object.freeze(mergeChanges),
  });
}

/** @param {SpineDelta} diff */
export function summarizeSpineDelta(diff) {
  const data = record(copy(diff, '/diff'), '/diff'), edits = rows(own(data, 'changes'), '/diff/changes');
  const counts = new Map(), paths = new Set();
  let added = 0, removed = 0, updated = 0;
  for (const entry of edits) {
    const edit = record(entry, '/diff/changes'), path = own(edit, 'path'), kind = own(edit, 'kind');
    const before = Object.hasOwn(edit, 'before'), after = Object.hasOwn(edit, 'after');
    if (typeof path !== 'string' || !path.startsWith('/') || paths.has(path) ||
        !kinds.some((name) => name === kind) || !(before || after)) invalid('/diff/changes', 'invalid delta entry');
    paths.add(path);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (!before) added++;
    else if (!after) removed++;
    else updated++;
  }
  const byKind = Object.freeze(Object.fromEntries(kinds.filter((kind) => counts.has(kind))
    .map((kind) => [kind, counts.get(kind)])));
  return Object.freeze({ total: paths.size, added, removed, updated, byKind, paths: Object.freeze([...paths].sort()) });
}
