import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { OpRefused } from '../ops/place.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/binding.js').FieldSchema} Field */
/** @typedef {import('../model/binding.js').FieldBinding} Binding */
/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {{ block: Data, projected: boolean }} Element */

const SLOT_MODES = new Map(Object.entries({ title: ['text'], subtitle: ['text'], body: ['text', 'rich', 'value'],
  caption: ['text'], badge: ['text', 'value'], meta: ['text', 'value'], media: ['media'], action: ['link'],
  cta: ['link'] }));

/** @returns {never} */
function refuse(code) { throw new OpRefused(code, code); }

function record(value) {
  if (Array.isArray(value) || !isDataRecord(value)) refuse('invalid-data');
  return value;
}

/** @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(value, key) {
  const entry = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key) : undefined;
  if (entry?.enumerable && Object.hasOwn(entry, 'value')) return entry.value;
  if (entry) refuse('invalid-data');
}

function arrayKeys(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) refuse('invalid-data');
  const length = Object.getOwnPropertyDescriptor(value, 'length').value;
  // Count present keys before walking the list.
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length') refuse('invalid-data');
  return keys;
}

/** Snapshot acyclic own data. @param {unknown} source */
function snapshot(source) {
  const seen = new Map(), stack = [];
  function copy(value) {
    if (value == null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value))
      return value;
    if (seen.has(value)) {
      const prior = seen.get(value);
      if (!Object.isFrozen(prior)) refuse('invalid-data');
      return prior;
    }
    const list = Array.isArray(value);
    const keys = list ? arrayKeys(value) : Reflect.ownKeys(record(value));
    const target = list ? [] : Object.create(Object.getPrototypeOf(value));
    seen.set(value, target);
    stack.push({ value, target, keys, index: 0 });
    return target;
  }
  const result = copy(source);
  while (stack.length) {
    const frame = stack.at(-1);
    const { value, target, keys, index } = frame;
    if (index === keys.length) { Object.freeze(target); stack.pop(); continue; }
    const key = keys[frame.index++];
    if (typeof key !== 'string') refuse('invalid-data');
    Object.defineProperty(target, key, { value: copy(own(value, key)), enumerable: true });
  }
  return result;
}

function surface(value) {
  if (!isTier1Surface(value)) refuse('surface');
  return normalizeSurfaceId(value);
}

const revision = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const named = (value) => typeof value === 'string' && value.trim().length > 0;
const projected = (data) => own(data, 'readOnly') === true || own(data, 'source') === 'projection';

function slotData(block, name) {
  const slots = own(block, 'slots');
  const inline = own(slots === undefined ? undefined : record(slots), name);
  const legacy = own(block, name);
  if (inline !== undefined && legacy !== undefined) refuse('slot-conflict');
  return inline ?? legacy;
}

function indexBlocks(list, readOnly, index) {
  for (const pending = [[list, readOnly]]; pending.length;) {
    const [blocks, inherited] = pending.pop();
    for (const key of arrayKeys(blocks)) {
      const block = record(own(blocks, key)), id = own(block, 'id'), type = own(block, 'type');
      if (!named(id) || !named(type) || index.has(id)) refuse('element');
      const immutable = inherited || projected(block), items = slotData(block, 'items');
      index.set(id, { block, projected: immutable });
      if (type === 'section') pending.push([own(block, 'blocks'), immutable]);
      if (items !== undefined) pending.push([items, immutable]);
    }
  }
}

function prepare(input, options) {
  const state = record(snapshot(input)), rev = own(state, 'rev');
  if (!revision(rev)) refuse('revision');
  const doc = record(own(state, 'doc')), schema = record(own(state, 'schema'));
  const declarations = own(schema, 'fields');
  if (!named(own(schema, 'type'))) refuse('field-schema');
  /** @type {Map<string, Field>} */ const fields = new Map();
  for (const key of arrayKeys(declarations)) {
    const entry = record(own(declarations, key));
    const name = own(entry, 'name'), type = own(entry, 'type');
    if (!fieldPath(name) || fields.has(name) || !isFieldType(type)) refuse('field-schema');
    fields.set(name, { ...entry, name, type, title: own(entry, 'title') });
  }
  for (const name of fields.keys()) {
    const path = fieldPath(name);
    while (path.pop()) if (fields.has(path.join('.'))) refuse('field-schema');
  }
  /** @type {Partial<Record<Surface, Data>>} */ const surfaces = {};
  /** @type {Map<Surface, Map<string, Element>>} */ const elements = new Map();
  const views = record(own(state, 'surfaces'));
  for (const key of Object.keys(views)) {
    const id = surface(key), view = record(own(views, key));
    if (elements.has(id)) refuse('surface-duplicate');
    const index = new Map();
    indexBlocks(own(view, 'blocks'), projected(state) || projected(view), index);
    elements.set(id, index);
    surfaces[id] = view;
  }
  const ids = own(record(snapshot(options)), 'surfaces');
  const included = ids === undefined ? TIER1_SURFACE_IDS : arrayKeys(ids).map((key) => surface(own(ids, key)));
  const current = Object.freeze({ ...state, doc, rev, surfaces: Object.freeze(surfaces) });
  return { state: current, fields, elements, included };
}

