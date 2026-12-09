// What every surface shows for a bound block. The standalone page keeps no document values yet (its field list is
// page-local and holds names, titles and types only), so a bound block's stored words are not the field's: Web,
// Email and Terminal all show one honest placeholder instead, made here, so the three can never drift apart.
import { bindingFinding, fieldPath, isRecord, projectBlock } from './binding.js';

/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./binding.js').DocSchema} DocSchema */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */

const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);

/** The words a bound field with no value shows on every surface. @param {string} field */
export function noValueText(field) {
  return `[${field}: no value yet]`;
}

/** The field a block is bound to, or '' when it is not bound to a safe field path. @param {unknown} block */
export function boundField(block) {
  const field = isRecord(block) && isRecord(block.binding) ? block.binding.field : undefined;
  return typeof field === 'string' && fieldPath(field) ? field : '';
}

/**
 * The block as a surface shows it. Unbound: the block itself. Bound to a field with a value (or a binding fallback):
 * the value projected into the block, as `projectBlock` does. Bound with neither: a copy whose words (a heading's
 * `heading`, a figure's `caption`, else `text`) are `noValueText(field)`, every other slot kept, so the block keeps
 * its place, type and binding.
 * @template {BindingBlock} B @param {B} block @param {DocValues} [doc] @returns {B}
 */
export function displayBlock(block, doc = {}) {
  const field = boundField(block);
  if (!field) return block;
  const projected = projectBlock(block, doc);
  if (projected !== block) return /** @type {B} */ (projected);
  const words = noValueText(field);
  const next = { ...block, text: words };
  if (block.type === 'heading' || typeof block.heading === 'string') next.heading = words;
  if (block.type === 'figure' || block.type === 'image') next.caption = words;
  delete next.content;
  return next;
}

/** @template {{ blocks?: unknown }} S @param {S} section @param {DocValues} [doc] @returns {S} */
export function displaySection(section, doc = {}) {
  if (!isRecord(section) || !Array.isArray(section.blocks)) return section;
  return { ...section, blocks: section.blocks.map((block) =>
    isRecord(block) ? displayBlock(/** @type {BindingBlock} */ (block), doc) : block) };
}

/**
 * A document schema that names each field the section's blocks are bound to, typed as the first field type the
 * block takes. A preview that checks bindings against a schema (the email checkpoint) can then read a bound block
 * instead of refusing the whole page; with no values, every field it names is empty.
 * @param {unknown} section @returns {DocSchema}
 */
export function displaySchema(section) {
  /** @type {Map<string, FieldSchema>} */ const fields = new Map();
  const blocks = isRecord(section) && Array.isArray(section.blocks) ? section.blocks : [];
  for (const block of blocks) {
    const name = boundField(block);
    if (!name || fields.has(name)) continue;
    const type = TYPES.find((each) =>
      !bindingFinding(block, { type: 'document', fields: [{ name, title: name, type: each }] }, 'binding'));
    if (type) fields.set(name, { name, title: name, type });
  }
  return { type: 'document', fields: [...fields.values()] };
}
