import { fieldPath, isFieldType, isRecord } from '../model/binding.js';
import { describeTier1Surface, isTier1Surface } from '../model/surface-id.js';
import { availableFieldName, bindingSlot, fieldSlug } from './field-suggest.js';

/** @import { FieldSchema, FieldBinding } from '../model/binding.js' */
/** @import { SurfaceIdInput, Tier1SurfaceId } from '../model/surface-id.js' */
/** @import { BindingOp } from '../ops/binding.js' */
/** @typedef {Readonly<FieldSchema>} Field */
/** @typedef {NonNullable<FieldBinding['mode']>} Mode */
/** @typedef {'heading' | 'text' | 'media' | 'action' | 'portableDoc'} Slot */
/** @typedef {{ fields: readonly FieldSchema[], readOnly?: boolean }} DocumentFields */
/** @typedef {{ slot: Slot, query?: string, surface?: SurfaceIdInput, label?: string, readOnly?: boolean,
 *   values?: Record<string, unknown> }} Context */
/** @typedef {'exact' | 'prefix' | 'compatible'} Match */
/** @typedef {Readonly<{ field: Field, reference: string, mode: Mode, surface: Tier1SurfaceId }>} Row */
/** @typedef {Row & Readonly<{ kind: 'field', match: Match }>} Existing */
/** @typedef {Row & Readonly<{ kind: 'new', label: '+ New field' }>} NewField */
/** @typedef {Existing | NewField} Suggestion */
/** @typedef {Readonly<{ kind: Suggestion['kind'], field: Pick<Field, 'name' | 'type'> }>} Choice */
/** @typedef {Readonly<{ suggestion: Suggestion, forward: readonly Readonly<BindingOp>[] }>} Plan */

/** @type {Map<string, ReturnType<typeof bindingSlot>>} */
const slots = new Map([
  ['heading', bindingSlot({ id: '', type: 'heading' })],
  ['text', bindingSlot({ id: '', type: 'paragraph' })],
  ['media', bindingSlot({ id: '', type: 'image' })],
  ['action', bindingSlot({ id: '', type: 'action' })],
  ['portableDoc', bindingSlot({ id: '', type: 'rich-text', content: { blocks: [] } })],
]);

const ACCESSOR = Symbol('accessor');
const EMPTY = Object.freeze([]);

/** @param {unknown} object @param {string} key @returns {unknown} */
function own(object, key) {
  if (object === null || typeof object !== 'object') return;
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor) return Object.hasOwn(descriptor, 'value') ? descriptor.value : ACCESSOR;
}

/** @param {unknown} value @returns {value is string} */
const isText = (value) => typeof value === 'string';

/** @param {unknown} doc */
function readFields(doc) {
  const fields = own(doc, 'fields');
  if (!Array.isArray(fields)) return;
  /** @type {Map<string, Field | null>} */
  const byName = new Map();
  /** @type {Set<string>} */
  const occupied = new Set();
  const length = own(fields, 'length');
  if (typeof length !== 'number') return;
  // Sparse arrays and inherited indices cannot stand in for the schema's own entries.
  for (const index of Object.getOwnPropertyNames(fields)) {
    if (!/^(0|[1-9]\d*)$/.test(index) || Number(index) >= length) continue;
    const entry = own(fields, index);
    if (!isRecord(entry)) continue;
    const name = own(entry, 'name');
    const parts = fieldPath(name);
    if (!isText(name) || !parts) continue;
    occupied.add(parts[0].toLowerCase());
    const type = own(entry, 'type'), title = own(entry, 'title'), required = own(entry, 'required');
    const valid = !byName.has(name) && isFieldType(type) && (title === undefined || isText(title))
      && (required === undefined || typeof required === 'boolean');
    byName.set(name, valid ? Object.freeze({ name, type, title: isText(title) ? title : name,
      ...(typeof required === 'boolean' && { required }) }) : null);
  }
  return { fields: [...byName.values()].filter((field) => field !== null), occupied };
}

/** @param {unknown} key */
function slotFor(key) {
  return isText(key) ? slots.get(key) : undefined;
}

/** @param {readonly Field[]} fields @param {ReturnType<typeof bindingSlot>} slot */
function compatible(fields, slot) {
  return fields.filter((field) => slot.types.includes(field.type) && slot.modeFor(field));
}

/**
 * Return compatible field descriptors in schema order. The document may be a binding schema.
 * @param {DocumentFields} doc @param {Slot} slot @returns {readonly Field[]}
 */
export function filterCompatibleFields(doc, slot) {
  const profile = slotFor(slot);
  const source = profile && readFields(doc);
  return source ? Object.freeze(compatible(source.fields, profile)) : EMPTY;
}

