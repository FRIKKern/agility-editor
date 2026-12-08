import { acceptsFieldValue, fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { buildFieldGraph } from './field-graph.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {{ surface: Surface, blockId: string, field: string }} Target */
/** @typedef {{ path: string[], before?: PropertyDescriptor, after: PropertyDescriptor }} Entry */
/** @typedef {{ field: string, expected?: unknown } & ({ value: unknown } | { transform:
 * { op: 'trim' } | { op: 'replace', from: string, to: string } | { op: 'add', amount: number } })} FieldEdit */

const plans = new WeakMap();
const ledgers = new WeakMap();
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** @returns {never} */
function refuse(code, message) {
  throw new OpRefused(code, message);
}

/** @returns {Record<string, any>} */
function record(value, code = 'field-data') {
  if (!isDataRecord(value)) refuse(code, 'expected a plain record');
  return value;
}

function slot(owner, key) {
  const descriptor = Object.getOwnPropertyDescriptor(owner, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) refuse('field-data', 'expected a data property');
  return descriptor;
}

// Preserve descriptors for rollback and freeze detached copies for public previews.
function snapshot(value, freeze = false, active = new Set(), copies = new Map()) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value))
    return value;
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value)) || active.has(value))
    refuse('field-data', 'expected acyclic plain data');
  if (copies.has(value)) return copies.get(value);
  const keys = Reflect.ownKeys(value);
  const length = list ? slot(value, 'length').value : 0;
  if (list && (keys.length !== length + 1 || keys.some((key, i) => key !== (i === length ? 'length' : String(i)))))
    refuse('field-data', 'expected a dense array');
  const copy = list ? [] : Object.create(Object.getPrototypeOf(value));
  active.add(value);
  for (const key of keys) {
    const entry = slot(value, key);
    Object.defineProperty(copy, key, { ...entry, value: snapshot(entry.value, freeze, active, copies) });
  }
  active.delete(value);
  copies.set(value, copy);
  if (freeze) return Object.freeze(copy);
  return Object.isExtensible(value) ? copy : Object.preventExtensions(copy);
}

function same(a, b, exact = true) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  if (exact && (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)
    || Object.isExtensible(a) !== Object.isExtensible(b))) return false;
  const keys = Reflect.ownKeys(a);
  return keys.length === Reflect.ownKeys(b).length && keys.every((key) => {
    const left = slot(a, key), right = slot(b, key);
    return right && (!exact || left.enumerable === right.enumerable && left.writable === right.writable
      && left.configurable === right.configurable) && same(left.value, right.value, exact);
  });
}

function dataSlot(value) {
  return { value, writable: true, enumerable: true, configurable: true };
}

// Capture the first nullish or absent parent for rollback.
function locate(doc, parts) {
  let owner = doc;
  for (const [i, key] of parts.entries()) {
    const entry = slot(owner, key);
    if (i === parts.length - 1 || entry?.value == null) return { path: parts.slice(0, i + 1), entry };
    owner = record(entry.value, 'binding-path');
  }
}

/** @param {any} owner @param {string[]} path @param {PropertyDescriptor} [entry] */
function write(owner, [key, ...rest], entry) {
  const slots = Object.getOwnPropertyDescriptors(owner);
  if (rest.length) slots[key].value = write(slots[key].value, rest, entry);
  else if (entry) slots[key] = entry;
  else delete slots[key];
  const copy = Object.create(Object.getPrototypeOf(owner), slots);
  return Object.isExtensible(owner) ? copy : Object.preventExtensions(copy);
}

/** @param {FieldEdit} edit @param {unknown} from */
function transform(edit, from) {
  if (Object.hasOwn(edit, 'value') && !Object.hasOwn(edit, 'transform')) return snapshot(edit['value']);
  const spec = record(edit['transform'], 'field-transform');
  if (!Object.hasOwn(edit, 'value')) {
    if (spec.op === 'trim' && typeof from === 'string') return from.trim();
    if (spec.op === 'replace' && typeof from === 'string'
      && typeof spec.from === 'string' && spec.from && typeof spec.to === 'string') {
      const replacement = spec.to;
      return from.replaceAll(spec.from, () => replacement);
    }
    if (spec.op === 'add' && typeof from === 'number' && typeof spec.amount === 'number'
      && Number.isFinite(spec.amount)) return from + spec.amount;
  }
  refuse('field-transform', 'expected one replacement value or a compatible trim, replace or add transform');
}

function validateValue(field, value) {
  const { type, constraints } = field;
  if (!acceptsFieldValue(type, value)) refuse('binding-value', 'the value has the wrong field type');
  const { min, max, minLength, maxLength } = constraints ?? {};
  if (typeof value === 'number' && (value < (min ?? -Infinity) || value > (max ?? Infinity))
    || typeof value === 'string' && (value.length < (minLength ?? 0) || value.length > (maxLength ?? Infinity)))
    refuse('field-constraints', 'the value is outside the field bounds');
}

