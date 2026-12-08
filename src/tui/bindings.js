import { bindingField } from './project.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {'string' | 'text' | 'portableDoc' | 'image' | 'url' | 'boolean' | 'number'} FieldType */
/** @typedef {{ name: string, type: FieldType, title: string, required?: boolean }} Field */
/** @typedef {{ section: Section, schema: { type: string, fields: Field[] }, doc: Record<string, unknown> }} State */
/** @typedef {{ op: 'bind-field', id: string, field: string }} Bind */
/** @typedef {{ op: 'add-doc-field', field: Field, bindBlockId: string, initialValue?: unknown }} Add */
/**
 * An adapter can pass the document binding engine's applyBindingOp and projectBlock directly.
 * The inverse is kept opaque by the TUI and returned to the same adapter on undo and redo.
 * @typedef {{ apply: (state: State, op: any) => { state: State, inverse: any },
 *   projectBlock: (block: Block, doc: State['doc']) => Block }} BindingAdapter
 */
/** @typedef {{ op: 'restore-local-fields', state: State }} Restore */

const reserved = new Set(['__proto__', 'constructor', 'prototype']);

function pathOf(/** @type {string} */ name) {
  const parts = name.split('.');
  if (parts.some((key) => !/^[a-zA-Z_][a-zA-Z_0-9-]*$/.test(key) || reserved.has(key))) {
    throw new Error('Use a field name such as title or details.title');
  }
  return parts;
}

function valueAt(/** @type {unknown} */ value, /** @type {string} */ key) {
  return value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** @param {State['doc']} doc @param {string[]} parts @param {unknown} value @returns {State['doc']} */
function withValue(doc, [key, ...rest], value) {
  const child = valueAt(doc, key);
  if (!rest.length) {
    if (Object.hasOwn(doc, key)) throw new Error('That field already has a value');
    return { ...doc, [key]: value };
  }
  if (child !== undefined && (!child || typeof child !== 'object' || Array.isArray(child))) {
    throw new Error('That path crosses an existing field');
  }
  return { ...doc, [key]: withValue(child ?? {}, rest, value) };
}

/** @param {Block} block @returns {FieldType[]} */
export function fieldTypes(block) {
  if (block.type === 'heading') return ['string', 'text'];
  if (block.type === 'text' || block.type === 'paragraph') return ['string', 'text', 'portableDoc'];
  if (block.type === 'rich-text') return ['portableDoc'];
  if (block.type === 'image' || block.type === 'figure') return ['image'];
  if (block.type === 'link' || block.type === 'button') return ['url'];
  return [];
}

/** @param {Block} block */
export function blockText(block) {
  const keys = block.type === 'heading' ? ['heading', 'text']
    : block.type === 'image' || block.type === 'figure' ? ['caption', 'text', 'alt'] : ['text', 'content'];
  for (const key of [...keys, 'label', 'title', 'name']) {
    if (typeof block[key] === 'string') return String(block[key]);
  }
  return block.id;
}

/** @param {Block} block @param {string} name @returns {Add} */
export function newField(block, name) {
  pathOf(name);
  const type = fieldTypes(block)[0];
  if (!type) throw new Error('This element has no field slot');
  const value = type === 'string' ? blockText(block) : type === 'image' ? block.src
    : type === 'url' ? block.href : undefined;
  const initialValue = typeof value === 'string' && value.trim() ? value : undefined;
  return { op: 'add-doc-field', field: { name, title: name, type }, bindBlockId: block.id,
    ...(initialValue !== undefined && { initialValue }) };
}

/** Standalone, in-memory field gestures so the shell runs before the shared binding engine lands. */
function applyLocal(/** @type {State} */ state, /** @type {Bind | Add | Restore} */ op) {
  const inverse = /** @type {const} */ ({ op: 'restore-local-fields', state });
  if (op.op === 'restore-local-fields') return { state: op.state, inverse };
  const add = op.op === 'add-doc-field';
  const field = add ? op.field : state.schema.fields.find(({ name }) => name === op.field);
  const id = add ? op.bindBlockId : op.id;
  const block = state.section.blocks.find((entry) => entry.id === id);
  if (!block || !field || !fieldTypes(block).includes(field.type)) throw new Error('Choose a compatible field');
  const parts = pathOf(field.name);
  const fields = state.schema.fields;
  if (add && fields.some(({ name }) => name === field.name ||
    name.startsWith(`${field.name}.`) || field.name.startsWith(`${name}.`))) {
    throw new Error('That name overlaps an existing field');
  }
  const schema = add ? { ...state.schema, fields: [...fields, field] } : state.schema;
  const doc = add && 'initialValue' in op ? withValue(state.doc, parts, op.initialValue) : state.doc;
  const blocks = state.section.blocks.map((entry) => entry === block ? { ...entry, binding: { field: field.name } }
    : entry);
  return { state: { section: { ...state.section, blocks }, schema, doc }, inverse };
}

/** @param {Block} block @param {State['doc']} doc */
function projectLocal(block, doc) {
  const binding = bindingField(block);
  if (!binding) return block;
  const value = binding.split('.').reduce(valueAt, /** @type {unknown} */ (doc));
  if (typeof value !== 'string') return block;
  if (block.type === 'heading') return { ...block, heading: value };
  if (block.type === 'text' || block.type === 'paragraph') return { ...block, text: value };
  return block;
}

/** @type {BindingAdapter} */
export const localBindings = { apply: applyLocal, projectBlock: projectLocal };
