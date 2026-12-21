// Turns one canvas block into a typed document field in a single gesture: plan, apply, undo. The state and options
// are read once per call as own data (field-create-state.js over field-create-read.js), so no getter runs, no
// prototype supplies a slot and a callable proxy is refused before any trap fires; helpers get copies only. A plan
// or inverse this module did not make is refused unread. The next state keeps every untouched slot of the caller's.
import { bindingFinding, fieldPath, resolveBlockValue } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { MISSING, copyOf, isData, readOf, valueAt, visit, withCall } from './field-create-read.js';
import { docWith, listWith, plainOf, rebuilt, sameData, viewOf } from './field-create-state.js';
import { accepts, keyFor, labelText, seedFor } from './field-create-seed.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').BindingSection} BindingSection */
/** @typedef {import('../model/binding.js').FieldSchema} FieldSchema */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @typedef {import('./field-create-read.js').Call} Call */
/** @typedef {import('./field-create-state.js').View} View */
/** @template {BindingSection} [S=BindingSection]
 * @typedef {import('./binding.js').BindingState<S> & { readOnly?: boolean }} State */
/** @typedef {import('./field-create-seed.js').CanvasFieldType} CanvasFieldType */
/** @typedef {{ label?: string, type?: CanvasFieldType }} FieldOptions */

const SavedReflect = Reflect, SavedObject = Object, SavedWeakSet = WeakSet, SavedSet = Set, SavedString = String;
const apply = SavedReflect.apply, construct = SavedReflect.construct, hasOwn = SavedObject.hasOwn;
const freeze = SavedObject.freeze, structured = structuredClone;
const weakAdd = SavedWeakSet.prototype.add, weakHas = SavedWeakSet.prototype.has, setAdd = SavedSet.prototype.add;
const setHas = SavedSet.prototype.has;
const includes = Array.prototype.includes, trim = SavedString.prototype.trim;

const TYPES = /** @type {const} */ ({
  text: { schema: 'text', mode: 'text' }, 'rich-text': { schema: 'portableDoc', mode: 'rich' },
  url: { schema: 'url', mode: 'link' }, media: { schema: 'image', mode: 'media' },
  number: { schema: 'number', mode: 'value' }, boolean: { schema: 'boolean', mode: 'value' },
});

const TARGET = Symbol('field creation target');
const RESTORE = Symbol('field creation inverse');
/** Plans and inverses this module made: anything else is refused before it is read. */
const PLANS = construct(SavedWeakSet, []), UNDOS = construct(SavedWeakSet, []);
/** @typedef {Readonly<{ op: 'create-field', blockId: string, type: CanvasFieldType,
 *   field: Readonly<FieldSchema>, binding: Readonly<FieldBinding>, initialValue: unknown,
 *   [TARGET]: { block: unknown, sectionId: unknown } }>} Plan */
/** @typedef {Readonly<{ op: 'undo-create-field',
 *   [RESTORE]: { plan: Plan, block: unknown, attached: unknown } }>} Undo */
/** @typedef {import('./field-create-read.js').Read} Read */
/** @typedef {{ __proto__: null, at: number, item: unknown, read: Read, block: Record<string, unknown> }} Target */

/** The one block `id` names, its own data copied; an accessor on it is refused as `block`.
 * @param {Call} call @param {View} view @param {unknown} id @returns {Target} */
function target(call, view, id) {
  let at = -1, count = 0;
  for (let i = 0; i < view.blocks.length; i++) if (view.blocks[i].read && view.blocks[i].id === id) count++, at = i;
  const read = at < 0 ? null : view.blocks[at].read, type = read ? valueAt(read, 'type') : undefined;
  if (!read || typeof id !== 'string' || !apply(trim, id, []) || count !== 1 || typeof type !== 'string'
    || !apply(trim, type, [])) throw new OpRefused('block', 'select one existing block');
  for (let i = 0; i < read.entries.length; i++)
    if (read.entries[i] !== MISSING && !isData(read.entries[i]))
      throw new OpRefused('block', 'the block has an accessor');
  const item = view.blocks[at].item;
  const block = /** @type {Record<string, unknown>} */ (copyOf(call, item, 3, 'block', 'binding-value').copy);
  if (view.readOnly || block.readOnly === true || block.locked === true)
    throw new OpRefused('read-only', 'the block is read-only');
  return { __proto__: null, at, item, read, block };
}

