// Inline field suggestions for a binding slot, beside page code that may replace an Array, String, RegExp, Set or
// Object member, plant an Object.prototype getter or hand over a proxy: a call reads the document, the context and
// the choice once as own data (field-autocomplete-read.js), within a step budget, and every built-in it calls was
// taken at load. Its answers are frozen copies that share nothing with the caller.
import { fieldPath, isFieldType } from '../model/binding.js';
import { describeTier1Surface, isTier1Surface } from '../model/surface-id.js';
import { run } from './field-autocomplete-read.js';
import { push } from './field-suggest-read.js';
import { add, lastSegment, newSet, sorted, trimmed } from './field-suggest-text.js';
import { availableFieldName, bindingSlot, fieldSlug } from './field-suggest.js';

/** @import { FieldSchema, FieldBinding } from '../model/binding.js' */
/** @import { SurfaceIdInput, Tier1SurfaceId } from '../model/surface-id.js' */
/** @import { BindingOp } from '../ops/binding.js' */
/** @import { Reader } from './field-autocomplete-read.js' */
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
/** @typedef {NonNullable<ReturnType<typeof bindingSlot>>} Profile */

const SavedObject = Object, SavedString = String, SavedRegExp = RegExp, apply = Reflect.apply;
const freeze = SavedObject.freeze, hasOwn = SavedObject.hasOwn, exec = SavedRegExp.prototype.exec;
const lower = SavedString.prototype.toLowerCase, slice = SavedString.prototype.slice;
const indexOf = SavedString.prototype.indexOf;

// Our own table, with no prototype: a slot the caller names never reaches Object.prototype.
/** @type {Record<string, Profile | undefined>} */
const SLOTS = { __proto__: null, heading: bindingSlot({ id: '', type: 'heading' }),
  text: bindingSlot({ id: '', type: 'paragraph' }), media: bindingSlot({ id: '', type: 'image' }),
  action: bindingSlot({ id: '', type: 'action' }),
  portableDoc: bindingSlot({ id: '', type: 'rich-text', content: { blocks: [] } }) };

const EMPTY = freeze([]);
const DOC_PREFIX = /^doc\./i;

/** @param {unknown} value @returns {value is string} */
const isText = (value) => typeof value === 'string';
/** @param {string} text @param {string} start */
const starts = (text, start) => apply(slice, text, [0, start.length]) === start;
/** @param {string} text */
const lowered = (text) => /** @type {string} */ (apply(lower, text, []));
/** @param {unknown} key */
const slotFor = (key) => isText(key) && apply(hasOwn, undefined, [SLOTS, key]) ? SLOTS[key] : undefined;
/** @param {Profile} slot @param {string} type */
function rankOf(slot, type) {
  for (let i = 0; i < slot.types.length; i++) if (slot.types[i] === type) return i;
  return -1;
}

/** The document's usable fields in schema order, and the roots every named field occupies.
 * @param {Reader} r @param {unknown} doc */
function readFields(r, doc) {
  // Holes and inherited indices cannot stand in for the schema's own entries.
  const items = r.list(r.field(doc, 'fields', 0), 1);
  if (items === null) return;
  /** @type {Record<string, Field | null>} */ const byName = { __proto__: null };
  /** @type {string[]} */ const order = [];
  const occupied = newSet();
  for (let i = 0; i < items.length; i++) {
    const entry = items[i];
    if (!r.isRecord(entry, 2)) continue;
    const name = r.field(entry, 'name', 2), parts = fieldPath(name);
    if (!isText(name) || !parts) continue;
    add(occupied, lowered(parts[0]));
    const type = r.field(entry, 'type', 2), title = r.field(entry, 'title', 2);
    const required = r.field(entry, 'required', 2), seen = apply(hasOwn, undefined, [byName, name]);
    const valid = !seen && isFieldType(type) && (title === undefined || isText(title))
      && (required === undefined || typeof required === 'boolean');
    if (!seen) push(order, name);
    const shown = isText(title) ? title : name;
    byName[name] = !valid ? null : freeze(typeof required === 'boolean'
      ? { name, type, title: shown, required } : { name, type, title: shown });
  }
  /** @type {Field[]} */ const fields = [];
  for (let i = 0; i < order.length; i++) {
    const field = byName[order[i]];
    if (field) push(fields, field);
  }
  return { fields, occupied: /** @type {Set<string>} */ (occupied) };
}

/** @param {readonly Field[]} fields @param {Profile} slot */
function compatible(fields, slot) {
  /** @type {Field[]} */ const out = [];
  for (let i = 0; i < fields.length; i++) if (rankOf(slot, fields[i].type) >= 0 && slot.modeFor(fields[i])) {
    push(out, fields[i]);
  }
  return out;
}

/**
 * Return compatible field descriptors in schema order. The document may be a binding schema.
 * @param {DocumentFields} doc @param {Slot} slot @returns {readonly Field[]}
 */
export function filterCompatibleFields(doc, slot) {
  const profile = slotFor(slot);
  const source = profile && run((r) => readFields(r, doc));
  return profile && source ? freeze(compatible(source.fields, profile)) : EMPTY;
}

/** @param {Field} field @param {string} query @param {string} slug */
function affinity(field, query, slug) {
  if (!query) return 0;
  const path = lowered(field.name);
  if (path === query) return 3;
  if (apply(indexOf, query, ['.']) >= 0) return starts(path, query) ? 1 : 0;
  if (!slug) return 0;
  const last = /** @type {string} */ (lastSegment(field.name));
  const keys = [fieldSlug(field.name), fieldSlug(last), fieldSlug(field.title)];
  for (let i = 0; i < keys.length; i++) if (keys[i] === slug) return 2;
  if (starts(path, query)) return 1;
  for (let i = 0; i < keys.length; i++) if (starts(keys[i], slug)) return 1;
  return 0;
}

