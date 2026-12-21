// Plans one inline field from the Web block and attaches it to the matching block on every Tier-1 surface. Every
// call reads the caller's state and options once, as own data, through inline-bind-flow-read.js and works on that
// copy; what it returns puts the caller's own objects back wherever the copy left them untouched. No live built-in
// is called here, so a getter, a proxy, a polluted prototype or a replaced built-in changes neither the result nor
// the refusal.

import { fieldPath, projectBlock } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { applyBindingOp } from './binding.js';
import { applyFieldCreation, planFieldCreation, undoFieldCreation } from './field-create.js';
import { validateFieldSchema } from './field-schema.js';
import { bindingKeys, blockOf, isolateTargets, namesOf, sameData, slotsOf, snapshot } from './inline-bind-flow-data.js';
import { inlineReader, own, put, refused } from './inline-bind-flow-read.js';

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, ObjectCtor = GLOBAL.Object;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, freeze = ObjectCtor.freeze;
const describe = REFLECT.getOwnPropertyDescriptor, protoOf = REFLECT.getPrototypeOf, hasOwn = ObjectCtor.hasOwn;
const isArray = GLOBAL.Array.isArray, includes = GLOBAL.Array.prototype.includes;
const SavedSet = GLOBAL.Set, setHas = SavedSet.prototype.has, setValues = SavedSet.prototype.values;
const iterNext = /** @type {Iterator<string>} */ (protoOf(apply(setValues, construct(SavedSet, []), []))).next;
const trim = GLOBAL.String.prototype.trim;

const SURFACES = freeze(/** @type {const} */ (['web', 'email', 'tui']));
/** @typedef {typeof SURFACES[number]} Surface */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').BindingSection} Section */
/** @typedef {import('./binding.js').BindingState} BindingState */
/** @typedef {Omit<BindingState, 'section'> & { surfaces: Record<Surface, Section>, readOnly?: boolean }} State */
/** @typedef {ReturnType<typeof planFieldCreation>} FieldPlan */
/** @typedef {Parameters<typeof planFieldCreation>[2]} Options */
/** @typedef {{ surface: Surface, sectionId: unknown, block: Block }} Target */

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isRecord = (v) => v !== null && typeof v === 'object' && !apply(isArray, undefined, [v]);
/** @param {unknown} v @returns {v is unknown[]} */
const isList = (v) => apply(isArray, undefined, [v]);

/** The caller's state, read once by `reader`. @template {State} S @param {ReturnType<typeof inlineReader>} reader
 * @param {S} state @returns {S} */
function readState(reader, state) {
  const copy = reader.read(state);
  if (copy === reader.unread) throw refused('field-state', 'field values and Tier-1 sections are required');
  return /** @type {S} */ (copy);
}

/** @param {State} state @param {string} blockId @returns {Target[]} */
function targets(state, blockId) {
  if (!isRecord(state) || !isRecord(own(state, 'doc')) || !isRecord(own(state, 'surfaces')))
    throw refused('field-state', 'field values and Tier-1 sections are required');
  const schema = own(state, 'schema');
  // A schema without its own list of fields is refused here, so no verb reads `fields` through its prototype.
  if (isRecord(schema) && !isList(own(schema, 'fields'))) {
    const finding = { code: 'field-schema', path: '', message: 'invalid schema' };
    throw refused(finding.code, finding.message, [finding]);
  }
  const findings = validateFieldSchema(schema);
  if (findings.length) throw refused(findings[0].code, findings[0].message, findings);
  /** @type {Target[]} */ const out = [];
  for (let s = 0; s < SURFACES.length; s++) {
    const surface = SURFACES[s], section = own(own(state, 'surfaces'), surface), blocks = own(section, 'blocks');
    if (!isList(blocks)) throw refused('field-state', `${surface} needs a section with blocks`);
    let block, matches = 0;
    for (let i = 0; i < blocks.length; i++) if (own(blocks[i], 'id') === blockId) { block = blocks[i]; matches++; }
    const type = own(block, 'type');
    if (typeof blockId !== 'string' || !apply(trim, blockId, []) || matches !== 1 || typeof type !== 'string'
      || !apply(trim, type, []))
      throw refused('block', `${surface} needs one existing block with data properties`);
    if (own(state, 'readOnly') === true || own(section, 'readOnly') === true || own(block, 'readOnly') === true
      || own(block, 'locked') === true || own(block, 'bindable') === false || own(block, 'editable') === false)
      throw refused('read-only', `${surface} cannot edit the block binding`);
    put(out, s, { __proto__: null, surface, sectionId: own(section, 'id'), block });
  }
  return out;
}

/** @param {Target[]} current @param {Target[]} expected */
function checkTargets(current, expected) {
  for (let i = 0; i < current.length; i++) {
    const { surface, sectionId, block } = current[i];
    if (sectionId !== expected[i].sectionId || !sameData(block, expected[i].block))
      throw refused('stale', `${surface} changed the target block or section`);
  }
}

/** @param {Target} target @param {FieldPlan} plan */
function checkAttachment({ surface, block }, plan) {
  if (own(block, 'binding') !== undefined)
    throw refused('binding', `${surface} already has a block binding`);
  const contract = own(BLOCK_CONTRACTS, /** @type {string} */ (own(block, 'type')));
  if (contract && !apply(includes, own(contract, 'bindingModes'), [plan.binding.mode]))
    throw refused('binding-type', `${surface} needs a compatible binding mode`);
}

