/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./binding.js').FieldBinding} FieldBinding */
/** @typedef {null | boolean | number | string | Record<string, unknown> | readonly unknown[]} Json */
/** @typedef {{ readonly [key: string]: Json }} Data */
/** @typedef {Readonly<FieldSchema & { value?: Json }>} Field */
/** @typedef {Readonly<FieldBinding & { elementId: string, slot?: string }>} Binding */
/** @typedef {Readonly<{ path: string, before?: Json, after?: Json }>} Change */
/** @typedef {Readonly<{
 *   version: 1, doc: Readonly<{ id: string, rev: number, fields: readonly Field[] }>,
 *   bindings: readonly Binding[], surfaces: Readonly<Record<'email' | 'tui' | 'web', Data>>
 * }>} SpineEnvelope */

const VERSION = 1;
const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
// The items slot is structural.
const SLOTS = new Set(['action', 'badge', 'body', 'caption', 'media', 'title']);
const MODES = new Map([
  ['string', 'text'], ['text', 'text'], ['portableDoc', 'rich'], ['image', 'media'],
  ['url', 'link'], ['boolean', 'value'], ['number', 'value'],
]);

class SpineError extends TypeError {
  /** @type {Readonly<Finding>} */ finding;
}

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  const finding = Object.freeze({ code: 'spine-' + code, path, message });
  throw Object.assign(new SpineError(`${path || '/'}: ${message}`), { finding });
}

