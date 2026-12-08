import { acceptsFieldValue, fieldPath, isFieldType } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { encodeDocSnapshot } from '../ops/doc-snapshot.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {Readonly<Record<string, unknown>>} Data */
/** @typedef {Readonly<import('../model/binding.js').FieldSchema & {value?: unknown}>} Field */
/** @typedef {Readonly<import('../model/binding.js').FieldBinding & {elementId: string, slot?: string}>} Binding */
/** @typedef {Readonly<Partial<Record<Surface, Data & {rev: number}>>>} Watermarks */
/** @typedef {Readonly<{version: 1, doc: Readonly<{id: string, rev: number, fields: readonly Field[]}>,
 *   bindings: readonly Binding[], surfaces: Watermarks}>} Snapshot */
/** @typedef {Readonly<{id: string, label: string, createdAt: number, pinned: boolean, snapshot: Snapshot}>} Entry */
/** @typedef {Readonly<{version: 1, entries: readonly Entry[]}>} Store */
/** @typedef {{createdAt?: number, pinned?: boolean}} CaptureOptions */
/** @typedef {{surfaces?: readonly SurfaceInput[], expectedRev?: number}} RestoreOptions */
/** @typedef {{keep?: number, maxAgeMs?: number, now?: number}} RetentionPolicy */

const FIELD_MODES = { string: 'text', text: 'text', portableDoc: 'rich', image: 'media',
  url: 'link', boolean: 'value', number: 'value' };
const SLOTS = ['title', 'body', 'media', 'caption', 'action', 'badge'];
const order = (a, b) => a < b ? -1 : Number(a > b);

/** @returns {never} */
function refuse(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

function own(object, key, fallback = undefined) {
  const slot = Object.getOwnPropertyDescriptor(object, key);
  if (!slot) return fallback;
  if (!slot.enumerable || !Object.hasOwn(slot, 'value')) refuse(String(key), 'expected enumerable data properties');
  return slot.value === undefined ? fallback : slot.value;
}

function record(value, path, allowed = undefined) {
  if (Array.isArray(value) || !isDataRecord(value)) refuse(path, 'expected a plain record');
  if (allowed && Reflect.ownKeys(value).some((key) => !allowed.includes(key))) refuse(path, 'unexpected key');
  return value;
}

/** Verify array density before copying. */
function rows(value, path) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    refuse(path, 'expected a standard array');
  const length = Object.getOwnPropertyDescriptor(value, 'length').value;
  if (length && (!Object.hasOwn(value, 0) || !Object.hasOwn(value, length - 1))) refuse(path, 'sparse array');
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length' || keys.some((key, i) => key !== String(i)))
    refuse(path, 'expected a dense array');
  return keys.map((key) => own(value, key));
}

/** @param {unknown} value @param {string} path @param {Set<object>} [active] */
function copy(value, path, active = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  if (typeof value !== 'object' || active.has(value) || active.size >= 120)
    refuse(path, 'expected acyclic JSON data');
  active.add(value);
  const result = Array.isArray(value)
    ? rows(value, path).map((child, i) => copy(child, `${path}.${i}`, active))
    : Object.fromEntries(Reflect.ownKeys(record(value, path)).map((key) => {
      if (typeof key !== 'string') refuse(path, 'expected string keys');
      return key;
    }).sort().map((key) => [key, copy(own(value, key), `${path}.${key}`, active)]));
  active.delete(value);
  return Object.freeze(result);
}

/** @param {unknown} value @param {string} path */
function name(value, path) {
  if (typeof value !== 'string' || !value || value.trim() !== value) refuse(path, 'expected a nonempty name');
  return value;
}

/** @param {unknown} value @param {string} path */
function integer(value, path) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    refuse(path, 'expected a nonnegative safe integer');
  return value === 0 ? 0 : value;
}