function bindingEdges(input, schema) {
  const surfaces = Object.create(null);
  for (const key of Reflect.ownKeys(record(input))) {
    if (!isTier1Surface(key)) refuse('surface', `unsupported surface ${String(key)}`);
    const id = normalizeSurfaceId(key);
    if (Object.hasOwn(surfaces, id)) refuse('surface', 'a surface may occur only once');
    surfaces[id] = snapshot(slot(input, key).value);
  }
  const { byField, findings } = buildFieldGraph(schema, surfaces);
  if (findings.length) throw new OpRefused(findings[0].code, findings[0].message, findings);
  return byField;
}

/** @param {ReturnType<typeof bindingEdges>} edges @param {string} field @returns {Target[]} */
function bindingTargets(edges, field) {
  const rank = (surface) => TIER1_SURFACE_IDS.indexOf(surface);
  return (edges.get(field) ?? []).map(({ surface, id, field }) => ({ surface, blockId: id, field }))
    .sort((a, b) => rank(a.surface) - rank(b.surface) || order(a.blockId, b.blockId));
}

/** @param {any} state @param {FieldEdit[]} edits */
function prepare(state, edits) {
  record(state);
  if (slot(state, 'readOnly')?.value === true) refuse('read-only', 'field values are read-only');
  let doc = record(slot(state, 'doc')?.value);
  const schema = snapshot(slot(state, 'schema')?.value);
  const edges = bindingEdges(slot(state, 'surfaces')?.value, schema);
  const fields = new Map(schema.fields.map((field) => [field.name, field]));
  const changes = [], observations = [];
  /** @type {Entry[]} */ const entries = [];
  for (const edit of edits) {
    const parts = fieldPath(edit.field), definition = fields.get(edit.field);
    if (!definition) refuse('binding-field', 'the field is absent from the schema');
    const { path, entry } = locate(doc, parts);
    const before = snapshot(entry);
    const present = path.length === parts.length && entry !== undefined;
    const from = present ? before.value : undefined;
    if (Object.hasOwn(edit, 'expected') && !same(edit.expected, from, false))
      refuse('field-conflict', 'the stored value differs from the expected value');
    const to = transform(edit, from);
    validateValue(definition, to);
    const targets = bindingTargets(edges, edit.field);
    observations.push({ path, before, definition, targets });
    if (present && same(from, to, false)) continue;
    const value = parts.slice(path.length).reduceRight((child, key) => ({ [key]: child }), to);
    const after = { ...(entry ?? dataSlot(value)), value };
    doc = write(doc, path, after);
    entries.push({ path, before, after: snapshot(after) });
    changes.push({ field: edit.field, present, before: from, after: to, targets });
  }
  return { doc, changes, entries, observations };
}

/** Preview edits to shared `state.doc` values with `state.schema` and `state.surfaces`.
 * Surface inputs are block sections or native Email and TUI projections.
 * Edits name exact schema paths. An own expected value is an optional precondition.
 * Previews list changed fields in path order.
 * @param {unknown} state @param {readonly FieldEdit[]} requested
 */
export function planBulkFieldEdit(state, requested) {
  const edits = snapshot(requested);
  if (!Array.isArray(edits) || !edits.length) refuse('field-edits', 'expected a nonempty edit list');
  const names = new Set();
  for (const edit of edits) {
    const { field } = record(edit);
    if (!fieldPath(field)) refuse('binding-path', 'expected a safe field path');
    if (names.has(field)) refuse('field-conflict', 'a field may be edited only once per batch');
    names.add(field);
  }
  const ordered = [...edits].sort((a, b) => order(a.field, b.field));
  const { changes, observations } = prepare(state, ordered);
  const plan = Object.freeze({ changes: snapshot(changes, true) });
  plans.set(plan, { edits: ordered, observations });
  return plan;
}

/** Apply a preview to the current state and return a detached rollback ledger. @template S @param {S} state
 * @param {ReturnType<typeof planBulkFieldEdit>} plan
 */
export function applyBulkFieldEdit(state, plan) {
  const saved = plans.get(plan);
  if (!saved) refuse('field-plan', 'expected a bulk field plan');
  const { doc, entries, observations } = prepare(state, saved.edits);
  if (!same(observations, saved.observations)) refuse('stale', 'the field values, schema or targets changed');
  const ledger = Object.freeze({ entries: snapshot(entries, true) });
  ledgers.set(ledger, entries);
  const next = entries.length ? write(state, ['doc'], { ...slot(state, 'doc'), value: doc }) : state;
  return Object.freeze({ state: next, ledger });
}

/** Restore touched slots in reverse order after checking their applied values. @template S @param {S} state
 * @param {ReturnType<typeof applyBulkFieldEdit>['ledger']} ledger
 */
export function rollbackBulkFieldEdit(state, ledger) {
  const entries = ledgers.get(ledger);
  if (!entries) refuse('field-ledger', 'expected a bulk field rollback ledger');
  record(state);
  if (slot(state, 'readOnly')?.value === true) refuse('read-only', 'field values are read-only');
  const original = slot(state, 'doc');
  let doc = record(original?.value);
  for (const { path, before, after } of [...entries].reverse()) {
    const current = locate(doc, path);
    if (current.path.length !== path.length || !same(snapshot(current.entry), after))
      refuse('stale', 'a stored value changed before rollback');
    doc = write(doc, path, snapshot(before));
  }
  return entries.length ? write(state, ['doc'], { ...original, value: doc }) : state;
}
