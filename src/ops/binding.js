import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType, projectBlock } from '../model/binding.js';
import { RESTORE, inverse, readInverse } from './binding-inverse.js';
import { MISSING, append, isObject, put, reader } from './binding-read.js';
import { blockData, changeValue, checkedPath, dataSlot, docAt, indexOf, schemaData, spread, storedBlock, thaw,
  view } from './binding-state.js';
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
/** @typedef {import('./binding-state.js').View} View */
/** @typedef {import('./binding-state.js').ValueChange} ValueChange */
/** @typedef {import('./binding-inverse.js').BlockChange} BlockChange */
/** @typedef {import('./binding-inverse.js').Change} Change */

// Inverses stay in the local history and restore only the slots a gesture touched (binding-inverse.js).
const apply = Reflect.apply, create = Object.create, hasOwn = Object.hasOwn;
const startsWith = String.prototype.startsWith;
/** @typedef {{ op: BindingOp['op'], [RESTORE]: object }} Inverse */
/** @template {BindingSection} S @typedef {{ state: BindingState<S>, inverse: Inverse }} Result */

/** Applies one local binding gesture. State is immutable, including when an op is refused. The state and op are
 * read once each, as own data, through one reader for the call (binding-read.js).
 * @template {BindingSection} S @param {BindingState<S>} state @param {BindingOp | Inverse} op @returns {Result<S>}
 */
export function applyBindingOp(state, op) {
  if (op === null || typeof op !== 'object') throw new OpRefused('op', 'a binding op is an object');
  if (typeof state === 'function') throw new OpRefused('state', 'the binding state is a record');
  const r = reader();
  if (!r.record('op', op)) throw new OpRefused('op', 'a binding op is an object');
  const tag = r.slot('op', op, RESTORE);
  if (tag !== MISSING) {
    const { update, name, reverse } = readInverse(r, op, tag);
    return change(view(r, state), update, name, reverse);
  }
  /** @param {string} key */
  const field = (key) => r.own('op', op, key);
  const name = field('op');
  switch (name) {
    case 'bind-field': {
      // Copied as data, so the model's helpers never meet the caller's objects.
      const id = field('id'), path = r.copy('op', field('field')), mode = r.copy('op', field('mode'));
      const fallback = r.copy('op', field('fallback'));
      const v = view(r, state), index = blockAt(v, id);
      const binding = { field: path, ...(mode !== undefined && { mode }), ...(fallback !== undefined && { fallback }) };
      const prior = r.own('state', v.blocks[index], 'binding');
      return change(v, { __proto__: null, blocks: [blockChange(v, index, bindBlock(v, index, binding))] }, name,
        prior ? 'bind-field' : 'unbind-field');
    }
    case 'unbind-field': {
      const v = view(r, state), index = boundAt(v, field('id'));
      return change(v, { __proto__: null, blocks: [blockChange(v, index, detach(v, index))] }, name, 'bind-field');
    }
    case 'set-bound-value': {
      const id = field('id'), value = field('value');
      const v = view(r, state), index = boundAt(v, id);
      const update = checkedValue(v, checkedField(v, index, blockData(v, index)), value);
      return change(v, { __proto__: null, value: update }, name, name);
    }
    case 'add-doc-field': return addField(view(r, state), field('field'), field('bindBlockId'),
      r.slot('op', op, 'initialValue') !== MISSING, field('initialValue'));
    case 'remove-doc-field': return removeField(view(r, state), field('field'));
    default: throw new OpRefused('op', 'unknown binding op');
  }
}

/** @param {View} v @param {number} index @param {unknown} block @returns {BlockChange} */
const blockChange = (v, index, block) => ({ __proto__: null, id: v.ids[index], block });

/** @param {View} v @param {unknown} id */
function blockAt(v, id) {
  const index = indexOf(v.ids, id);
  if (index < 0) throw new OpRefused('block', 'the binding op needs an existing block');
  return index;
}

/** @param {View} v @param {unknown} id */
function boundAt(v, id) {
  const index = blockAt(v, id);
  if (!v.r.own('state', v.blocks[index], 'binding')) throw new OpRefused('binding', 'the block has no binding');
  return index;
}

/** The own value at `key` of our own copy. @param {unknown} data @param {string} key */
const mine = (data, key) => (isObject(data) && apply(hasOwn, undefined, [data, key]) ? data[key] : undefined);

/** @param {View} v @param {number} index @param {Record<PropertyKey, unknown>} data
 * @param {{ name: unknown, type: unknown }} [extra] @returns {{ __proto__: null, name: string, type: unknown }} */
function checkedField(v, index, data, extra) {
  const block = /** @type {BindingBlock} */ (/** @type {unknown} */ (data));
  const finding = bindingFinding(block, schemaData(v, extra), `blocks[${index}].binding`);
  if (finding) throw new OpRefused(finding.code, finding.message, [finding]);
  const name = /** @type {string} */ (mine(data.binding, 'field'));
  const at = indexOf(v.names, name);
  return { __proto__: null, name, type: at < 0 ? extra?.type : v.types[at] };
}

/** @param {View} v @param {number} index @param {Record<string, unknown>} binding
 * @param {{ name: unknown, type: unknown }} [extra] */
function bindBlock(v, index, binding, extra) {
  const data = blockData(v, index);
  put(data, 'binding', { __proto__: null, ...binding });
  checkedField(v, index, data, extra);
  const next = spread(v.r, /** @type {object} */ (v.blocks[index]));
  put(next, 'binding', binding);
  return next;
}