function fieldTable(input, modes) {
  const fields = rows(input, 'doc.fields').map((row, i) => {
    const path = `doc.fields.${i}`;
    const field = record(row, path, ['name', 'type', 'title', 'required', 'value']);
    const key = own(field, 'name'), type = own(field, 'type');
    const required = own(field, 'required'), value = own(field, 'value');
    if (!fieldPath(key) || modes.has(key) || !isFieldType(type)) refuse(path, 'invalid or duplicate field');
    if (typeof own(field, 'title') !== 'string' || (required !== undefined && typeof required !== 'boolean'))
      refuse(path, 'invalid field metadata');
    if (value != null && !acceptsFieldValue(type, value)) refuse(path, 'invalid field value');
    modes.set(key, FIELD_MODES[type]);
    return /** @type {Field} */ (field);
  });
  for (const { name: key } of fields) {
    for (let end = key.lastIndexOf('.'); end > 0; end = key.lastIndexOf('.', end - 1)) {
      if (modes.has(key.slice(0, end))) refuse('doc.fields', 'overlapping field paths');
    }
  }
  return Object.freeze(fields.sort((a, b) => order(a.name, b.name)));
}

function bindingTable(input, modes) {
  const seen = new Set();
  const bindings = rows(input, 'bindings').map((row, i) => {
    const path = `bindings.${i}`;
    const binding = record(row, path, ['elementId', 'field', 'slot', 'mode', 'fallback']);
    const element = name(own(binding, 'elementId'), path), slot = own(binding, 'slot');
    const mode = own(binding, 'mode'), fallback = own(binding, 'fallback');
    const fieldMode = modes.get(own(binding, 'field'));
    if (!fieldMode || (mode !== undefined && mode !== fieldMode)) refuse(path, 'invalid field or binding mode');
    if (slot !== undefined && !SLOTS.includes(slot)) refuse(path, 'invalid or structural binding slot');
    if (fallback !== undefined && typeof fallback !== 'string') refuse(path, 'invalid binding fallback');
    const key = `${element.length}:${element}${slot ?? ''}`;
    if (seen.has(key)) refuse(path, 'duplicate element binding');
    seen.add(key);
    return /** @type {Binding} */ (binding);
  });
  return Object.freeze(bindings.sort((a, b) => order(a.elementId, b.elementId)
    || order(own(a, 'slot') ?? '', own(b, 'slot') ?? '')));
}

/** @returns {Watermarks} */
function watermarks(input, rev) {
  const data = record(input, 'surfaces'), marks = new Map();
  for (const key of Object.keys(data)) {
    const surface = normalizeSurfaceId(key), path = `surfaces.${surface}`;
    if (marks.has(surface)) refuse(path, 'conflicting mail and email keys');
    const mark = record(own(data, key), path);
    if (own(mark, 'rev') !== rev) refuse(path, 'watermark revision must match document revision');
    marks.set(surface, mark);
  }
  if (!marks.size) refuse('surfaces', 'expected at least one Tier-1 watermark');
  return Object.freeze(Object.fromEntries(TIER1_SURFACE_IDS.filter((id) => marks.has(id))
    .map((id) => [id, marks.get(id)])));
}

/** @returns {Snapshot} */
function snapshotOf(input) {
  const data = record(copy(input, 'snapshot'), 'snapshot', ['version', 'doc', 'bindings', 'surfaces']);
  const version = own(data, 'version');
  if (version !== undefined && version !== 1) refuse('snapshot', 'unsupported version');
  const doc = record(own(data, 'doc'), 'doc', ['id', 'rev', 'fields']);
  const id = name(own(doc, 'id'), 'doc.id'), rev = integer(own(doc, 'rev'), 'doc.rev'), modes = new Map();
  const fields = fieldTable(own(doc, 'fields'), modes);
  const bindings = bindingTable(own(data, 'bindings'), modes);
  const surfaces = watermarks(own(data, 'surfaces'), rev);
  return Object.freeze({ version: 1, doc: Object.freeze({ id, rev, fields }), bindings, surfaces });
}

