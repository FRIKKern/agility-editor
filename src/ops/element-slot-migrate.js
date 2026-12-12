import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';

/** @import {FieldBinding} from '../model/binding.js' */
/** @import {SurfaceIdInput, Tier1SurfaceId} from '../model/surface-id.js' */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {keyof typeof SLOTS} Slot */
/** @typedef {{ blockId: string, slot: Slot, binding: FieldBinding }} Op */
/** @typedef {{ surface: Tier1SurfaceId, ops: readonly Op[], source: Data, rollback?: true }} Plan */

const SLOTS = { title: ['text'], body: ['text', 'rich', 'value'], media: ['media'],
  caption: ['text'], action: ['link'], badge: ['text', 'value'] };
const MODES = { string: 'text', text: 'text', portableDoc: 'rich', image: 'media',
  url: 'link', boolean: 'value', number: 'value' };
const MEDIA = ['image', 'figure', 'media', 'video', 'audio', 'embed'];
const LINKS = ['action', 'link', 'button'];
const ASSETS = ['src', 'alt', 'poster', 'width', 'height', 'sources', 'pixels', 'focalBand', 'animated'];
function own(value, key) {
  const descriptor = value == null ? undefined : Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
}
const put = (value, key, entry) => Object.defineProperty(value, key,
  { value: entry, enumerable: true, writable: true, configurable: true });
const named = (v) => typeof v === 'string' && v !== '' && v === v.trim();
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;

const plain = (value) => !Array.isArray(value) && isDataRecord(value);

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** @returns {never} */
function refuse(code, path, message, findings = [{ code, path, message }]) {
  throw Object.assign(new TypeError(`${path}: ${message}`), { code, findings: freeze(findings) });
}

/** @returns {any} */
function copy(value, path, active = new Set()) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  const list = Array.isArray(value);
  const valid = list ? Object.getPrototypeOf(value) === Array.prototype : plain(value);
  if (!valid || active.has(value) || active.size >= 128) refuse('slot-data', path, 'Invalid data');
  const length = list ? own(value, 'length') : 0;
  if (length && !Object.hasOwn(value, length - 1)) refuse('slot-data', path, 'Sparse array');
  const keys = Reflect.ownKeys(value);
  if (list && keys.length !== length + 1) refuse('slot-data', path, 'Sparse array');
  if (list) keys.pop();
  else keys.sort((a, b) => order(String(a), String(b)));
  const result = list ? [] : Object.create(Object.getPrototypeOf(value));
  active.add(value);
  for (const [index, key] of keys.entries()) {
    const item = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || list && key !== String(index) || !item?.enumerable || !Object.hasOwn(item, 'value'))
      refuse('slot-data', path, 'Invalid data property');
    put(result, key, copy(item.value, `${path}.${key}`, active));
  }
  active.delete(value);
  return result;
}

function record(value, path) {
  if (!plain(value)) refuse('slot-data', path, 'Expected record');
  return value;
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(own(a, k), own(b, k)));
}

function authored(block, type, slot) {
  const slots = own(block, 'slots'), source = slots && Object.hasOwn(slots, slot) ? slots : block;
  let value = own(source, slot);
  const payload = slot === 'action' ? 'href' : slot === 'media' ? 'src' : 'value';
  if (Object.hasOwn(source, slot)) return plain(value) ? { ...value } : value === undefined ? {} : { [payload]: value };
  const content = own(block, 'content'), text = own(block, 'text');
  if (slot === 'action') {
    const href = own(block, 'href') ?? content, label = own(block, 'label') ?? text;
    return { ...(href !== undefined && { href }), ...(label !== undefined && { label }) };
  }
  if (slot === 'media') {
    const raw = own(block, 'child') ?? content;
    const data = { type };
    for (const key of ASSETS) if (Object.hasOwn(block, key)) put(data, key, own(block, key));
    return { ...data, ...(typeof raw === 'string' ? { src: raw } : raw) };
  }
  value = slot === 'title' ? own(block, 'heading') ?? (type === 'heading' ? text ?? content : undefined)
    : content ?? text;
  return value === undefined ? {} : plain(value) ? { ...value } : { value };
}

function context(input) {
  const state = record(copy(input, 'state'), 'state'), doc = record(own(state, 'doc'), 'doc');
  const rows = own(record(own(state, 'schema'), 'schema'), 'fields'), fields = new Map(), blocks = new Map();
  if (!Array.isArray(rows)) refuse('field-schema', 'schema.fields', 'Expected fields');
  for (const row of rows) {
    const name = own(row, 'name'), type = own(row, 'type');
    if (!plain(row) || !fieldPath(name) || !isFieldType(type) || fields.has(name))
      refuse('field-schema', 'schema.fields', 'Bad field definition');
    fields.set(name, { name, type, title: '' });
  }
  const entries = [];
  function visit(list, path, items = false) {
    if (!Array.isArray(list)) refuse('slot-block', path, 'Expected blocks');
    for (const [i, value] of list.entries()) {
      const at = `${path}[${i}]`, block = record(value, at), slots = own(block, 'slots');
      const id = own(block, 'id'), type = own(block, 'type');
      if ((!items || id !== undefined) && (!named(id) || blocks.has(id)) ||
        (!items || type !== undefined) && !named(type)) refuse('slot-block', at, 'Invalid block identity');
      if (slots !== undefined) record(slots, `${at}.slots`);
      if (id !== undefined) blocks.set(id, block);
      entries.push({ block, id, type, path: at });
      const children = own(block, 'blocks'), listItems = own(slots, 'items') ?? own(block, 'items');
      if (children !== undefined) visit(children, `${at}.blocks`);
      if (Array.isArray(listItems)) visit(listItems, `${at}.items`, true);
    }
  }
  visit(own(record(own(state, 'section'), 'section'), 'blocks'), 'section.blocks');
  return { state, doc, fields, blocks, entries };
}