/** @param {View} v @param {number} index */
function detach(v, index) {
  const data = blockData(v, index), path = fieldPath(mine(data.binding, 'field'));
  const doc = path ? docAt(v, path) : create(null);
  const block = /** @type {BindingBlock} */ (/** @type {unknown} */ (data));
  return storedBlock(v, index, data, projectBlock(block, doc));
}

/** @param {View} v @param {{ name: string, type: unknown }} field @param {unknown} value @returns {ValueChange} */
function checkedValue(v, field, value) {
  const data = v.r.copy('binding-value', value);
  if (!isFieldType(field.type) || !acceptsFieldValue(field.type, data))
    throw new OpRefused('binding-value', 'the value has the wrong field type');
  return { __proto__: null, path: checkedPath(fieldPath(field.name)), entry: dataSlot(thaw(data)) };
}

/** @template {BindingSection} S @param {View} v @param {unknown} given @param {unknown} bindBlockId
 * @param {boolean} seeded @param {unknown} initial @returns {Result<S>} */
function addField(v, given, bindBlockId, seeded, initial) {
  if (typeof given === 'function') throw new OpRefused('field-schema', 'a field is a record');
  const data = isObject(given) ? v.r.copy('field-schema', given) : undefined;
  const name = mine(data, 'name'), type = mine(data, 'type'), required = mine(data, 'required');
  if (typeof name !== 'string' || !checkedPath(fieldPath(name)))
    throw new OpRefused('binding-path', 'a field needs a safe name');
  if (!isFieldType(type) || typeof mine(data, 'title') !== 'string'
    || (required !== undefined && typeof required !== 'boolean'))
    throw new OpRefused('field-schema', 'a field needs a supported type, a title and a valid required flag');
  if (indexOf(v.names, name) >= 0) throw new OpRefused('field-exists', 'the field is already in the schema');
  for (let i = 0; i < v.names.length; i++) {
    const other = v.names[i];
    if (typeof other === 'string' && (apply(startsWith, other, [`${name}.`]) || apply(startsWith, name, [`${other}.`])))
      throw new OpRefused('binding-path', 'a field path cannot contain or extend another field path');
  }
  /** @type {Change} */
  const update = { __proto__: null, field: { __proto__: null, name, entry: { __proto__: null, field: thaw(data),
    index: v.fields.length } } };
  const field = { __proto__: null, name, type };
  if (seeded) update.value = checkedValue(v, field, initial);
  if (bindBlockId !== undefined) {
    const index = blockAt(v, bindBlockId);
    update.blocks = [blockChange(v, index, bindBlock(v, index, { field: name }, field))];
  }
  return change(v, update, 'add-doc-field', 'remove-doc-field');
}

/** @template {BindingSection} S @param {View} v @param {unknown} name @returns {Result<S>} */
function removeField(v, name) {
  const path = checkedPath(fieldPath(name));
  if (!path) throw new OpRefused('binding-path', 'a field needs a safe name');
  if (indexOf(v.names, name) < 0) throw new OpRefused('binding-field', 'the field is absent from the schema');
  /** @type {BlockChange[]} */ const blocks = [];
  for (let i = 0; i < v.blocks.length; i++) {
    const binding = v.r.own('state', v.blocks[i], 'binding');
    if (v.r.own('state', binding, 'field') === name) append(blocks, blockChange(v, i, detach(v, i)));
  }
  return change(v, { __proto__: null, field: { __proto__: null, name: /** @type {string} */ (name) },
    value: { __proto__: null, path }, blocks }, 'remove-doc-field', 'add-doc-field');
}

/** Apply and capture the touched slots together, so a refusal returns no partial state.
 * @template {BindingSection} S @param {View} v @param {Change} update @param {BindingOp['op']} forward
 * @param {BindingOp['op']} reverse @returns {Result<S>} */
function change(v, update, forward, reverse) {
  let section = v.section, doc = v.doc, schema = v.schema;
  /** @type {Change} */ const back = { __proto__: null };
  if (update.blocks?.length) {
    /** @type {BlockChange[]} */ const prior = [], blocks = [];
    for (let i = 0; i < update.blocks.length; i++) {
      const at = blockAt(v, update.blocks[i].id);
      append(prior, blockChange(v, at, v.blocks[at]));
    }
    for (let i = 0; i < v.blocks.length; i++) {
      let next = v.blocks[i];
      for (let j = 0; j < update.blocks.length; j++) {
        if (update.blocks[j].id === v.ids[i]) next = update.blocks[j].block;
      }
      append(blocks, next);
    }
    back.blocks = prior;
    section = spread(v.r, v.section);
    put(section, 'blocks', blocks);
  }
  if (update.field) {
    const { name, entry } = update.field, at = indexOf(v.names, name);
    /** @type {unknown[]} */ const fields = [];
    back.field = { __proto__: null, name };
    if (at !== -1) back.field.entry = { __proto__: null, field: v.fields[at], index: at };
    let placed = !entry;
    for (let i = 0; i < v.fields.length; i++) {
      if (!placed && fields.length === entry.index) placed = append(fields, entry.field) === undefined;
      if (i !== at) append(fields, v.fields[i]);
    }
    if (!placed) append(fields, entry.field);
    schema = spread(v.r, v.schema);
    put(schema, 'fields', fields);
  }
  if (update.value) {
    const result = changeValue(v, doc, update.value.path, 0, update.value.entry);
    doc = result.doc;
    if (result.back) back.value = result.back;
  }
  const out = spread(v.r, v.state);
  put(out, 'section', section); put(out, 'doc', doc); put(out, 'schema', schema);
  const state = /** @type {BindingState<S>} */ (/** @type {unknown} */ (out));
  return { state, inverse: inverse(back, forward, reverse) };
}