/** @returns {Entry} */
function checkpointOf(docState, label, timestamp, pinned) {
  name(label, 'label');
  const createdAt = integer(timestamp, 'createdAt');
  if (typeof pinned !== 'boolean') refuse('pinned', 'expected a boolean');
  const snapshot = snapshotOf(docState);
  const { checksum } = JSON.parse(encodeDocSnapshot({ ...snapshot, label, createdAt }));
  return Object.freeze({ id: `spine-${checksum}`, label, createdAt, pinned, snapshot });
}

/** Capture a checkpoint. createdAt is epoch milliseconds and defaults to zero.
 * @param {unknown} docState @param {string} label @param {CaptureOptions} [options]
 */
export function createSpineCheckpoint(docState, label, options = {}) {
  const data = record(options, 'options', ['createdAt', 'pinned']);
  return checkpointOf(docState, label, own(data, 'createdAt', 0), own(data, 'pinned', false));
}

function checkedEntries(store) {
  const data = record(store, 'store', ['version', 'entries']), seen = new Set();
  if (own(data, 'version') !== 1) refuse('store', 'unsupported version');
  return rows(own(data, 'entries'), 'store.entries').map((item) => {
    const entry = record(item, 'entry', ['id', 'label', 'createdAt', 'pinned', 'snapshot']);
    const id = own(entry, 'id');
    if (seen.has(id)) refuse('store.entries', 'duplicate checkpoint ID');
    const checked = checkpointOf(own(entry, 'snapshot'), own(entry, 'label'), own(entry, 'createdAt'),
      own(entry, 'pinned'));
    if (id !== checked.id) refuse('entry.id', 'checkpoint fingerprint mismatch');
    seen.add(id);
    return checked;
  });
}

/** Plan an atomic restore of the doc, bindings and selected watermarks.
 * @param {unknown} store @param {string} checkpointId @param {RestoreOptions} [options]
 */
export function restoreSpineCheckpoint(store, checkpointId, options = {}) {
  name(checkpointId, 'checkpointId');
  const data = record(options, 'options', ['expectedRev', 'surfaces']);
  const checkpoint = checkedEntries(store).find(({ id }) => id === checkpointId);
  if (!checkpoint) refuse('checkpointId', 'unknown checkpoint');
  const { snapshot } = checkpoint, expected = own(data, 'expectedRev');
  if (expected !== undefined && integer(expected, 'expectedRev') !== snapshot.doc.rev)
    refuse('expectedRev', 'checkpoint revision mismatch');
  const filter = own(data, 'surfaces');
  if (filter === undefined) return Object.freeze({ checkpointId, snapshot });
  const ids = new Set(rows(filter, 'options.surfaces').map(normalizeSurfaceId));
  if (!ids.size || [...ids].some((id) => !Object.hasOwn(snapshot.surfaces, id)))
    refuse('surfaces', 'expected captured Tier-1 surfaces');
  const surfaces = Object.freeze(Object.fromEntries(TIER1_SURFACE_IDS.filter((id) => ids.has(id))
    .map((id) => [id, snapshot.surfaces[id]])));
  return Object.freeze({ checkpointId, snapshot: Object.freeze({ ...snapshot, surfaces }) });
}

/** Keep pins, the newest keep unpinned entries, and entries within maxAgeMs of now, inclusively.
 * Later entries win timestamp ties. now is epoch milliseconds.
 * @param {unknown} store @param {RetentionPolicy} policy @returns {Store}
 */
export function pruneSpineCheckpoints(store, policy) {
  const data = record(policy, 'policy', ['keep', 'maxAgeMs', 'now']);
  const age = own(data, 'maxAgeMs'), now = own(data, 'now'), count = own(data, 'keep');
  if (count === undefined && age === undefined) refuse('policy', 'expected keep or maxAgeMs');
  const keep = integer(count === undefined ? 0 : count, 'policy.keep');
  const since = age === undefined ? Infinity : integer(now, 'policy.now') - integer(age, 'policy.maxAgeMs');
  const entries = checkedEntries(store);
  const recent = new Set(entries.toReversed().filter(({ pinned }) => !pinned)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, keep));
  return Object.freeze({ version: 1, entries: Object.freeze(entries.filter((entry) =>
    entry.pinned || entry.createdAt >= since || recent.has(entry))) });
}
