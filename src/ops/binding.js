import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType, isRecord, projectBlock } from '../model/binding.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').BindingSection} BindingSection */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/binding.js').FieldSchema} FieldSchema */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @template {BindingSection} [S=BindingSection]
 * @typedef {{ section: S, doc: DocValues, schema: DocSchema }} BindingState
 */
/** @typedef {{ op: 'bind-field', id: string } & FieldBinding} BindField */
/** @typedef {{ op: 'unbind-field', id: string }} UnbindField */
/** @typedef {{ op: 'set-bound-value', id: string, value: unknown }} SetBoundValue */
/** @typedef {{ op: 'add-doc-field', field: FieldSchema, bindBlockId?: string, initialValue?: unknown }} AddDocField */
/** @typedef {{ op: 'remove-doc-field', field: string }} RemoveDocField */
/** @typedef {BindField | UnbindField | SetBoundValue | AddDocField | RemoveDocField} BindingOp */

/** @typedef {{ path: string[], entry?: PropertyDescriptor }} ValueChange */
/** @typedef {{ name: string, entry?: { field: FieldSchema, index: number } }} SchemaChange */
/** @typedef {{ blocks?: BindingBlock[], field?: SchemaChange, value?: ValueChange }} Change */

// Inverses stay in the local history. The private payload restores only the slots a gesture touched.
const RESTORE = Symbol('binding inverse');
/** @typedef {{ op: BindingOp['op'], [RESTORE]: { update: Change, reverse: BindingOp['op'] } }} Inverse */
/** @template {BindingSection} S @typedef {{ state: BindingState<S>, inverse: Inverse }} Result */

/** Applies one local binding gesture. State is immutable, including when an op is refused.
 * @template {BindingSection} S @param {BindingState<S>} state @param {BindingOp | Inverse} op @returns {Result<S>}
 */
export function applyBindingOp(state, op) {
  if (op === null || typeof op !== 'object' || Array.isArray(op))
    throw new OpRefused('op', 'a binding op is an object');
  if (RESTORE in op) {
    const { update, reverse } = op[RESTORE];
    return change(state, update, op.op, reverse);
  }
  switch (op.op) {
    case 'bind-field': {
      const { id, field, mode, fallback } = op;
      const block = blockById(state, id);
      const binding = { field, ...(mode !== undefined && { mode }), ...(fallback !== undefined && { fallback }) };
      const bound = bindBlock(state, block, binding);
      return change(state, { blocks: [bound] }, op.op, block.binding ? 'bind-field' : 'unbind-field');
    }
    case 'unbind-field': {
      const block = boundBlock(state, op.id);
      return change(state, { blocks: [detach(block, state.doc)] }, op.op, 'bind-field');
    }
    case 'set-bound-value': {
      const { id, value } = op;
      const block = boundBlock(state, id);
      const field = checkedField(state, block);
      const update = checkedValue(field, value);
      return change(state, { value: update }, op.op, op.op);
    }
    case 'add-doc-field': return addField(state, op);
    case 'remove-doc-field': return removeField(state, op.field);
    default: throw new OpRefused('op', 'unknown binding op');
  }
}

/** @param {BindingState} state @param {string} id */
function blockById(state, id) {
  const block = state.section.blocks.find((entry) => entry.id === id);
  if (!block) throw new OpRefused('block', 'the binding op needs an existing block');
  return block;
}

/** @param {BindingState} state @param {string} id */
function boundBlock(state, id) {
  const block = blockById(state, id);
  if (!block.binding) throw new OpRefused('binding', 'the block has no binding');
  return block;
}

/** @param {BindingState} state @param {BindingBlock} block */
function checkedField(state, block) {
  const index = state.section.blocks.findIndex((entry) => entry.id === block.id);
  const finding = bindingFinding(block, state.schema, `blocks[${index}].binding`);
  if (finding) throw new OpRefused(finding.code, finding.message, [finding]);
  return state.schema.fields.find((entry) => entry.name === block.binding.field);
}

/** @param {BindingState} state @param {BindingBlock} block @param {FieldBinding} binding */
function bindBlock(state, block, binding) {
  const next = { ...block, binding };
  checkedField(state, next);
  return next;
}

/** @param {BindingBlock} block @param {DocValues} doc */
function detach(block, doc) {
  const { binding: _binding, ...standalone } = projectBlock(block, doc);
  return standalone;
}

function dataSlot(/** @type {unknown} */ value) {
  return { value, enumerable: true, configurable: true, writable: true };
}

/** @param {FieldSchema} field @param {unknown} value @returns {ValueChange} */
function checkedValue(field, value) {
  if (!acceptsFieldValue(field.type, value)) throw new OpRefused('binding-value', 'the value has the wrong field type');
  return { path: fieldPath(field.name), entry: dataSlot(structuredClone(value)) };
}