/** @template {State} S @param {S} state @param {Target[]} selected @param {FieldPlan} plan */
function stage(state, selected, plan) {
  const { blockId, field: { name }, binding } = plan;
  const { doc, schema, surfaces } = state;
  if (apply(setHas, bindingKeys(state), [name]))
    throw refused('field-exists', 'the field key is referenced by a block');
  for (let i = 0; i < selected.length; i++) checkAttachment(selected[i], plan);

  const web = applyFieldCreation({ section: surfaces.web, doc, schema }, plan);
  const shared = { doc: web.state.doc, schema: web.state.schema };
  const op = /** @type {const} */ ({ op: 'bind-field', id: blockId, field: binding.field, mode: binding.mode });
  const email = applyBindingOp({ ...shared, section: surfaces.email }, op);
  const tui = applyBindingOp({ ...shared, section: surfaces.tui }, op);
  const next = { ...state, ...shared, surfaces: {
    ...surfaces, web: web.state.section, email: email.state.section, tui: tui.state.section,
  } };
  const expected = targets(next, blockId);
  for (let i = 0; i < expected.length; i++) expected[i].block = snapshot(expected[i].block);

  return { state: next, inverse: (/** @type {S} */ current) => {
    const attached = targets(current, blockId);
    checkTargets(attached, expected);
    let taken = apply(setHas, bindingKeys(current, attached), [name]);
    const fields = own(own(current, 'schema'), 'fields');
    if (!isList(fields)) throw refused('stale', 'the field schema changed before undo');
    for (let i = 0; i < fields.length; i++)
      if (own(fields[i], 'name') !== name && fieldPath(own(fields[i], 'key'))?.[0] === name) taken = true;
    if (taken) throw refused('stale', 'another block or field now references the field key');

    const { doc, schema, surfaces } = current;
    const shared = { doc, schema };
    const undoWeb = undoFieldCreation({ ...shared, section: surfaces.web }, web.inverse).state;
    const undoEmail = applyBindingOp({ ...shared, section: surfaces.email }, email.inverse).state;
    const undoTui = applyBindingOp({ ...shared, section: surfaces.tui }, tui.inverse).state;
    return { ...current, doc: undoWeb.doc, schema: undoWeb.schema, surfaces: {
      ...surfaces, web: undoWeb.section, email: undoEmail.section, tui: undoTui.section,
    } };
  } };
}

/** @template {State} S @param {S} before @param {{ state: S, inverse: (state: S) => S }} staged */
function verifyRollback(before, staged) {
  const { doc: prior, ...source } = before;
  const { doc: reverted, ...restored } = staged.inverse(staged.state);
  if (!sameData(source, restored) || apply(protoOf, undefined, [prior]) !== apply(protoOf, undefined, [reverted])
    || !sameData(slotsOf(prior), slotsOf(reverted)))
    throw refused('rollback', 'the inline field change must restore its source state');
}

/** The options as a record with no prototype and only their own label and type. @param {unknown} options
 * @param {ReturnType<typeof inlineReader>} reader */
function readOptions(reader, options) {
  if (options === undefined) return undefined;
  const copy = reader.read(options);
  const words = 'a field label must be nonempty text';
  if (copy === reader.unread || !isRecord(copy)) throw refused('field-label', words);
  const out = /** @type {Options} */ (/** @type {unknown} */ ({ __proto__: null }));
  const label = own(copy, 'label'), type = own(copy, 'type');
  if (label !== undefined && typeof label !== 'string') throw refused('field-label', words);
  if (type !== undefined && typeof type !== 'string') throw refused('field-type', 'unsupported type');
  if (apply(hasOwn, undefined, [copy, 'label'])) put(out, 'label', label);
  if (apply(hasOwn, undefined, [copy, 'type'])) put(out, 'type', type);
  return out;
}

/** Plan one inline field from the Web block and attach it to the matching block on every Tier-1 surface.
 * A plan is a dry run. Preview rechecks a supplied state, and apply and inverse return complete replacement states.
 * Conflicts throw OpRefused. The inverse preserves edits outside the selected blocks and created field.
 * @template {State} S @param {S} state @param {string} blockId @param {Options} [options]
 */
export function planInlineBindFlow(state, blockId, options) {
  const reader = inlineReader();
  const baseline = readState(reader, state), opts = readOptions(reader, options);
  const selected = targets(baseline, blockId);
  const reserved = { __proto__: null }, names = namesOf(baseline.doc), bound = bindingKeys(baseline);
  for (let i = 0; i < names.length; i++) put(reserved, names[i], undefined);
  const each = apply(setValues, bound, []);
  for (let key = apply(iterNext, each, []); !key.done; key = apply(iterNext, each, []))
    put(reserved, key.value, undefined);
  const plan = planFieldCreation({ section: baseline.surfaces.web, schema: baseline.schema, doc: reserved },
    blockId, opts);
  const checked = stage(baseline, selected, plan);
  verifyRollback(baseline, checked);

  /** @param {S} current */
  const prepare = (current) => {
    const latest = targets(current, blockId);
    checkTargets(latest, selected);
    return stage(current, latest, plan);
  };
  return freeze({
    apply: (/** @type {S} */ current) => {
      const call = inlineReader();
      return call.restore(prepare(readState(call, current)).state);
    },
    inverse: (/** @type {S} */ current) => {
      const call = inlineReader();
      const restored = checked.inverse(readState(call, current));
      return call.restore(isolateTargets(restored, targets(restored, blockId)));
    },
    preview: (current = state) => {
      const call = inlineReader(), read = readState(call, current);
      const staged = prepare(read);
      verifyRollback(read, staged);
      const projected = (/** @type {Surface} */ surface) =>
        snapshot(projectBlock(blockOf(staged.state.surfaces[surface], blockId), staged.state.doc));
      const { field, binding, initialValue } = plan;
      return { field, binding, initialValue, rollbackVerified: true,
        surfaces: { web: projected('web'), email: projected('email'), tui: projected('tui') } };
    },
  });
}
