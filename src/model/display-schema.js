// The schema a read-only preview checks bindings by, inferred from the blocks that are filled from a field.
import { acceptsFieldValue, bindingFinding, isRecord, resolveBlockValue } from './binding.js';
import { BLOCK_CONTRACTS } from './contracts.js';
import { boundField, fieldTitle } from './field-names.js';

/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./binding.js').DocSchema} DocSchema */
/** @typedef {import('./binding.js').FieldSchema} FieldSchema */

const RICH_TYPES = /** @type {FieldSchema['type'][]} */ (['portableDoc', 'string', 'text']);
const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);

/** Whether the block's binding fits the schema as the email checkpoint checks it: by the block's contract modes, when
 * it has a contract that takes a field, else by the binding alone. @param {BindingBlock} block
 * @param {DocSchema} schema */
function fits(block, schema) {
  const contract = Object.hasOwn(BLOCK_CONTRACTS, block.type)
    ? BLOCK_CONTRACTS[/** @type {keyof typeof BLOCK_CONTRACTS} */ (block.type)] : undefined;
  if (!contract?.bindingModes.length) return !bindingFinding(block, schema, 'binding');
  const { mode } = block.binding;
  return contract.bindingModes.some((each) => (mode === undefined || mode === each) && !bindingFinding(
    { ...block, binding: { ...block.binding, mode: /** @type {any} */ (each) } }, schema, 'binding'));
}

/**
 * Infer a preview schema from bindings: the first type that fits the block and takes the value the field has now. A
 * mode-less rich-text block still defaults to portableDoc.
 * @param {unknown} section @param {import('./field-names.js').FieldTitles} [titles] @param {DocValues} [doc]
 * @returns {DocSchema}
 */
export function displaySchema(section, titles, doc = {}) {
  /** @type {Map<string, FieldSchema>} */ const fields = new Map();
  const blocks = isRecord(section) && Array.isArray(section.blocks) ? section.blocks : [];
  for (const block of blocks) {
    const name = boundField(block);
    if (!name || fields.has(name)) continue;
    const title = fieldTitle(name, titles);
    const types = (block.type === 'rich-text' ? RICH_TYPES : TYPES)
      .filter((each) => fits(block, { type: 'document', fields: [{ name, title, type: each }] }));
    const live = resolveBlockValue({ id: '', type: '', binding: { field: name } }, doc);
    const type = types.find((each) => live == null || acceptsFieldValue(each, live)) ?? types[0];
    if (type) fields.set(name, { name, title, type });
  }
  return { type: 'document', fields: [...fields.values()] };
}
