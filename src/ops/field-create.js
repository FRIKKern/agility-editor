import { acceptsFieldValue, bindingFinding, fieldPath, isRecord, resolveBlockValue } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { applyBindingOp } from './binding.js';
import { OpRefused } from './place.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').BindingSection} BindingSection */
/** @typedef {import('../model/binding.js').FieldSchema} FieldSchema */
/** @typedef {import('../model/binding.js').FieldBinding} FieldBinding */
/** @template {BindingSection} [S=BindingSection]
 * @typedef {import('./binding.js').BindingState<S> & { readOnly?: boolean }} State */

const TYPES = /** @type {const} */ ({
  text: { schema: 'text', mode: 'text' }, 'rich-text': { schema: 'portableDoc', mode: 'rich' },
  url: { schema: 'url', mode: 'link' }, media: { schema: 'image', mode: 'media' },
  number: { schema: 'number', mode: 'value' }, boolean: { schema: 'boolean', mode: 'value' },
});
/** @typedef {keyof typeof TYPES} CanvasFieldType */
/** @typedef {{ label?: string, type?: CanvasFieldType }} FieldOptions */

const PREFERRED = new Map(/** @type {[string, CanvasFieldType][]} */ ([
  ['heading', 'text'], ['rich-text', 'rich-text'], ['image', 'media'], ['figure', 'media'],
  ['button', 'url'], ['link', 'url'], ['action', 'url'], ['url', 'url'],
  ['counter', 'number'], ['number', 'number'], ['toggle', 'boolean'], ['boolean', 'boolean'],
]));
const PROSE = new Set(['text', 'paragraph', 'quote', 'callout']);

const TARGET = Symbol('field creation target');
const RESTORE = Symbol('field creation inverse');
/** @typedef {Readonly<{ op: 'create-field', blockId: string, type: CanvasFieldType,
 *   field: Readonly<FieldSchema>, binding: Readonly<FieldBinding>, initialValue: unknown,
 *   [TARGET]: { block: BindingBlock, sectionId: unknown } }>} Plan */
/** @typedef {{ op: 'undo-create-field', [RESTORE]: {
 *   plan: Plan, op: ReturnType<typeof applyBindingOp>['inverse'], block: BindingBlock } }} Undo */