/** @typedef {ReturnType<typeof prepare>} Context */
/** @param {Context} ctx @param {string} [slot] */
function bindingField(ctx, block, attachment, slot) {
  if (attachment === undefined) refuse('binding');
  const data = record(attachment), name = own(data, 'field');
  if (!fieldPath(name)) refuse('binding-path');
  const field = ctx.fields.get(name);
  if (!field) refuse('binding-field');
  const type = slot === undefined ? own(block, 'type') : 'slot';
  /** @type {Binding} */ const binding = { field: name, mode: own(data, 'mode'), fallback: own(data, 'fallback') };
  const schema = { type: '', fields: [field] }, blockBinding = { id: '', type, binding };
  const issue = bindingFinding(blockBinding, schema, 'binding');
  if (issue) refuse(issue.code);
  const allowed = slot === undefined ? (type === 'section' ? [] : own(own(BLOCK_CONTRACTS, type), 'bindingModes'))
    : SLOT_MODES.get(slot);
  if (allowed && !allowed.some((mode) => (binding.mode === undefined || binding.mode === mode) &&
    !bindingFinding({ ...blockBinding, binding: { ...binding, mode } }, schema, 'binding'))) refuse('binding-type');
  return field;
}

/** @param {Data} doc @param {Field} field */
function writeField(doc, field, value) {
  const path = fieldPath(field.name), leaf = path.pop();
  const parents = [doc];
  for (const key of path) parents.push(record(own(parents.at(-1), key) ?? {}));
  const parent = parents.pop(), prior = own(parent, leaf);
  if (!acceptsFieldValue(field.type, value) || (prior != null && !acceptsFieldValue(field.type, prior)))
    refuse('binding-value');
  const updated = Object.freeze({ ...parent, [leaf]: value });
  return path.reduceRight((child, key, i) => Object.freeze({ ...parents[i], [key]: child }), updated);
}

/** @param {Context} ctx */
function invalidation(ctx, changed) {
  const result = { web: [], email: [], tui: [] };
  for (const id of TIER1_SURFACE_IDS) {
    const hits = result[id];
    if (ctx.included.includes(id)) for (const [blockId, { block }] of ctx.elements.get(id) ?? []) {
      const refs = own(own(block, 'intent'), 'boundFieldRefs');
      const bindings = [own(block, 'binding'), ...Array.from(SLOT_MODES.keys(), (slot) =>
        own(slotData(block, slot), 'binding'))];
      if (bindings.some((b) => changed.has(own(b, 'field'))) ||
          (refs !== undefined && arrayKeys(refs).some((key) => changed.has(own(refs, key))))) hits.push(blockId);
    }
    Object.freeze(hits.sort());
  }
  return Object.freeze(result);
}

/** @param {Context} ctx */
function edit(ctx, input) {
  const intent = record(snapshot(input));
  const { rev } = ctx.state, fence = own(intent, 'ifRev');
  if (!revision(fence) || rev === Number.MAX_SAFE_INTEGER) refuse('revision');
  if (fence !== rev) refuse('revision-conflict');
  const id = surface(own(intent, 'surface')), source = own(intent, 'source');
  if (source !== undefined && source !== 'authored' && source !== 'projection') refuse('source');
  const blockId = own(intent, 'blockId');
  const element = named(blockId) && ctx.elements.get(id)?.get(blockId);
  if (projected(intent) || (element && element.projected)) refuse('projection-loopback');
  if (!element) refuse('element');
  const { block } = element, slot = own(intent, 'slot');
  if (slot !== undefined && (typeof slot !== 'string' || !SLOT_MODES.has(slot))) refuse('slot');
  const child = slot === undefined ? undefined : slotData(block, slot);
  if (projected(child)) refuse('projection-loopback');
  const field = bindingField(ctx, block, slot === undefined ? own(block, 'binding') : own(child, 'binding'), slot);
  const expected = own(intent, 'field');
  if (expected !== undefined && expected !== field.name) refuse('binding-field');
  if (own(field, 'readOnly') === true) refuse('read-only');
  const doc = writeField(ctx.state.doc, field, own(intent, 'value'));
  ctx.state = Object.freeze({ ...ctx.state, doc, rev: rev + 1 });
  return { surface: id, field: field.name };
}

function failure(error, failedIndex = undefined) {
  if (!(error instanceof OpRefused)) throw error;
  return Object.freeze({ ok: /** @type {const} */ (false), reason: error.code, failedIndex });
}

/** Edit {surface, blockId, slot?, field?, value, ifRev, source?} against {rev, doc, schema, surfaces}.
 * Views hold blocks and may be marked readOnly or source: 'projection'. */
export function dispatchSpineEdit(docState, intent, options = {}) {
  try {
    const ctx = prepare(docState, options), change = edit(ctx, intent);
    return Object.freeze({ ok: /** @type {const} */ (true), state: ctx.state, rev: ctx.state.rev, ...change,
      invalidated: invalidation(ctx, new Set([change.field])) });
  } catch (error) { return failure(error); }
}

/** Route field paths to sorted IDs. options.surfaces filters all three APIs. */
export function planSurfaceInvalidation(docState, changedFieldIds, options = {}) {
  try {
    const ctx = prepare(docState, options), changed = new Set();
    for (const key of arrayKeys(changedFieldIds)) {
      const field = own(changedFieldIds, key);
      if (typeof field !== 'string' || !ctx.fields.has(field)) refuse('binding-field');
      changed.add(field);
    }
    return Object.freeze({ ok: /** @type {const} */ (true), invalidated: invalidation(ctx, changed) });
  } catch (error) { return failure(error); }
}

/** A batch fences in sequence and rolls back on refusal. */
export function summarizeDispatchBatch(docState, intents, options = {}) {
  let index;
  try {
    const ctx = prepare(docState, options), fields = new Set(), keys = arrayKeys(intents);
    for (index = 0; index < keys.length; index++) fields.add(edit(ctx, own(intents, keys[index])).field);
    index = undefined;
    return Object.freeze({ ok: /** @type {const} */ (true), state: ctx.state, rev: ctx.state.rev,
      fields: Object.freeze([...fields].sort()), invalidated: invalidation(ctx, fields) });
  } catch (error) { return failure(error, index); }
}
