import { acceptsFieldValue, fieldPath, isFieldType } from '../../src/model/binding.js';
import { FieldFormatError, formatFieldValue } from '../../src/model/field-format.js';
import { isDataRecord } from '../../src/model/intent.js';
import { isTier1Surface, TIER1_SURFACE_IDS } from '../../src/model/surface-id.js';

/** @typedef {import('../../src/model/field-format.js').FieldFormat} FieldFormat */
/** @typedef {{ elementId: string, field: string, slot: string }} Ref */
/** @typedef {Readonly<Partial<Ref> & { code: string, path: string, expected?: string, actual?: string }>} Failure */
/** @typedef {Readonly<{status: 'pass' | 'fail', bindings: number, failures: readonly Failure[]}>} Verdict */
/** @typedef {(code: string, path: string, details?: Omit<Failure, 'code' | 'path'>) => void} Fail */

// Items have no binding mode.
const modes = { string: 'text', text: 'text', date: 'text', email: 'text', enum: 'text', list: 'text',
  portableDoc: 'rich', 'rich-text': 'rich', image: 'media', url: 'link', boolean: 'value', number: 'value',
  currency: 'value' };
const slots = { title: ['text'], body: ['text', 'rich', 'value'], caption: ['text'], badge: ['text', 'value'],
  media: ['media'], action: ['link'] };
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const plain = (value) => !Array.isArray(value) && isDataRecord(value);

function dataSlot(object, key) {
  const desc = Object.getOwnPropertyDescriptor(object, key);
  return desc?.enumerable && Object.hasOwn(desc, 'value') ? desc : undefined;
}

const own = (value, key) => plain(value) ? dataSlot(value, key)?.value : undefined;
const record = (value) => plain(value) && Reflect.ownKeys(value).every((key) =>
  typeof key === 'string' && dataSlot(value, key));
const present = (value) => typeof value === 'string' && value.trim() !== '';

function arrayKeys(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return;
  const length = Object.getOwnPropertyDescriptor(value, 'length').value;
  if (length && (!dataSlot(value, 0) || !dataSlot(value, length - 1))) return;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length') return;
  if (keys.every((key, index) => key === String(index) && dataSlot(value, key))) return keys;
}

/** @param {Fail} fail */
function* rows(value, path, fail) {
  const keys = arrayKeys(value);
  if (!keys) return fail('invalid-list', path);
  for (const key of keys) {
    const at = `${path}[${String(key)}]`;
    const row = dataSlot(value, key).value;
    if (record(row)) yield /** @type {const} */ ([row, at]);
    else fail('invalid-row', at);
  }
}

function dataTree(value) {
  const stack = [[value, false]], seen = new Map();
  while (stack.length) {
    const [node, leave] = stack.pop();
    if (node == null || typeof node === 'string' || typeof node === 'boolean' || Number.isFinite(node)) continue;
    if (leave) { seen.set(node, true); continue; }
    if (seen.get(node)) continue;
    if (seen.has(node)) return false;
    const keys = Array.isArray(node) ? arrayKeys(node) : record(node) ? Object.keys(node) : undefined;
    if (!keys) return false;
    seen.set(node, false);
    stack.push([node, true]);
    for (const key of keys) stack.push([dataSlot(node, key).value, false]);
  }
  return true;
}

function expectedValues(type, value, format, fallback) {
  if (!dataTree(value) || (isFieldType(type) && !acceptsFieldValue(type, value))) return 'invalid-field-value';
  if (format === undefined && (type === 'string' || type === 'text')) return [value, value, value];
  if (type === 'image') {
    if (format !== undefined) return 'invalid-format';
    const src = typeof value === 'string' ? value : own(value, 'src');
    return [src, src, own(value, 'alt') ?? fallback ?? src];
  }
  if (format !== undefined && !(record(format) && dataTree(format))) return 'invalid-format';
  const chosen = /** @type {FieldFormat} */ ({ fallback, ...(format ?? { type }) });
  try {
    const type = own(chosen, 'type');
    if (type === 'portableDoc' && !acceptsFieldValue(type, value)) return 'invalid-field-value';
    const blank = ['portableDoc', 'rich-text'].includes(type) || type === 'list' && arrayKeys(value)?.length === 0;
    if (!blank && !formatFieldValue(value, { ...chosen, fallback: '', maxWidth: undefined }))
      return 'invalid-field-value';
    if (type === 'rich-text' && typeof value !== 'string' && typeof value !== 'object') return 'invalid-field-value';
    return TIER1_SURFACE_IDS.map((surface) => formatFieldValue(value, chosen, surface));
  } catch (error) {
    if (error instanceof FieldFormatError) return 'invalid-format';
    throw error;
  }
}