/** @param {Record<string, unknown>} block */
function unbound(block) {
  if (block.binding !== undefined) throw new OpRefused('binding', 'the block already has a binding');
}

/** The first segment of a string path, else undefined; nothing but a string reaches fieldPath. @param {unknown} path */
const headOf = (path) => typeof path === 'string' ? fieldPath(path)?.[0] : undefined;

/** Every key the doc, the schema or a binding holds. @param {View} view @returns {Set<unknown>} */
function occupiedKeys(view) {
  const keys = construct(SavedSet, []);
  const add = (/** @type {unknown} */ key) => apply(setAdd, keys, [key]);
  for (let i = 0; i < view.doc.keys.length; i++) if (typeof view.doc.keys[i] === 'string') add(view.doc.keys[i]);
  for (let i = 0; i < view.fields.length; i++) {
    add(headOf(view.fields[i].id));
    add(headOf(view.fields[i].field));
  }
  for (let i = 0; i < view.blocks.length; i++) add(headOf(view.blocks[i].field));
  return keys;
}

/** @param {Record<string, unknown>} block @param {FieldSchema} field @param {FieldBinding} binding */
function checkBinding(block, field, binding) {
  const type = /** @type {string} */ (block.type);
  const contract = apply(hasOwn, undefined, [BLOCK_CONTRACTS, type]) ? BLOCK_CONTRACTS[type] : undefined;
  if (contract && !apply(includes, contract.bindingModes, [binding.mode]))
    throw new OpRefused('binding-type', 'the field type must fit the block');
  const bound = /** @type {BindingBlock} */ (/** @type {unknown} */ ({ __proto__: null, ...block, binding }));
  const schema = /** @type {import('../model/binding.js').DocSchema} */ (/** @type {unknown} */ (
    { __proto__: null, type: '', fields: [field] }));
  const finding = bindingFinding(bound, schema, 'binding');
  if (finding) throw new OpRefused(finding.code, finding.message, [finding]);
}

/** The options' own label and type, read in this call; a function is refused before any trap fires.
 * @param {Call} call @param {unknown} options */
function optionsOf(call, options) {
  visit(call, 0);
  if (options === undefined) return { __proto__: null, label: undefined, type: undefined };
  if (options === null || typeof options !== 'object') throw new OpRefused('field-label', 'options are a record');
  const read = readOf(call, options, 'field-label');
  if (read.list) throw new OpRefused('field-label', 'options are a record');
  visit(call, 1);
  const label = valueAt(read, 'label');
  visit(call, 1);
  return { __proto__: null, label, type: valueAt(read, 'type') };
}

/** @param {State} state @param {string} blockId @param {FieldOptions} [options] @returns {Plan} */
export function planFieldCreation(state, blockId, options) {
  return withCall((call) => {
    const view = viewOf(call, state);
    const { block } = target(call, view, blockId);
    unbound(block);
    const { label, type: asked } = optionsOf(call, options);
    if (label !== undefined && (typeof label !== 'string' || !apply(trim, label, [])))
      throw new OpRefused('field-label', 'a field label must be nonempty text');
    const canvas = resolveBlockValue(/** @type {BindingBlock} */ (/** @type {unknown} */ (block)), {});
    const seed = seedFor(block, canvas, asked);
    const type = seed.type;
    if (typeof type !== 'string' || !apply(hasOwn, undefined, [TYPES, type]))
      throw new OpRefused('field-type', 'unsupported type');
    const kind = TYPES[/** @type {CanvasFieldType} */ (type)];
    const title = typeof label === 'string' ? apply(trim, label, []) : labelText(block, seed.value, type);
    const name = keyFor(title, occupiedKeys(view));
    const field = freeze({ name, title, type: kind.schema });
    const binding = freeze({ field: name, mode: kind.mode });
    checkBinding(block, field, binding);
    const initialValue = plainOf(seed.value);
    if (!accepts(field.type, initialValue))
      throw new OpRefused('binding-value', 'no compatible initial value');
    /** @type {Plan} */ const plan = freeze({ op: /** @type {const} */ ('create-field'), blockId,
      type: /** @type {CanvasFieldType} */ (type), field, binding, initialValue,
      [TARGET]: freeze({ block, sectionId: valueAt(view.section, 'id') }) });
    apply(weakAdd, PLANS, [plan]);
    return plan;
  });
}

