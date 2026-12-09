// The standalone draft's document field list: the fields a page's blocks may bind to, saved with the draft beside its
// section. A list read back is cleaned the same way on every side, so a binding never points at a field the list
// lacks: a bound block whose field is missing (a draft saved before the list was) brings its field back, titled by
// its name and typed as the block can take, so the author can still see, re-pick or rename it.
import { bindingFinding, isFieldType, isRecord } from './binding.js';

/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {{ name: string, title: string, type: FieldSchema['type'] }} DocField */

const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);
const PROBE = 'field';

/** The field types the binding model lets this block take, in a stable order. @param {BindingBlock} block */
export function compatibleTypes(block) {
  const probe = { ...block, binding: { field: PROBE } };
  return TYPES.filter((type) =>
    !bindingFinding(probe, { type: 'document', fields: [{ name: PROBE, title: PROBE, type }] }, 'binding'));
}

/** A new field request the field list can take, or why not. @param {DocField[]} fields @param {DocField} field */
export function fieldIssue(fields, { name, title, type }) {
  if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)) return 'field-name';
  if (fields.some((field) => field.name === name)) return 'field-exists';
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
  /** @type {DocField[]} */
  const seen = [];
  for (const field of fields) {
    const issue = isRecord(field) ? fieldIssue(seen, /** @type {DocField} */ (field)) : 'field';
    if (issue) return `Field ${seen.length + 1} is not a document field (${issue}).`;
    seen.push(/** @type {DocField} */ (field));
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
  for (const field of Array.isArray(fields) ? fields : []) {
    if (isRecord(field) && !fieldIssue(list, /** @type {DocField} */ (field))) {
      const { name, title, type } = /** @type {DocField} */ (field);
      list.push({ name, title, type });
    }
  }
  for (const block of Array.isArray(section?.blocks) ? section.blocks : []) {
    const name = isRecord(block) && isRecord(block.binding) ? block.binding.field : undefined;
    const [type] = typeof name === 'string' ? compatibleTypes(/** @type {BindingBlock} */ (block)) : [];
    const field = { name: /** @type {string} */ (name), title: /** @type {string} */ (name), type };
    if (type && !fieldIssue(list, field)) list.push(field);
  }
  return list;
}