/** @typedef {{ ref: Ref, expected?: string[] }} Binding */
/** @typedef {{ fields: Map<string, string>, doc: unknown, formats: unknown, fail: Fail }} Context */
const keyFor = (id, slot) => JSON.stringify([id, slot]);

/** @param {Context} ctx @param {Map<string, Binding>} bindings */
function addBinding(binding, elementId, slot, at, ctx, bindings) {
  const { fields, doc, formats, fail } = ctx;
  const field = own(binding, 'field'), declared = own(binding, 'mode'), fallback = own(binding, 'fallback');
  const path = fieldPath(field);
  if (!path || !record(binding) || (fallback !== undefined && typeof fallback !== 'string'))
    return fail('invalid-binding', at, { elementId, slot });
  const ref = { elementId, field, slot }, key = keyFor(elementId, slot);
  if (bindings.has(key)) return fail('duplicate-binding', at, ref);
  /** @type {Binding} */ const source = { ref };
  bindings.set(key, source);
  const allowed = own(slots, slot);
  if (!allowed) return fail('structural-slot', at, ref);
  const type = fields.get(field);
  if (!type) return fail('orphan-binding', at, ref);
  const mode = own(modes, type);
  if ((declared !== undefined && declared !== mode) || !allowed.includes(mode)) return fail('binding-mode', at, ref);
  const value = path.reduce(own, doc);
  if (value == null) return fail('orphan-binding', at, ref);
  const expected = expectedValues(type, value, own(formats, field), fallback);
  if (typeof expected === 'string') fail(expected, at, ref);
  else source.expected = expected;
}

/** @param {Context} ctx */
function authoredBindings(elements, ctx) {
  /** @type {Map<string, Binding>} */ const bindings = new Map();
  const ids = new Set();
  const { fail } = ctx;
  for (const [row, at] of rows(elements, 'elements', fail)) {
    const id = own(row, 'id'), type = own(row, 'type'), binding = own(row, 'binding'), authored = own(row, 'slots');
    if (!present(id) || !present(type) || ids.has(id)) { fail('invalid-element', at); continue; }
    ids.add(id);
    if (binding !== undefined) {
      const mode = own(binding, 'mode');
      const slot = ['cards', 'section'].includes(type) ? 'items'
        : ['image', 'figure', 'media', 'video', 'audio', 'embed'].includes(type) || mode === 'media' ? 'media'
        : ['action', 'link', 'button'].includes(type) || mode === 'link' ? 'action'
        : ['heading', 'hero'].includes(type) ? 'title' : type === 'badge' ? 'badge' : 'body';
      addBinding(binding, id, slot, `${at}.binding`, ctx, bindings);
    }
    if (authored === undefined) continue;
    const path = `${at}.slots`;
    if (!record(authored)) { fail('invalid-slots', path); continue; }
    for (const name of Object.keys(authored).sort()) {
      const slot = own(authored, name), inline = own(slot, 'binding');
      if (slot && typeof slot === 'object' && !(Array.isArray(slot) ? arrayKeys(slot) : record(slot)))
        fail('invalid-slot', path, { elementId: id, slot: name });
      else if (inline !== undefined) addBinding(inline, id, name, path, ctx, bindings);
    }
  }
  if (!bindings.size) fail('empty-bindings', 'elements');
  return bindings;
}