/** @template {BindingSection} S @param {BindingState<S>} state @param {AddDocField} op */
function addField(state, op) {
  const field = op.field;
  if (!fieldPath(field?.name)) throw new OpRefused('binding-path', 'a field needs a safe name');
  if (!isFieldType(field.type) || typeof field.title !== 'string'
    || (field.required !== undefined && typeof field.required !== 'boolean'))
    throw new OpRefused('field-schema', 'a field needs a supported type, a title and a valid required flag');
  const { fields } = state.schema;
  if (fields.some(({ name }) => name === field.name))
    throw new OpRefused('field-exists', 'the field is already in the schema');
  if (fields.some(({ name }) => name.startsWith(`${field.name}.`) || field.name.startsWith(`${name}.`)))
    throw new OpRefused('binding-path', 'a field path cannot contain or extend another field path');

  const next = { ...state, schema: { ...state.schema, fields: [...fields, field] } };
  /** @type {Change} */
  const update = { field: { name: field.name, entry: { field: { ...field }, index: fields.length } } };
  if (Object.hasOwn(op, 'initialValue')) update.value = checkedValue(field, op.initialValue);
  if (op.bindBlockId !== undefined) {
    const block = blockById(state, op.bindBlockId);
    update.blocks = [bindBlock(next, block, { field: field.name })];
  }
  return change(state, update, op.op, 'remove-doc-field');
}

/** @template {BindingSection} S @param {BindingState<S>} state @param {string} field */
function removeField(state, field) {
  const path = fieldPath(field);
  if (!path) throw new OpRefused('binding-path', 'a field needs a safe name');
  if (!state.schema.fields.some(({ name }) => name === field))
    throw new OpRefused('binding-field', 'the field is absent from the schema');
  const blocks = state.section.blocks.filter((block) => block.binding?.field === field);
  return change(state, { field: { name: field }, value: { path },
    blocks: blocks.map((block) => detach(block, state.doc)) }, 'remove-doc-field', 'add-doc-field');
}

/** Apply and capture the touched slots together, so a refusal returns no partial state.
 * @template {BindingSection} S @param {BindingState<S>} state @param {Change} update
 * @param {BindingOp['op']} forward @param {BindingOp['op']} reverse @returns {Result<S>}
 */
function change(state, update, forward, reverse) {
  let { section, doc, schema } = state;
  /** @type {Change} */ const back = {};
  if (update.blocks?.length) {
    back.blocks = update.blocks.map(({ id }) => blockById(state, id));
    const replacements = new Map(update.blocks.map((block) => [block.id, block]));
    section = { ...section, blocks: section.blocks.map((block) => replacements.get(block.id) ?? block) };
  }
  if (update.field) {
    const { name, entry } = update.field;
    const fields = [...schema.fields];
    const index = fields.findIndex((field) => field.name === name);
    back.field = { name };
    if (index !== -1) {
      back.field.entry = { field: fields[index], index };
      fields.splice(index, 1);
    }
    if (entry) fields.splice(entry.index, 0, entry.field);
    schema = { ...schema, fields };
  }
  if (update.value) {
    const result = changeValue(doc, update.value);
    doc = result.doc;
    back.value = result.back;
  }
  const inverse = { op: reverse, [RESTORE]: { update: back, reverse: forward } };
  return { state: { ...state, section, doc, schema }, inverse };
}

/** @param {DocValues} doc @param {string} key @param {PropertyDescriptor} [entry] @returns {DocValues} */
function replaceSlot(doc, key, entry) {
  const slots = Object.getOwnPropertyDescriptors(doc);
  if (entry) slots[key] = entry;
  else delete slots[key];
  return Object.create(Object.getPrototypeOf(doc), slots);
}

/** Store the first changed slot, including a parent created for a missing path.
 * @param {DocValues} doc @param {ValueChange} update @returns {{ doc: DocValues, back?: ValueChange }}
 */
function changeValue(doc, { path, entry }) {
  const [key, ...rest] = path;
  const prior = Object.getOwnPropertyDescriptor(doc, key);
  if (prior && !Object.hasOwn(prior, 'value'))
    throw new OpRefused('binding-path', 'a field path must traverse data properties');
  if (rest.length) {
    if (isRecord(prior?.value)) {
      const nested = changeValue(prior.value, { path: rest, entry });
      if (!nested.back) return { doc };
      return {
        doc: replaceSlot(doc, key, { ...prior, value: nested.doc }),
        back: { path: [key, ...nested.back.path], entry: nested.back.entry },
      };
    }
    if (!entry) return { doc };
    if (prior?.value != null) throw new OpRefused('binding-path', 'a field path must traverse records');
    entry = dataSlot(rest.reduceRight((value, part) => ({ [part]: value }), entry.value));
  }
  if (!prior && !entry) return { doc };
  return { doc: replaceSlot(doc, key, entry), back: { path: [key], entry: prior } };
}