/** @param {string} a @param {string} b */
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** An own readOnly that is absent or false; an accessor fences the object. @param {Reader} r @param {unknown} object */
function editable(r, object) {
  const readOnly = r.field(object, 'readOnly', 0);
  return readOnly === undefined || readOnly === false;
}

/** @param {Reader} r @param {unknown} doc @param {unknown} context @returns {readonly Suggestion[]} */
function rank(r, doc, context) {
  const slot = slotFor(r.field(context, 'slot', 0));
  const surfaceId = r.field(context, 'surface', 0), query = r.field(context, 'query', 0);
  if (!slot || (surfaceId !== undefined && !isTier1Surface(surfaceId))
    || (query !== undefined && !isText(query))) return EMPTY;
  const { id: surface, capabilities } = describeTier1Surface(surfaceId === undefined ? 'web' : surfaceId);
  const source = readFields(r, doc);
  if (!source || !capabilities.fieldBinding) return EMPTY;

  let input = isText(query) ? trimmed(query) : '';
  if (apply(exec, DOC_PREFIX, [input]) !== null) input = apply(slice, input, [4]);
  input = trimmed(input);
  const slug = fieldSlug(input), normalized = lowered(input), fits = compatible(source.fields, slot);
  /** @type {{ field: Field, rank: number }[]} */ const matches = [];
  for (let i = 0; i < fits.length; i++) push(matches, { field: fits[i], rank: affinity(fits[i], normalized, slug) });
  sorted(matches, (a, b) => b.rank - a.rank || rankOf(slot, a.field.type) - rankOf(slot, b.field.type)
    || compare(a.field.name, b.field.name));

  /** @type {Suggestion[]} */ const rows = [];
  for (let i = 0; i < matches.length; i++) {
    const { field, rank: at } = matches[i];
    const match = at >= 2 ? 'exact' : at === 1 ? 'prefix' : 'compatible';
    push(rows, freeze({ kind: /** @type {const} */ ('field'), field, surface, reference: `doc.${field.name}`,
      mode: /** @type {Mode} */ (slot.modeFor(field)), match }));
  }
  if (!capabilities.inlineNewField || !editable(r, doc) || !editable(r, context)) return freeze(rows);
  // The values are listed only for a surface and context that may propose a new field.
  const label = r.field(context, 'label', 0), values = r.field(context, 'values', 0);
  const names = label !== undefined && !isText(label) ? null : values === undefined ? [] : r.names(values, 1);
  if (names !== null) {
    for (let i = 0; i < names.length; i++) add(source.occupied, lowered(names[i]));
    const title = (slug && input) || (isText(label) && trimmed(label)) || slot.title;
    const name = availableFieldName(title, slot.title, source.occupied);
    const field = freeze({ name, type: slot.types[0], title });
    push(rows, freeze({ kind: /** @type {const} */ ('new'), label: /** @type {const} */ ('+ New field'), field,
      surface, reference: `doc.${name}`, mode: /** @type {Mode} */ (slot.modeFor(field)) }));
  }
  return freeze(rows);
}

/**
 * Rank an inline query such as `doc.hero.t` or a bare field search. Exact paths lead, followed by exact names
 * or titles, prefixes and other compatible fields. Within a rank, use slot type preference and path order.
 * Web and TUI can propose a new field from the query or slot label. Email supports existing bindings.
 * @param {DocumentFields} doc @param {Context} context @returns {readonly Suggestion[]}
 */
export function rankFieldSuggestions(doc, context) {
  return run((r) => rank(r, doc, context));
}

/**
 * Re-resolve the selected row against the current schema before planning one binding gesture. The forward ops
 * are ordered for atomic application. A row whose name or type changed must be selected again.
 * @param {DocumentFields} doc @param {Context & { blockId: string }} context @param {Choice} choice
 * @returns {Plan | null}
 */
export function planInlineFieldInsertion(doc, context, choice) {
  return run((r) => plan(r, doc, context, choice));
}

/** @param {Reader} r @param {unknown} doc @param {unknown} context @param {unknown} choice @returns {Plan | null} */
function plan(r, doc, context, choice) {
  const id = r.field(context, 'blockId', 0);
  if (!isText(id) || !trimmed(id) || !editable(r, doc) || !editable(r, context)) return null;
  const kind = r.field(choice, 'kind', 0), selected = r.field(choice, 'field', 0);
  const name = r.field(selected, 'name', 1), type = r.field(selected, 'type', 1);
  if ((kind !== 'field' && kind !== 'new') || !fieldPath(name) || !isFieldType(type)) return null;
  const rows = rank(r, doc, context);
  /** @type {Suggestion | undefined} */ let suggestion;
  for (let i = 0; !suggestion && i < rows.length; i++) {
    const row = rows[i];
    if (row.kind === kind && row.field.name === name && row.field.type === type) suggestion = row;
  }
  if (!suggestion) return null;

  /** @type {Readonly<BindingOp>[]} */
  const forward = [];
  if (suggestion.kind === 'new') push(forward, freeze({ op: 'add-doc-field', field: suggestion.field }));
  push(forward, freeze({ op: 'bind-field', id, field: suggestion.field.name, mode: suggestion.mode }));
  return freeze({ suggestion, forward: freeze(forward) });
}