/** @param {unknown} value @returns {value is Data} */
function plain(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** @param {object} object @param {string} key @returns {Json | undefined} */
const own = (object, key) => Object.getOwnPropertyDescriptor(object, key)?.value;
const at = (path, key) => `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
const order = (a, b) => a < b ? -1 : Number(a > b);

/** @param {unknown} value @param {string} path @param {Set<object>} active @returns {Json} */
function copy(value, path, active) {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  const array = Array.isArray(value);
  if (!(array ? Object.getPrototypeOf(value) === Array.prototype : plain(value)))
    refuse('data', path, 'expected plain JSON data');
  const object = /** @type {object} */ (value);
  if (active.has(object) || active.size >= 128) refuse('data', path, 'cyclic or deeply nested data');
  // Check density before copying.
  const length = array ? Object.getOwnPropertyDescriptor(object, 'length').value : 0;
  if (length && !Object.hasOwn(object, length - 1)) refuse('data', path, 'sparse array');
  const keys = Reflect.ownKeys(object);
  if (array && keys.length !== length + 1) refuse('data', path, 'expected a dense array');
  if (array) keys.pop();
  else keys.sort((a, b) => order(String(a), String(b)));
  active.add(object);
  const output = array ? [] : {};
  for (const [index, key] of keys.entries()) {
    if (typeof key !== 'string' || UNSAFE.has(key) || (array && key !== String(index)))
      refuse('data', path, 'invalid data key');
    const child = at(path, key);
    const slot = Object.getOwnPropertyDescriptor(object, key);
    if (!slot?.enumerable || !Object.hasOwn(slot, 'value'))
      refuse('data', child, 'expected enumerable data');
    Object.defineProperty(output, key, { value: copy(slot.value, child, active), enumerable: true });
  }
  active.delete(object);
  return Object.freeze(output);
}

/** @param {Json} value @param {string} path @param {string[]} [keys] @returns {Data} */
function record(value, path, keys) {
  if (!plain(value)) refuse('shape', path, 'expected a record');
  const extra = keys && Object.keys(value).find((key) => !keys.includes(key));
  if (extra !== undefined) refuse('key', at(path, extra), 'unexpected key');
  return value;
}

/** @param {unknown} value @returns {value is string} */
const id = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;

/** @param {string} type @param {Json} value */
function accepts(type, value) {
  if (type === 'url') return typeof value === 'string' && !/[\s\\]/.test(value)
    && (/^(?:\/|#|\?|\.\.?\/)/.test(value) || (/^(?:https?:\/\/|mailto:|tel:)/i.test(value) && URL.canParse(value)));
  if (type === 'portableDoc') return plain(value) && Array.isArray(own(value, 'blocks'));
  if (type !== 'image') return typeof value === (type === 'text' ? 'string' : type);
  const src = plain(value) ? own(value, 'src') : value;
  const alt = plain(value) ? own(value, 'alt') : undefined;
  return typeof src === 'string' && src.trim().length > 0 && (alt === undefined || typeof alt === 'string');
}

/** @param {Json} rows @param {Map<string, string>} modes @returns {readonly Field[]} */
function fields(rows, modes) {
  if (!Array.isArray(rows)) refuse('fields', '/doc/fields', 'expected a field table');
  const sorted = rows.map((row, index) => {
    const path = `/doc/fields/${index}`, data = record(row, path, ['name', 'type', 'title', 'required', 'value']);
    const name = own(data, 'name'), type = own(data, 'type');
    if (typeof name !== 'string' || !name.split('.').every((part) => SEGMENT.test(part) && !UNSAFE.has(part)))
      refuse('field-name', path + '/name', 'unsafe field path');
    if (modes.has(name)) refuse('field-duplicate', path + '/name', 'duplicate field path');
    if (typeof type !== 'string' || !MODES.has(type)) refuse('field-type', path + '/type', 'unknown field type');
    const required = own(data, 'required');
    if (typeof own(data, 'title') !== 'string' || (required !== undefined && typeof required !== 'boolean'))
      refuse('field-definition', path, 'invalid title or required flag');
    const value = own(data, 'value');
    if (value != null && !accepts(type, value)) refuse('field-value', path + '/value', 'value has the wrong type');
    modes.set(name, MODES.get(type));
    return /** @type {Field} */ (data);
  }).sort((a, b) => order(a.name, b.name));
  for (const { name } of sorted) {
    for (let end = name.lastIndexOf('.'); end > 0; end = name.lastIndexOf('.', end - 1)) {
      if (modes.has(name.slice(0, end)))
        refuse('field-name', '/doc/fields', 'overlapping field paths');
    }
  }
  return Object.freeze(sorted);
}

/** @param {Json} rows @param {Map<string, string>} modes @returns {readonly Binding[]} */
function bindings(rows, modes) {
  if (!Array.isArray(rows)) refuse('bindings', '/bindings', 'expected a binding index');
  const seen = new Set();
  const sorted = rows.map((row, index) => {
    const path = `/bindings/${index}`, data = record(row, path, ['elementId', 'slot', 'field', 'mode', 'fallback']);
    const element = own(data, 'elementId'), slot = own(data, 'slot'), field = own(data, 'field');
    if (!id(element)) refuse('element-id', path + '/elementId', 'invalid element id');
    if (slot !== undefined && (typeof slot !== 'string' || !SLOTS.has(slot)))
      refuse('slot', path + '/slot', 'invalid binding slot');
    const fieldMode = typeof field === 'string' && modes.get(field);
    if (!fieldMode) refuse('binding-field', path + '/field', 'undefined field');
    const mode = own(data, 'mode'), fallback = own(data, 'fallback');
    if (mode !== undefined && mode !== fieldMode) refuse('binding-mode', path + '/mode', 'incompatible mode');
    if (fallback !== undefined && typeof fallback !== 'string') refuse('binding-fallback', path, 'invalid fallback');
    const key = `${element.length}:${element}${slot ?? ''}`;
    if (seen.has(key)) refuse('binding-duplicate', path, 'duplicate element and slot binding');
    seen.add(key);
    return /** @type {Binding} */ (data);
  });
  return Object.freeze(sorted.sort((a, b) => order(a.elementId, b.elementId)
    || order(own(a, 'slot') ?? '', own(b, 'slot') ?? '')));
}

/** @param {unknown} input @param {boolean} versionRequired @returns {SpineEnvelope} */
function canonical(input, versionRequired) {
  const root = record(copy(input, '', new Set()), '', ['version', 'doc', 'bindings', 'surfaces']);
  const version = own(root, 'version');
  if (version !== VERSION && (versionRequired || version !== undefined))
    refuse('version', '/version', 'unknown version');
  const doc = record(own(root, 'doc'), '/doc', ['id', 'rev', 'fields']);
  const documentId = own(doc, 'id'), rev = own(doc, 'rev');
  if (!id(documentId)) refuse('doc-id', '/doc/id', 'invalid document id');
  if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0)
    refuse('rev', '/doc/rev', 'expected a non-negative safe integer');

  const manifest = record(own(root, 'surfaces'), '/surfaces', ['web', 'email', 'mail', 'tui']);
  if (Object.hasOwn(manifest, 'email') && Object.hasOwn(manifest, 'mail'))
    refuse('surface-duplicate', '/surfaces/email', 'duplicate Email entry');
  const surfaces = Object.freeze({
    email: record(own(manifest, 'email') ?? own(manifest, 'mail'), '/surfaces/email'),
    tui: record(own(manifest, 'tui'), '/surfaces/tui'),
    web: record(own(manifest, 'web'), '/surfaces/web'),
  });
  const modes = new Map();
  const fieldTable = fields(own(doc, 'fields'), modes);
  return Object.freeze({
    bindings: bindings(own(root, 'bindings'), modes), doc: Object.freeze({ fields: fieldTable, id: documentId, rev }),
    surfaces, version: VERSION,
  });
}

/** Create v1 data. Omitted or null field values are unset. @param {unknown} input */
export function createSpineEnvelope(input) {
  return canonical(input, false);
}

/** Return the first structural finding with a JSON Pointer path, or an empty list.
 * @param {unknown} envelope @returns {readonly Readonly<Finding>[]}
 */
export function validateSpineEnvelope(envelope) {
  try { canonical(envelope, true); } catch (error) {
    if (!(error instanceof SpineError)) throw error;
    return Object.freeze([error.finding]);
  }
  return Object.freeze([]);
}

/** Write keys in string order. @param {Json} data @returns {string} */
function serialize(data) {
  if (Array.isArray(data)) return `[${data.map(serialize).join(',')}]`;
  if (!plain(data)) return JSON.stringify(data);
  return `{${Object.keys(data).sort().map((key) => `${JSON.stringify(key)}:${serialize(own(data, key))}`).join(',')}}`;
}

/** @param {Json} data */
function digest(data) {
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(serialize(data)))
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  return `fnv1a64:${hash.toString(16).padStart(16, '0')}`;
}

/** @param {Json} before @param {Json} after @param {string} path @param {Change[]} changes */
function diff(before, after, path, changes) {
  if (before === after) return;
  if ((Array.isArray(before) && Array.isArray(after)) || (plain(before) && plain(after))) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    for (const key of keys) diff(own(before, key), own(after, key), at(path, key), changes);
  } else {
    changes.push(Object.freeze({
      ...(after !== undefined && { after }), ...(before !== undefined && { before }), path,
    }));
  }
}

/** Compare structure and fingerprint canonical JSON with FNV-1a 64.
 * @param {unknown} left @param {unknown} right
 */
export function compareSpineEnvelopes(left, right) {
  const before = canonical(left, true), after = canonical(right, true);
  /** @type {Change[]} */ const changes = [];
  diff(before, after, '', changes);
  return Object.freeze({
    changes: Object.freeze(changes), equal: changes.length === 0,
    leftDigest: digest(before), rightDigest: digest(after),
  });
}