/** @param {unknown} value @param {string} key */
function own(value, key) {
  return isRecord(value) ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** @param {State} state @param {string} id */
function target(state, id) {
  if (!Array.isArray(state?.section?.blocks) || !isRecord(state.doc) || !Array.isArray(state.schema?.fields))
    throw new OpRefused('field-state', 'blocks, values and schema are required');
  const matches = state.section.blocks.filter((block) => own(block, 'id') === id);
  const block = matches[0];
  if (typeof id !== 'string' || !id.trim() || matches.length !== 1 || typeof own(block, 'type') !== 'string'
    || !block.type.trim()) throw new OpRefused('block', 'select one existing block');
  if (Object.values(Object.getOwnPropertyDescriptors(block)).some((slot) => !Object.hasOwn(slot, 'value')))
    throw new OpRefused('block', 'the block has an accessor');
  if ([state, state.section, block].some((entry) => own(entry, 'readOnly') === true) || own(block, 'locked') === true)
    throw new OpRefused('read-only', 'the block is read-only');
  return block;
}

/** @param {BindingBlock} block */
function unbound(block) {
  const slot = Object.getOwnPropertyDescriptor(block, 'binding');
  if (slot ? slot.value !== undefined : 'binding' in block)
    throw new OpRefused('binding', 'the block already has a binding');
}

/** @param {BindingBlock} block @param {CanvasFieldType} type @param {unknown} current */
function seedFor(block, type, current) {
  if (type === 'media') {
    const value = block.content ?? block.src ?? block.value;
    const alt = block.alt;
    if (isRecord(value) || typeof alt !== 'string') return value;
    return { src: value, alt };
  }
  if (type === 'url') {
    return block.href ?? block.content ?? block.value ?? (PREFERRED.get(block.type) === 'url' ? undefined : current);
  }
  if (type === 'text' && acceptsFieldValue('portableDoc', current)) return block.text;
  if (type === 'rich-text' && typeof current === 'string') return { blocks: [{ type: 'text', text: current }] };
  if (typeof current === 'string') {
    const text = current.trim();
    if (type === 'number' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return Number(text);
    if (type === 'boolean' && /^(true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  }
  return current;
}

/** @param {BindingBlock} block @param {unknown} value @returns {CanvasFieldType} */
function inferType(block, value) {
  const preferred = PREFERRED.get(block.type);
  if (preferred) return preferred;
  if (acceptsFieldValue('portableDoc', value)) return 'rich-text';
  if (PROSE.has(block.type)) return 'text';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (acceptsFieldValue('image', block.src) || (isRecord(value) && acceptsFieldValue('image', value))) return 'media';
  if (block.href !== undefined || acceptsFieldValue('url', value)) return 'url';
  return 'text';
}

/** @param {State} state */
function occupiedKeys(state) {
  const keys = new Set(Object.getOwnPropertyNames(state.doc));
  for (const field of state.schema.fields) {
    keys.add(fieldPath(own(field, 'name'))?.[0]);
    keys.add(fieldPath(own(field, 'key'))?.[0]);
  }
  for (const block of state.section.blocks) keys.add(fieldPath(own(own(block, 'binding'), 'field'))?.[0]);
  return keys;
}

/** @param {string} label @param {Set<string>} occupied */
function nextKey(label, occupied) {
  const slug = label.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const base = !slug ? 'field' : /^\d/.test(slug) || !fieldPath(slug) ? `field_${slug}` : slug;
  let key = base;
  for (let n = 2; occupied.has(key); n++) key = `${base}_${n}`;
  return key;
}

/** @param {BindingBlock} block @param {FieldSchema} field @param {FieldBinding} binding */
function checkBinding(block, field, binding) {
  const contract = Object.hasOwn(BLOCK_CONTRACTS, block.type) ? BLOCK_CONTRACTS[block.type] : undefined;
  if (contract && !contract.bindingModes.includes(binding.mode))
    throw new OpRefused('binding-type', 'the field type must fit the block');
  const finding = bindingFinding({ ...block, binding }, { type: '', fields: [field] }, 'binding');
  if (finding) throw new OpRefused(finding.code, finding.message, [finding]);
}

/** @param {unknown} value @param {Map<object, any>} [seen] */
function snapshot(value, seen = new Map()) {
  if (value == null || ['string', 'number', 'boolean'].includes(typeof value)) return value;
  if (typeof value !== 'object' || ![null, Object.prototype, Array.prototype].includes(Object.getPrototypeOf(value)))
    throw new OpRefused('binding-value', 'field content must be plain data');
  if (seen.has(value)) return seen.get(value);
  const copy = Array.isArray(value) ? new Array(value.length) : {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (!Object.hasOwn(slot, 'value')) throw new OpRefused('binding-value', 'field content has an accessor');
    Object.defineProperty(copy, key, { value: snapshot(slot.value, seen), enumerable: true });
  }
  return Object.freeze(copy);
}

/** @param {unknown} a @param {unknown} b @param {Map<object, object>} [seen] */
function sameData(a, b, seen = new Map()) {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false;
  const proto = Object.getPrototypeOf(a);
  if (proto !== Object.getPrototypeOf(b) || ![null, Object.prototype, Array.prototype].includes(proto)) return false;
  if (seen.has(a)) return seen.get(a) === b;
  seen.set(a, b);
  const left = Object.getOwnPropertyDescriptors(a), right = Object.getOwnPropertyDescriptors(b);
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key)
    && left[key].get === right[key].get && left[key].set === right[key].set
    && sameData(left[key].value, right[key].value, seen));
}

/** @param {State} state @param {string} blockId @param {FieldOptions} [options] @returns {Plan} */
export function planFieldCreation(state, blockId, options = {}) {
  const block = target(state, blockId);
  unbound(block);
  const label = options?.label;
  if (!isRecord(options) || (label !== undefined && (typeof label !== 'string' || !label.trim())))
    throw new OpRefused('field-label', 'a field label must be nonempty text');
  const { content } = block;
  const canvasValue = resolveBlockValue(block, {});
  const prose = PROSE.has(block.type) && !acceptsFieldValue('portableDoc', content);
  const current = prose || block.type === 'heading' ? canvasValue : content ?? block.value ?? canvasValue;
  const type = options.type === undefined ? inferType(block, current) : options.type;
  if (typeof type !== 'string' || !Object.hasOwn(TYPES, type)) throw new OpRefused('field-type', 'unsupported type');

  const value = seedFor(block, type, current);
  const labels = [block.label, block.title, block.name, block.heading, block.text, own(value, 'alt'), block.caption,
    type === 'text' ? value : undefined];
  const suggested = labels.find((label) => typeof label === 'string' && label.trim());
  const title = label?.trim() ?? (typeof suggested === 'string' ? suggested.trim() : block.type);
  const name = nextKey(title, occupiedKeys(state));
  const field = Object.freeze({ name, title, type: TYPES[type].schema });
  const binding = Object.freeze({ field: name, mode: TYPES[type].mode });
  checkBinding(block, field, binding);
  const initialValue = snapshot(value);
  if (!acceptsFieldValue(field.type, initialValue))
    throw new OpRefused('binding-value', 'no compatible initial value');
  return Object.freeze({ op: 'create-field', blockId, type, field, binding, initialValue,
    [TARGET]: { block, sectionId: own(state.section, 'id') } });
}

/** @template {BindingSection} S @param {State<S>} state @param {Plan | Undo} plan
 * @returns {{state: State<S>, inverse: Plan | Undo}}
 */
export function applyFieldCreation(state, plan) {
  if (plan?.op === 'undo-create-field') return undoFieldCreation(state, plan);
  if (plan?.op !== 'create-field' || !plan[TARGET]) throw new OpRefused('op', 'expected a field creation plan');
  const { blockId, field, binding, initialValue, [TARGET]: expected } = plan;
  const block = target(state, blockId);
  unbound(block);
  if (own(state.section, 'id') !== expected.sectionId || !sameData(block, expected.block))
    throw new OpRefused('stale', 'the block changed after planning');
  if (occupiedKeys(state).has(field.name)) throw new OpRefused('field-exists', 'the field key is occupied');

  const added = applyBindingOp(state, { op: 'add-doc-field', field, bindBlockId: blockId, initialValue });
  const bound = applyBindingOp(added.state, { op: 'bind-field', id: blockId, ...binding }).state;
  const attached = bound.section.blocks.find(({ id }) => id === blockId);
  /** @type {Undo} */
  const inverse = { op: 'undo-create-field', [RESTORE]: { plan, op: added.inverse, block: attached } };
  return { state: bound, inverse };
}

/** @template {BindingSection} S @param {State<S>} state @param {Plan | Undo} inverse */
export function undoFieldCreation(state, inverse) {
  if (inverse?.op !== 'undo-create-field' || !inverse[RESTORE])
    throw new OpRefused('op', 'expected a field creation inverse');
  const { plan, op, block } = inverse[RESTORE];
  const { name } = plan.field;
  const current = target(state, plan.blockId);
  const fields = state.schema.fields.filter((field) => field.name === name);
  if (own(state.section, 'id') !== plan[TARGET].sectionId || !sameData(current, block)
    || fields.length !== 1 || !sameData(fields[0], plan.field) || !sameData(own(state.doc, name), plan.initialValue)
    || state.section.blocks.some((peer) => peer !== current
      && fieldPath(own(own(peer, 'binding'), 'field'))?.[0] === name))
    throw new OpRefused('stale', 'the field or binding changed before undo');
  return { state: applyBindingOp(state, op).state, inverse: plan };
}
