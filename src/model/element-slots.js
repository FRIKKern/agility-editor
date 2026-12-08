/** @typedef {import('./binding.js').FieldSchema['type']} FieldType */
/** @typedef {import('./binding.js').FieldBinding['mode']} BindingMode */
/** @typedef {import('./surface-id.js').Tier1SurfaceId} SurfaceId */
/** @typedef {'title' | 'subtitle' | 'badge' | 'cta' | 'meta' | 'media' | 'body' | 'caption' | 'items'} SlotName */
/** @typedef {Readonly<{ mode: string, required: boolean, degrades: readonly FieldType[] }>} SlotSurface */
/** @typedef {Readonly<{
 *   name: SlotName, fieldTypes: readonly FieldType[], cardinality: 'one' | 'many',
 *   fallback?: string, surfaces: Readonly<Record<SurfaceId, SlotSurface>>
 * }>} SlotSpec */
/** @typedef {Readonly<{ code: string, severity: 'error' | 'warning', path: string, message: string }>} SlotIssue */
/** @typedef {Readonly<{ field: string, mode: BindingMode, fallback?: string }>} SlotBinding */
/** @typedef {Readonly<{
 *   ok: boolean, spec?: SlotSpec, surface?: SurfaceId, binding?: SlotBinding, fieldType?: FieldType,
 *   issues: readonly SlotIssue[]
 * }>} SlotValidation */

// Keep these schema types and path segments aligned with binding.js. This model module has no runtime imports.
/** @type {Readonly<Record<FieldType, BindingMode>>} */
const FIELD_MODES = Object.freeze({
  string: 'text', text: 'text', portableDoc: 'rich', image: 'media', url: 'link', boolean: 'value', number: 'value',
});
const FIELD_SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const INVALID_DATA = Symbol('invalid slot data');

/** @param {string} mode @param {readonly FieldType[]} [degrades] @param {boolean} [required] */
function surfaceMode(mode, degrades = [], required = false) {
  return Object.freeze({ mode, required, degrades: Object.freeze(degrades) });
}

/** @param {SlotName} name @param {readonly FieldType[]} fieldTypes @param {SlotSpec['surfaces']} surfaces
 * @param {string} [fallback] @param {SlotSpec['cardinality']} [cardinality] @returns {SlotSpec}
 */
function slot(name, fieldTypes, surfaces, fallback, cardinality = 'one') {
  return Object.freeze({
    name, fieldTypes: Object.freeze(fieldTypes), cardinality, surfaces: Object.freeze(surfaces),
    ...(fallback === undefined ? {} : { fallback }),
  });
}

const TEXT_FIELDS = /** @type {const} */ (['string', 'text']);
const SCALAR_FIELDS = /** @type {const} */ ([...TEXT_FIELDS, 'boolean', 'number']);
const HEADING = surfaceMode('heading', [], true);
const TEXT = surfaceMode('text');
const LIST = surfaceMode('list');
const TEXT_SURFACES = { web: TEXT, email: TEXT, tui: TEXT };
const SLOTS = Object.freeze({
  title: slot('title', TEXT_FIELDS, { web: HEADING, email: HEADING, tui: HEADING }),
  subtitle: slot('subtitle', TEXT_FIELDS, TEXT_SURFACES, ''),
  badge: slot('badge', SCALAR_FIELDS, { web: surfaceMode('badge'), email: TEXT, tui: TEXT }),
  cta: slot('cta', ['url'], {
    web: surfaceMode('interactive-link'), email: surfaceMode('link'), tui: surfaceMode('link-text', ['url']),
  }),
  meta: slot('meta', SCALAR_FIELDS, TEXT_SURFACES),
  media: slot('media', ['image'], {
    web: surfaceMode('responsive-image'),
    email: surfaceMode('static-image-or-alt', ['image']),
    tui: surfaceMode('half-block-or-alt', ['image']),
  }),
  body: slot('body', [...SCALAR_FIELDS, 'portableDoc'], {
    web: surfaceMode('rich-text'),
    email: surfaceMode('plain-text', ['portableDoc']),
    tui: surfaceMode('plain-text', ['portableDoc']),
  }),
  caption: slot('caption', TEXT_FIELDS, TEXT_SURFACES, ''),
  items: slot('items', [], { web: LIST, email: LIST, tui: LIST }, undefined, 'many'),
});
const SLOT_LIST = Object.freeze(Object.values(SLOTS));

/** Resolve the canonical slot. Existing action slots use the CTA contract. @param {unknown} name */
export function getElementSlotSpec(name) {
  const key = name === 'action' ? 'cta' : name;
  if (typeof key === 'string' && Object.hasOwn(SLOTS, key)) return SLOTS[/** @type {SlotName} */ (key)];
}

/** List the full catalog in declaration order, with one entry per canonical name. */
export function listElementSlots() {
  return SLOT_LIST;
}

/** @param {unknown} value @returns {value is object} */
function isPlainRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** @param {object} record @param {string} key @returns {unknown} */
function ownData(record, key) {
  const entry = Object.getOwnPropertyDescriptor(record, key);
  if (entry && Object.hasOwn(entry, 'value')) return entry.value;
  return entry ? INVALID_DATA : undefined;
}

/** @param {unknown} value @returns {value is string} */
function isFieldPath(value) {
  return typeof value === 'string' && value.split('.').every((part) =>
    FIELD_SEGMENT.test(part) && !UNSAFE_SEGMENTS.has(part));
}