/** @param {ReturnType<typeof context>} ctx */
function inspect({ doc, fields, entries }) {
  const findings = [];
  /** @type {Op[]} */ const ops = [];
  const report = (code, path, message) => findings.push({ code, path, message });
  function check(binding, path, type, slot) {
    const field = own(binding, 'field'), parts = fieldPath(field), def = fields.get(field);
    if (!plain(binding) || Object.keys(binding).some((key) => !['field', 'mode', 'fallback'].includes(key)) || !parts)
      return void report('binding-path', path, 'Invalid binding or field path');
    if (!def) return void report('binding-field', path, 'Missing field');
    const inferred = MODES[def.type], contract = own(BLOCK_CONTRACTS, type);
    const data = { field, mode: own(binding, 'mode'), fallback: own(binding, 'fallback') };
    const invalid = bindingFinding({ id: '', type, binding: data }, { type: '', fields: [def] }, path);
    if (invalid) return void findings.push(invalid);
    if (!SLOTS[slot].includes(inferred) || contract && !contract.bindingModes.includes(inferred))
      return void report('binding-type', path, 'Incompatible field type');
    let value = doc;
    for (const key of parts) {
      if (value != null && !plain(value)) return void report('binding-value', path, 'Invalid field parent');
      value = own(value, key);
    }
    if (value != null && !acceptsFieldValue(def.type, value)) return void report('binding-value', path, 'Wrong value');
    return /** @type {FieldBinding} */ ({ ...binding, mode: inferred });
  }
  for (const { block, id, type, path } of entries) {
    const root = own(block, 'binding'), declared = own(root, 'mode'), slots = own(block, 'slots');
    const target = MEDIA.includes(type) || declared === 'media' ? 'media'
      : LINKS.includes(type) || declared === 'link' ? 'action'
        : ['heading', 'hero'].includes(type) ? 'title' : type === 'badge' ? 'badge' : 'body';
    const start = findings.length;
    for (const name of new Set([...Object.keys(slots ?? {}), ...Object.keys(SLOTS), 'items'])) {
      const nested = slots !== undefined && Object.hasOwn(slots, name), direct = Object.hasOwn(block, name);
      const at = `${path}${nested ? '.slots' : ''}.${name}`, value = own(nested ? slots : block, name);
      const binding = own(value, 'binding');
      if (nested && direct || binding !== undefined && name === target && root !== undefined)
        report('slot-conflict', at, 'Conflicting slot');
      else if (Object.hasOwn(SLOTS, name)) {
        if (binding !== undefined) check(binding, `${at}.binding`, 'slot', name);
      } else if (name !== 'items' || value !== undefined && !Array.isArray(value))
        report('binding-slot', at, 'Invalid binding slot');
    }
    if (root === undefined) continue;
    const at = `${path}.binding`;
    if (id === undefined || type === undefined || type === 'section' || type === 'cards') {
      report('binding-slot', at, 'No bindable primary slot');
      continue;
    }
    const binding = check(root, at, type, target);
    if (!binding || findings.length !== start) continue;
    if (own(authored(block, type, target), 'binding') !== undefined) report('slot-conflict', at, 'Conflicting slot');
    else ops.push({ blockId: id, slot: target, binding });
  }
  return { ops: ops.sort((a, b) => order(a.blockId, b.blockId)), findings };
}

/** List migrations and findings. @param {unknown} docState */
export function auditLegacyBindings(docState) { return freeze(inspect(context(docState))); }

/** @param {unknown} docState @param {{surface?: SurfaceIdInput}} [options] @returns {Plan} */
export function planSlotMigration(docState, options = {}) {
  const selected = own(record(copy(options, 'options'), 'options'), 'surface');
  const surface = normalizeSurfaceId(selected === undefined ? 'web' : selected);
  const ctx = context(docState), { ops, findings } = inspect(ctx);
  if (findings.length) refuse(findings[0].code, findings[0].path, findings[0].message, findings);
  return freeze({ surface, ops, source: ctx.state });
}

function migrate({ state, blocks }, ops) {
  for (const { blockId, slot, binding } of ops) {
    const block = blocks.get(blockId), slots = own(block, 'slots') ?? {};
    put(slots, slot, { ...authored(block, own(block, 'type'), slot), binding });
    put(block, 'slots', slots);
    delete block.binding;
    delete block[slot];
  }
  return state;
}

/** @template T @param {T} docState @param {Plan} plan @returns {{state: T, inverse: Plan}}
 */
export function applySlotMigration(docState, plan) {
  const data = record(copy(plan, 'plan'), 'plan'), surface = normalizeSurfaceId(own(data, 'surface'));
  const rollback = own(data, 'rollback'), source = own(data, 'source'), ctx = context(source);
  const { ops, findings } = inspect(ctx);
  if (findings.length || !same(ops, own(data, 'ops')) || rollback !== undefined && rollback !== true)
    refuse('slot-stale', 'plan', 'Invalid plan');
  const actual = copy(docState, 'state'), migrated = migrate(ctx, ops);
  if (!same(actual, rollback ? migrated : source)) refuse('slot-stale', 'state', 'Document changed');
  const inverse = { surface, ops, source, ...(!rollback && { rollback: /** @type {const} */ (true) }) };
  return freeze({ state: rollback ? source : migrated, inverse });
}
