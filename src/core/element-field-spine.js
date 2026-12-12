import { acceptsFieldValue, bindingFinding, fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { OpRefused } from '../ops/place.js';

const MODE = { string: 'text', text: 'text', portableDoc: 'rich', image: 'media', url: 'link',
  boolean: 'value', number: 'value' };
const SLOTS = { title: ['text'], subtitle: ['text'], body: ['text', 'rich', 'value'], media: ['media'],
  caption: ['text'], action: ['link'], cta: ['link'], badge: ['text', 'value'], meta: ['text', 'value'], items: [] };
const snapshots = new WeakMap();
const { freeze, keys, hasOwn, getOwnPropertyDescriptor: descriptor } = Object;

function own(data, key) {
  const entry = data == null ? undefined : descriptor(data, key);
  return entry && hasOwn(entry, 'value') ? entry.value : undefined;
}

/** @returns {never} */
function refuse(code, path) {
  throw new OpRefused(code, `${code} at ${path}`);
}
const badData = (path) => refuse('spine-data', path);

/** @returns {any} */
function copy(value, path, active = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (Number.isFinite(value)) return value + 0;
  const list = Array.isArray(value);
  if (active.has(value) || (list ? Object.getPrototypeOf(value) !== Array.prototype : !isDataRecord(value))
    || Object.getOwnPropertySymbols(value).length) badData(path);
  const names = Object.getOwnPropertyNames(value);
  if (list && (names.pop() !== 'length' || names.length !== own(value, 'length'))) badData(path);
  active.add(value);
  const entries = (list ? names : names.sort()).map((key, i) => {
    const entry = descriptor(value, key);
    if (!entry?.enumerable || !hasOwn(entry, 'value') || (list && key !== String(i))) badData(path);
    return [key, copy(entry.value, `${path}.${key}`, active)];
  });
  active.delete(value);
  return freeze(list ? entries.map(([, child]) => child) : Object.fromEntries(entries));
}

const record = (value, path) => isDataRecord(value) ? value : badData(path);
const list = (value, path) => Array.isArray(value) ? value : badData(path);
const surfaceId = (id) => isTier1Surface(id) ? normalizeSurfaceId(id) : refuse('surface', 'surface');

function fieldIndex(schema) {
  if (!fieldPath(own(schema, 'type'))) refuse('field-schema', 'schema.type');
  const fields = new Map();
  for (const field of list(own(schema, 'fields'), 'schema.fields')) {
    const name = own(field, 'name'), type = own(field, 'type');
    if (!fieldPath(name) || fields.has(name) || typeof type !== 'string' || !hasOwn(MODE, type)
      || typeof own(field, 'title') !== 'string'
      || ['required', 'readOnly'].some((key) => ![undefined, true, false].includes(own(field, key))))
      refuse('field-schema', 'schema.fields');
    fields.set(name, field);
  }
  return fields;
}

const fieldAt = (fields, name) => fields.get(name) ?? refuse('binding-field', 'field');

function stored(doc, parts) {
  for (const key of parts) doc = doc == null ? null : own(record(doc, 'doc'), key);
  return doc ?? null;
}

function resolveFields(doc, fields) {
  const values = new Map(), active = new Set();
  function read(name) {
    if (values.has(name)) return values.get(name);
    if (active.has(name)) refuse('field-cycle', name);
    const field = fields.get(name), type = own(field, 'type'), from = own(field, 'deriveFrom');
    const parts = fieldPath(name);
    if (parts.slice(1).some((_, i) => fields.has(parts.slice(0, i + 1).join('.')))) refuse('field-schema', name);
    let value = stored(doc, parts);
    if (from !== undefined) {
      const source = own(fieldAt(fields, from), 'type');
      if (source !== type && !(MODE[source] === 'text' && MODE[type] === 'text')) refuse('binding-type', name);
      if (value !== null) refuse('binding-value', name);
      active.add(name);
      value = read(from);
      active.delete(name);
    }
    const empty = value === null || (typeof value === 'string' && !value.trim())
      || (type === 'portableDoc' && !own(own(value, 'blocks'), 'length'));
    if ((empty && own(field, 'required')) || (value !== null && !acceptsFieldValue(type, value)))
      refuse('binding-value', name);
    values.set(name, value);
    return value;
  }
  return freeze(Object.fromEntries([...fields.keys()].sort().map((name) => [name, read(name)])));
}

function rootSlot(type, mode) {
  if (mode === 'media' || ['image', 'figure', 'media', 'video', 'audio', 'embed'].includes(type)) return 'media';
  if (mode === 'link' || ['action', 'link', 'button', 'cta'].includes(type)) return 'action';
  if (type === 'heading' || type === 'hero') return 'title';
  return type === 'badge' ? 'badge' : 'body';
}

function routes(surfaces) {
  const ids = keys(record(surfaces, 'surfaces')).map(surfaceId);
  if (new Set(ids).size !== ids.length) refuse('surface', 'email');
  const bindings = [];
  for (const surface of TIER1_SURFACE_IDS) {
    if (!ids.includes(surface)) continue;
    const input = record(own(surfaces, hasOwn(surfaces, surface) ? surface : 'mail'), surface);
    const seen = new Set();
    function visit(block, path, locked = false, item = false) {
      record(block, path);
      const id = own(block, 'id') ?? (item && path), type = own(block, 'type') ?? (item && 'item');
      if (typeof id !== 'string' || !id.trim() || seen.has(id) || typeof type !== 'string' || !type.trim())
        refuse('block-id', path);
      seen.add(id);
      const at = { surface, id, path };
      const readOnly = locked || own(block, 'readOnly') === true || own(block, 'editable') === false;
      const root = own(block, 'binding'), target = rootSlot(type, own(root, 'mode'));
      const slots = hasOwn(block, 'slots') ? record(own(block, 'slots'), path) : {};
      const refs = new Set([block, own(block, 'intent')].flatMap((data) =>
        list(own(data, 'boundFieldRefs') ?? [], path)));
      for (const entry of list(own(block, 'boundFields') ?? [], path)) refs.add(own(own(entry, 'field'), 'name'));
      if (keys(slots).some((slot) => !hasOwn(SLOTS, slot))) refuse('binding-slot', path);
      for (const slot of keys(SLOTS)) {
        const nested = own(slots, slot), flat = own(block, slot);
        const inline = own(nested ?? flat, 'binding');
        const legacy = root !== undefined && slot === target, binding = legacy ? root : inline;
        if ((nested !== undefined && flat !== undefined) || (legacy && inline !== undefined))
          refuse('binding-slot', path);
        if (binding === undefined) continue;
        if (!SLOTS[slot].length) refuse('binding-type', path);
        const field = own(record(binding, path), 'field');
        refs.delete(field);
        bindings.push(freeze({ ...at, slot, field, binding, type: legacy ? type : null, readOnly }));
      }
      for (const field of refs) bindings.push(freeze({ ...at, slot: null, field }));
      for (const key of ['blocks', 'items']) {
        const children = (key === 'items' ? own(slots, key) : undefined) ?? own(block, key);
        if (children !== undefined) list(children, path).forEach((child, i) =>
          visit(child, `${path}.${key}[${i}]`, readOnly, key === 'items'));
      }
    }
    if (surface === 'email' && !hasOwn(input, 'blocks')) list(own(input, 'chunks'), surface).forEach((chunk, i) =>
      list(own(chunk, 'nodes'), surface).forEach((node, j) => visit({ ...record(own(node, 'content'), surface),
        id: own(node, 'id'), type: own(node, 'sourceType'), intent: own(node, 'intent'),
        boundFields: own(node, 'boundFields') }, `email.chunks[${i}].nodes[${j}]`)));
    else {
      const nodes = surface === 'tui' && !hasOwn(input, 'blocks'), key = nodes ? 'nodes' : 'blocks';
      list(own(input, key), surface).forEach((entry, i) => {
        const path = `${surface}.${key}[${i}]`;
        if (nodes) visit(own(entry, 'block'), path + '.block', own(entry, 'editable') === false);
        else visit(entry, path);
      });
    }
  }
  return freeze(bindings);
}

function audit(doc, schema, fields, bindings) {
  for (const { slot, field, path, binding, type, id } of bindings) {
    const expected = MODE[own(fieldAt(fields, field), 'type')];
    if (slot === null) continue;
    const mode = own(binding, 'mode'), fallback = own(binding, 'fallback');
    if (fallback !== undefined && typeof fallback !== 'string') refuse('binding-fallback', path);
    if (!SLOTS[slot].includes(expected) || (mode !== undefined && mode !== expected)
      || (type && bindingFinding({ type, id, binding: { field, mode, fallback } }, schema, path)))
      refuse('binding-type', path);
  }
  const spine = freeze({ doc, schema, bindings, values: resolveFields(doc, fields) });
  snapshots.set(spine, fields);
  return spine;
}

/** Audit document data, including field aliases. */
export function buildElementFieldSpine(input) {
  const data = copy(input, 'spine');
  const doc = record(own(data, 'doc'), 'doc'), schema = own(data, 'schema');
  return audit(doc, schema, fieldIndex(schema), routes(own(data, 'surfaces')));
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const names = keys(a);
  return names.length === keys(b).length && names.every((key) => hasOwn(b, key) && same(own(a, key), own(b, key)));
}

function store(doc, /** @type {string[]} */ [key, ...rest], value) {
  return freeze({ ...doc, [key]: rest.length ? store(own(doc, key), rest, value) : value });
}

/** Plan field and Element edits with an optional replacement schema.
 * @param {ReturnType<typeof buildElementFieldSpine>} spine @param {unknown} edits @param {unknown} [nextSchema]
 */
export function planElementFieldPropagation(spine, edits, nextSchema) {
  const previous = snapshots.get(spine);
  if (!previous) badData('spine');
  const { bindings, values, schema: current } = spine;
  const schema = nextSchema === undefined ? current : copy(nextSchema, 'schema');
  const fields = schema === current ? previous : fieldIndex(schema), pending = new Map();
  for (const edit of list(copy(edits, 'edits'), 'edits')) {
    const kind = own(edit, 'kind');
    let name = own(edit, 'field');
    if (kind === 'element') {
      const surface = surfaceId(own(edit, 'surface'));
      const slot = own(edit, 'slot'), id = own(edit, 'id');
      const route = slot && bindings.find((b) => b.surface === surface && b.id === id && b.slot === slot);
      if (!route) refuse('binding-slot', 'edits');
      if (route.readOnly) refuse('readonly', route.path);
      name = route.field;
    } else if (kind !== 'field') refuse('op', 'edits');
    const field = fieldAt(fields, name), value = own(edit, 'value');
    if (own(field, 'deriveFrom') !== undefined || (kind === 'element' && own(field, 'readOnly')))
      refuse('readonly', name);
    if (value === undefined || (value === null && own(field, 'required'))) refuse('binding-value', name);
    if (pending.has(name) && !same(pending.get(name), value)) refuse('binding-conflict', name);
    pending.set(name, value);
  }
  const writes = [];
  let doc = spine.doc;
  for (const field of [...pending.keys()].sort()) {
    const parts = fieldPath(field), value = pending.get(field);
    if (same(stored(doc, parts), value)) continue;
    doc = store(doc, parts, value);
    writes.push(freeze({ field, value }));
  }
  const next = audit(doc, schema, fields, bindings);
  const updates = bindings.filter(({ field }) => !same(previous.get(field), fields.get(field)) ||
    !same(own(values, field), own(next.values, field))).map((route) => {
    const value = own(next.values, route.field) ?? own(own(route, 'binding'), 'fallback') ?? null;
    return freeze({ ...route, kind: 'projection', value, definition: fields.get(route.field) });
  });
  return freeze({ spine: next, writes: freeze(writes), updates: freeze(updates) });
}