/** @param {Field} field @param {string} query @param {string} slug */
function affinity(field, query, slug) {
  if (!query) return 0;
  const path = field.name.toLowerCase();
  if (path === query) return 3;
  if (query.includes('.')) return Number(path.startsWith(query));
  if (!slug) return 0;
  const keys = [fieldSlug(field.name), fieldSlug(field.name.split('.').at(-1)), fieldSlug(field.title)];
  if (keys.includes(slug)) return 2;
  return Number(path.startsWith(query) || keys.some((key) => key.startsWith(slug)));
}

/** @param {string} a @param {string} b */
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** @param {unknown} object */
function editable(object) {
  const readOnly = own(object, 'readOnly');
  return readOnly === undefined || readOnly === false;
}

/**
 * Rank an inline query such as `doc.hero.t` or a bare field search. Exact paths lead, followed by exact names
 * or titles, prefixes and other compatible fields. Within a rank, use slot type preference and path order.
 * Web and TUI can propose a new field from the query or slot label. Email supports existing bindings.
 * @param {DocumentFields} doc @param {Context} context @returns {readonly Suggestion[]}
 */
export function rankFieldSuggestions(doc, context) {
  const slot = slotFor(own(context, 'slot'));
  const surfaceId = own(context, 'surface');
  const query = own(context, 'query');
  if (!slot || (surfaceId !== undefined && !isTier1Surface(surfaceId))
    || (query !== undefined && !isText(query))) return EMPTY;
  const { id: surface, capabilities } = describeTier1Surface(surfaceId === undefined ? 'web' : surfaceId);
  const source = readFields(doc);
  if (!source || !capabilities.fieldBinding) return EMPTY;

  const input = (isText(query) ? query.trim().replace(/^doc\./i, '') : '').trim();
  const slug = fieldSlug(input);
  const normalized = input.toLowerCase();
  const matches = compatible(source.fields, slot).map((field) => ({ field, rank: affinity(field, normalized, slug) }));
  matches.sort((a, b) => b.rank - a.rank || slot.types.indexOf(a.field.type) - slot.types.indexOf(b.field.type)
    || compare(a.field.name, b.field.name));

  /** @type {Suggestion[]} */
  const rows = matches.map(({ field, rank }) => Object.freeze({ kind: 'field', field, surface,
    reference: `doc.${field.name}`, mode: slot.modeFor(field),
    match: rank >= 2 ? 'exact' : rank === 1 ? 'prefix' : 'compatible' }));

  const label = own(context, 'label'), values = own(context, 'values');
  if (capabilities.inlineNewField && editable(doc) && editable(context)
    && (label === undefined || isText(label)) && (values === undefined || isRecord(values))) {
    if (values) {
      for (const name of Object.getOwnPropertyNames(values)) source.occupied.add(name.toLowerCase());
    }
    const title = (slug && input) || (isText(label) && label.trim()) || slot.title;
    const name = availableFieldName(title, slot.title, source.occupied);
    const field = Object.freeze({ name, type: slot.types[0], title });
    rows.push(Object.freeze({ kind: 'new', label: '+ New field', field, surface,
      reference: `doc.${name}`, mode: slot.modeFor(field) }));
  }
  return Object.freeze(rows);
}

/**
 * Re-resolve the selected row against the current schema before planning one binding gesture. The forward ops
 * are ordered for atomic application. A row whose name or type changed must be selected again.
 * @param {DocumentFields} doc @param {Context & { blockId: string }} context @param {Choice} choice
 * @returns {Plan | null}
 */
export function planInlineFieldInsertion(doc, context, choice) {
  const id = own(context, 'blockId');
  if (!isText(id) || !id.trim() || !editable(doc) || !editable(context)) return null;
  const kind = own(choice, 'kind'), selected = own(choice, 'field');
  const name = own(selected, 'name'), type = own(selected, 'type');
  if ((kind !== 'field' && kind !== 'new') || !fieldPath(name) || !isFieldType(type)) return null;
  const suggestion = rankFieldSuggestions(doc, context)
    .find((row) => row.kind === kind && row.field.name === name && row.field.type === type);
  if (!suggestion) return null;

  /** @type {Readonly<BindingOp>[]} */
  const forward = [];
  if (suggestion.kind === 'new') forward.push(Object.freeze({ op: 'add-doc-field', field: suggestion.field }));
  forward.push(Object.freeze({ op: 'bind-field', id, field: suggestion.field.name, mode: suggestion.mode }));
  return Object.freeze({ suggestion, forward: Object.freeze(forward) });
}
