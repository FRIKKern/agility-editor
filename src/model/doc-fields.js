// The standalone draft's document field list: the fields a page's blocks may bind to, saved with the draft beside its
// section. A list read back is cleaned the same way on every side. A safe binding path missing from the list
// brings its field back, titled by its name, so the author can still see, re-pick or rename it.
import { bindingFinding, fieldPath, isFieldType, isRecord } from './binding.js';

/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').FieldBinding['mode']} BindingMode */
/** @typedef {{ name: string, title: string, type: FieldSchema['type'] }} DocField */

const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);
const PROBE = 'field';
export const MAX_DOC_FIELDS = 500;
export const TOO_MANY_FIELDS = `A draft can have at most ${MAX_DOC_FIELDS} document fields.`;

/**
 * The field types the binding model lets this block take, in a stable order.
 * @param {BindingBlock} block @param {BindingMode} [mode]
 */
export function compatibleTypes({ id, type: blockType }, mode) {
  const probe = { id, type: blockType, binding: { field: PROBE, mode } };
  return TYPES.filter((type) =>
    !bindingFinding(probe, { type: 'document', fields: [{ name: PROBE, title: PROBE, type }] }, 'binding'));
}

/**
 * A new field request the field list can take, or why not.
 * @param {DocField[] | Set<string>} fields @param {DocField} field
 */
export function fieldIssue(fields, { name, title, type }) {
  if (!fieldPath(name)) return 'field-name';
  if (Array.isArray(fields) ? fields.some((field) => field.name === name) : fields.has(name)) return 'field-exists';
  if (typeof title !== 'string' || !title.trim()) return 'field-title';
  if (!isFieldType(type)) return 'field-type';
  return '';
}

/**
 * Why a saved field list is not one, or '' when it is: a list of distinct `{ name, title, type }` fields.
 * @param {unknown} fields
 */
export function fieldsError(fields) {
  if (!Array.isArray(fields)) return 'Fields must be a list.';
  if (fields.length > MAX_DOC_FIELDS) return TOO_MANY_FIELDS;
  const seen = new Set();
  for (const field of fields) {
    const issue = isRecord(field) ? fieldIssue(seen, /** @type {DocField} */ (field)) : 'field';
    if (issue) return `Field ${seen.size + 1} is not a document field (${issue}).`;
    seen.add(field.name);
  }
  return '';
}

/**
 * The document's fields for this section: the saved list's valid fields, in order, then one field for each bound
 * name the list lacks. A missing or broken list reads as empty, so an old draft keeps its bound blocks' fields.
 * @param {unknown} fields @param {{ blocks?: unknown } | null | undefined} section @returns {DocField[]}
 */
export function docFields(fields, section) {
  /** @type {DocField[]} */
  const list = [];
  const names = new Set();
  for (const field of Array.isArray(fields) ? fields : []) {
    if (isRecord(field) && !fieldIssue(names, /** @type {DocField} */ (field))) {
      const { name, title, type } = /** @type {DocField} */ (field);
      list.push({ name, title, type });
      names.add(name);
    }
  }
  /** @type {Map<string, { types: DocField['type'][], defaultType: DocField['type'] }>} */
  const recovered = new Map();
  for (const value of Array.isArray(section?.blocks) ? section.blocks : []) {
    if (!isRecord(value) || !isRecord(value.binding)) continue;
    const block = /** @type {BindingBlock} */ (value);
    const { field: name, mode } = block.binding;
    if (names.has(name) || !fieldPath(name)) continue;
    const types = compatibleTypes(block, mode);
    const prior = recovered.get(name);
    if (prior) prior.types = prior.types.filter((type) => types.includes(type));
    else recovered.set(name, { types, defaultType: types[0] ?? compatibleTypes(block)[0] });
  }
  // Keep a field visible even in an older draft with conflicting bindings. A save checks each binding.
  for (const [name, { types, defaultType }] of recovered) {
    list.push({ name, title: name, type: types[0] ?? defaultType });
  }
  return list;
}