/** @param {unknown} value @returns {value is FieldType} */
function isFieldType(value) {
  return typeof value === 'string' && Object.hasOwn(FIELD_MODES, value);
}

/** @param {unknown} schema @param {string} field @returns {unknown} */
function schemaFieldType(schema, field) {
  if (!isPlainRecord(schema)) return INVALID_DATA;
  const fields = ownData(schema, 'fields');
  if (!Array.isArray(fields) || Object.getPrototypeOf(fields) !== Array.prototype) return INVALID_DATA;
  const length = ownData(fields, 'length');
  if (typeof length !== 'number' || Reflect.ownKeys(fields).length !== length + 1) return INVALID_DATA;

  let found = false;
  let type;
  for (let index = 0; index < length; index++) {
    const entry = ownData(fields, String(index));
    if (!isPlainRecord(entry)) return INVALID_DATA;
    const name = ownData(entry, 'name');
    if (!isFieldPath(name)) return INVALID_DATA;
    if (name !== field) continue;
    if (found) return INVALID_DATA;
    found = true;
    type = ownData(entry, 'type');
    if (type === undefined) return INVALID_DATA;
  }
  return type;
}

/** @param {object} binding @param {unknown} schema @param {SlotSpec} spec @param {SurfaceId} surface
 * @param {(code: string, path: string, message: string) => SlotValidation} error @returns {SlotValidation}
 */
function validateAttachment(binding, schema, spec, surface, error) {
  const field = ownData(binding, 'field');
  if (!isFieldPath(field)) return error('binding-path', 'binding.field', 'Use a safe field path.');
  const fieldType = schemaFieldType(schema, field);
  if (fieldType === INVALID_DATA)
    return error('binding-schema', 'schema.fields', 'Supply a dense list of own field declarations.');
  if (fieldType === undefined)
    return error('binding-field', 'binding.field', 'Choose a field declared in the schema.');
  if (!isFieldType(fieldType) || !spec.fieldTypes.includes(fieldType))
    return error('binding-type', 'binding', 'The field type must fit the slot.');
  const mode = FIELD_MODES[fieldType];
  const explicitMode = ownData(binding, 'mode');
  if (explicitMode !== undefined && explicitMode !== mode)
    return error('binding-type', 'binding.mode', 'The binding mode must match the field type.');
  const fallback = ownData(binding, 'fallback');
  if (fallback !== undefined && typeof fallback !== 'string')
    return error('binding-fallback', 'binding.fallback', 'The binding fallback must be a string.');

  const projection = spec.surfaces[surface];
  /** @type {SlotIssue[]} */
  const issues = projection.degrades.includes(fieldType) ? [Object.freeze({
    code: 'slot-degraded', severity: 'warning', path: `surfaces.${surface}.${spec.name}`,
    message: `The bound field uses ${projection.mode} on ${surface}.`,
  })] : [];
  return Object.freeze({
    ok: true, spec, surface, fieldType, issues: Object.freeze(issues),
    binding: Object.freeze({ field, mode, ...(typeof fallback === 'string' ? { fallback } : {}) }),
  });
}

/**
 * Check { slot, surface, binding?, schema?, present? }. A binding uses the existing FieldBinding shape
 * and an exact field name in schema.fields. Set present for slots supplied by authored content.
 * Catalog fallbacks apply to absent optional slots. Binding fallbacks remain part of the attachment.
 * This check uses schema types and leaves live values to the field validator.
 * @param {unknown} input @returns {SlotValidation}
 */
export function validateElementSlotBinding(input) {
  /** @type {SlotSpec | undefined} */ let spec;
  /** @type {SurfaceId | undefined} */ let surface;
  /** @param {string} code @param {string} path @param {string} message @returns {SlotValidation} */
  function error(code, path, message) {
    return Object.freeze({
      ok: false, spec, surface, issues: Object.freeze([Object.freeze({ code, severity: 'error', path, message })]),
    });
  }
  if (!isPlainRecord(input)) return error('slot-shape', 'slot', 'Supply a plain slot binding request.');
  const surfaceId = ownData(input, 'surface');
  if (surfaceId === 'mail') surface = 'email';
  else if (surfaceId === 'web' || surfaceId === 'email' || surfaceId === 'tui') surface = surfaceId;
  else return error('slot-surface', 'surface', 'Use web, email (alias mail), or tui.');
  spec = getElementSlotSpec(ownData(input, 'slot'));
  if (!spec) return error('slot-unknown', 'slot', 'Use a canonical Tier-1 Element slot.');

  const present = ownData(input, 'present');
  if (present !== undefined && typeof present !== 'boolean')
    return error('slot-shape', 'present', 'Use a boolean for authored slot presence.');
  const binding = ownData(input, 'binding');
  if (binding === undefined) {
    if (spec.surfaces[surface].required && present !== true)
      return error('slot-required', `surfaces.${surface}.${spec.name}`, 'Supply content or a binding for this slot.');
    return Object.freeze({ ok: true, spec, surface, issues: Object.freeze([]) });
  }
  if (!isPlainRecord(binding)) return error('binding-shape', 'binding', 'Supply a plain field binding.');
  return validateAttachment(binding, ownData(input, 'schema'), spec, surface, error);
}