/** @param {Map<string, Binding>} bindings @param {Fail} fail */
function compare(captures, surface, index, bindings, fail) {
  const path = `surfaces.${surface}`, seen = new Set();
  for (const [row, at] of rows(captures, path, fail)) {
    const elementId = own(row, 'elementId'), slot = own(row, 'slot'), field = own(row, 'field');
    if (!present(elementId) || !present(slot) || !fieldPath(field)) { fail('invalid-capture', at); continue; }
    const ref = { elementId, slot, field }, key = keyFor(elementId, slot), bound = bindings.get(key);
    if (seen.has(key)) { fail('duplicate-capture', at, ref); continue; }
    seen.add(key);
    const expected = bound?.expected?.[index], actual = own(row, 'value');
    if (!Object.hasOwn(slots, slot)) fail('structural-slot', at, ref);
    else if (!bound) fail('orphan-capture', at, ref);
    else if (field !== bound.ref.field) fail('field-drift', at, ref);
    else if (typeof actual !== 'string') fail('invalid-rendered-value', at, ref);
    else if (expected !== undefined && actual !== expected) fail('value-drift', at, { ...ref, expected, actual });
  }
  for (const [key, { ref, expected }] of bindings) {
    if (!seen.has(key)) fail('missing-capture', path, { ...ref, expected: expected?.[index] });
  }
}

/**
 * Input is { doc, schema: { fields }, elements, surfaces }. List elements flat, including children.
 * Surface rows are { elementId, slot, field, value }. Images use src or, on TUI, alt when available.
 * Options accept { formats } by field path. @returns {Verdict}
 */
export function judgeFieldParity(input, options = {}) {
  /** @type {Failure[]} */ const failures = [];
  /** @type {Fail} */
  const fail = (code, path, details) => { failures.push(Object.freeze({ code, path, ...details })); };
  const doc = own(input, 'doc'), schema = own(input, 'schema'), surfaces = own(input, 'surfaces');
  const formats = own(options, 'formats'), fields = new Map();
  for (const [key, value] of Object.entries({ input, doc, schema, options, surfaces })) {
    if (!record(value)) fail(`invalid-${key}`, key);
  }
  if (formats !== undefined && !record(formats)) fail('invalid-formats', 'options.formats');
  for (const [row, at] of rows(own(schema, 'fields'), 'schema.fields', fail)) {
    const name = own(row, 'name'), type = own(row, 'type');
    if (!fieldPath(name) || !present(type) || !own(modes, type) || fields.has(name)) fail('invalid-field', at);
    else fields.set(name, type);
  }
  const bindings = authoredBindings(own(input, 'elements'), { doc, fields, formats, fail });
  const surfaceKeys = plain(surfaces) ? Reflect.ownKeys(surfaces) : [];
  if (surfaceKeys.some((key) => !isTier1Surface(key))) fail('unexpected-surface', 'surfaces');
  const email = surfaceKeys.includes('email');
  if (email && surfaceKeys.includes('mail')) fail('surface-alias-conflict', 'surfaces');
  TIER1_SURFACE_IDS.forEach((surface, index) => {
    compare(own(surfaces, surface === 'email' && !email ? 'mail' : surface), surface, index, bindings, fail);
  });
  return Object.freeze({ status: failures.length ? 'fail' : 'pass', bindings: bindings.size,
    failures: Object.freeze(failures) });
}

export function assertZeroFieldDrift(input, options) {
  const verdict = judgeFieldParity(input, options);
  if (verdict.status === 'fail')
    throw Object.assign(new Error(formatFieldParityReport(verdict)), { code: 'FIELD_PARITY_DRIFT', verdict });
  return verdict;
}

export function formatFieldParityReport(verdict) {
  const invalid = () => { throw new TypeError('Invalid field parity verdict'); };
  const bindings = own(verdict, 'bindings'), lines = [];
  if (!Number.isSafeInteger(bindings) || bindings < 0) invalid();
  for (const [row] of rows(own(verdict, 'failures'), 'failures', invalid)) {
    const code = own(row, 'code'), path = own(row, 'path');
    if (typeof code !== 'string' || typeof path !== 'string' || /[^ -~]/.test(code + path)) invalid();
    lines.push(`- ${code} at ${path}`);
  }
  const heading = `Field parity ${lines.length ? 'FAIL' : 'PASS'} (${bindings} bindings, ${lines.length} failures)`;
  return [heading, ...lines].join('\n');
}