/** @template {BindingSection} S @param {State<S>} state @param {Plan | Undo} plan
 * @returns {{state: State<S>, inverse: Plan | Undo}}
 */
export function applyFieldCreation(state, plan) {
  if (apply(weakHas, UNDOS, [plan])) return undoFieldCreation(state, plan);
  if (!apply(weakHas, PLANS, [plan])) throw new OpRefused('op', 'expected a field creation plan');
  const { blockId, field, binding, initialValue, [TARGET]: expected } = /** @type {Plan} */ (plan);
  return withCall((call) => {
    const view = viewOf(call, state);
    const found = target(call, view, blockId);
    unbound(found.block);
    if (valueAt(view.section, 'id') !== expected.sectionId || !sameData(call, found.block, expected.block))
      throw new OpRefused('stale', 'the block changed after planning');
    if (apply(setHas, occupiedKeys(view), [field.name]))
      throw new OpRefused('field-exists', 'the field key is occupied');
    checkBinding(found.block, field, binding);
    const attached = rebuilt(found.read, { binding: { field: field.name, mode: binding.mode } });
    const next = rebuilt(view.state, {
      section: rebuilt(view.section, { blocks: listWith(view.blocks, found.at, attached) }),
      doc: docWith(view.doc, field.name, { value: structured(initialValue) }),
      schema: rebuilt(view.schema, { fields: listWith(view.fields, -1, { ...field }) }),
    });
    const copy = copyOf(call, attached, 3, 'block', 'binding-value').copy;
    /** @type {Undo} */ const inverse = freeze({ op: /** @type {const} */ ('undo-create-field'),
      [RESTORE]: freeze({ plan: /** @type {Plan} */ (plan), block: found.item, attached: copy }) });
    apply(weakAdd, UNDOS, [inverse]);
    return { state: /** @type {State<S>} */ (/** @type {unknown} */ (next)), inverse };
  });
}

/** @template {BindingSection} S @param {State<S>} state @param {Plan | Undo} inverse */
export function undoFieldCreation(state, inverse) {
  if (!apply(weakHas, UNDOS, [inverse])) throw new OpRefused('op', 'expected a field creation inverse');
  const { plan, block, attached } = /** @type {Undo} */ (inverse)[RESTORE];
  const name = plan.field.name;
  return withCall((call) => {
    const view = viewOf(call, state);
    const current = target(call, view, plan.blockId);
    let at = -1, count = 0;
    for (let i = 0; i < view.fields.length; i++) if (view.fields[i].read && view.fields[i].id === name) count++, at = i;
    let peer = false;
    for (let i = 0; i < view.blocks.length; i++)
      if (i !== current.at && headOf(view.blocks[i].field) === name) peer = true;
    const same = (/** @type {unknown} */ live, /** @type {number} */ depth, /** @type {unknown} */ mine) =>
      sameData(call, copyOf(call, live, depth, 'stale', 'stale').copy, copyOf(call, mine, 0, 'stale', 'stale').copy);
    if (valueAt(view.section, 'id') !== plan[TARGET].sectionId || !sameData(call, current.block, attached)
      || count !== 1
      || !same(view.fields[at].item, 3, plan.field) || !same(valueAt(view.doc, name), 2, plan.initialValue) || peer)
      throw new OpRefused('stale', 'the field or binding changed before undo');
    const next = rebuilt(view.state, {
      section: rebuilt(view.section, { blocks: listWith(view.blocks, current.at, block) }),
      doc: docWith(view.doc, name, null),
      schema: rebuilt(view.schema, { fields: listWith(view.fields, at, undefined, true) }),
    });
    return { state: /** @type {State<S>} */ (/** @type {unknown} */ (next)), inverse: plan };
  });
}
