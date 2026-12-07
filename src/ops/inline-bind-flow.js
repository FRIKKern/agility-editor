import { fieldPath, isRecord, projectBlock } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { applyBindingOp } from './binding.js';
import { applyFieldCreation, planFieldCreation, undoFieldCreation } from './field-create.js';
import { validateFieldSchema } from './field-schema.js';
import { OpRefused } from './place.js';

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
/** @typedef {typeof SURFACES[number]} Surface */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').BindingSection} Section */
/** @typedef {import('./binding.js').BindingState} BindingState */
/** @typedef {Omit<BindingState, 'section'> & { surfaces: Record<Surface, Section>, readOnly?: boolean }} State */
/** @typedef {ReturnType<typeof planFieldCreation>} FieldPlan */
/** @typedef {Parameters<typeof planFieldCreation>[2]} Options */
/** @typedef {{ surface: Surface, sectionId: unknown, block: Block }} Target */

function own(/** @type {unknown} */ value, /** @type {string} */ key) {
  return isRecord(value) ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** @param {State} state @param {string} blockId @returns {Target[]} */
function targets(state, blockId) {
  if (!isRecord(state?.doc) || !isRecord(state.surfaces))
    throw new OpRefused('field-state', 'field values and Tier-1 sections are required');
  const findings = validateFieldSchema(state.schema);
  if (findings.length) throw new OpRefused(findings[0].code, findings[0].message, findings);
  return SURFACES.map((surface) => {
    const section = own(state.surfaces, surface);
    const blocks = own(section, 'blocks');
    if (!Array.isArray(blocks)) throw new OpRefused('field-state', `${surface} needs a section with blocks`);
    const matches = blocks.filter((block) => own(block, 'id') === blockId);
    const [block] = matches;
    const type = own(block, 'type');
    if (typeof blockId !== 'string' || !blockId.trim() || matches.length !== 1 || typeof type !== 'string'
      || !type.trim() || Object.values(Object.getOwnPropertyDescriptors(block)).some((slot) => !('value' in slot)))
      throw new OpRefused('block', `${surface} needs one existing block with data properties`);
    if ([state, section, block].some((entry) => own(entry, 'readOnly') === true) || own(block, 'locked') === true
      || own(block, 'bindable') === false || own(block, 'editable') === false)
      throw new OpRefused('read-only', `${surface} cannot edit the block binding`);
    return { surface, sectionId: own(section, 'id'), block };
  });
}

/** @param {State} state @param {Target[]} [ignoreBindings] */
function bindingKeys(state, ignoreBindings = []) {
  const keys = new Set();
  const add = (ref) => {
    const key = fieldPath(ref)?.[0];
    if (key) keys.add(key);
  };
  for (const surface of SURFACES) {
    const ignored = ignoreBindings.find((target) => target.surface === surface)?.block;
    const seen = new Set();
    const visit = (blocks) => {
      if (!Array.isArray(blocks) || seen.has(blocks)) return;
      seen.add(blocks);
      for (const block of blocks) {
        if (block !== ignored) add(own(own(block, 'binding'), 'field'));
        const refs = own(own(block, 'intent'), 'boundFieldRefs');
        if (Array.isArray(refs)) refs.forEach(add);
        visit(own(block, 'blocks'));
      }
    };
    visit(state.surfaces[surface].blocks);
  }
  return keys;
}

const plainData = (value) => value !== null && typeof value === 'object'
  && [Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(value));

// Capture selected data independently of the inputs and the state returned by apply.
function snapshot(value, seen = new Map()) {
  if (!plainData(value)) return value;
  if (seen.has(value)) return seen.get(value);
  const copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  for (const key of Reflect.ownKeys(value)) {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if ('value' in slot) slot.value = snapshot(slot.value, seen);
    Object.defineProperty(copy, key, slot);
  }
  return copy;
}

function sameData(a, b, seen = new Map()) {
  if (Object.is(a, b)) return true;
  if (!plainData(a) || !plainData(b) || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (seen.has(a)) return seen.get(a) === b;
  seen.set(a, b);
  const keys = Reflect.ownKeys(a);
  return keys.length === Reflect.ownKeys(b).length && keys.every((key) => {
    const left = Object.getOwnPropertyDescriptor(a, key), right = Object.getOwnPropertyDescriptor(b, key);
    return right && ('value' in left) === ('value' in right) && left.get === right.get && left.set === right.set
      && sameData(left.value, right.value, seen);
  });
}

/** @param {Target[]} current @param {Target[]} expected */
function checkTargets(current, expected) {
  for (const [index, { surface, sectionId, block }] of current.entries()) {
    const prior = expected[index];
    if (sectionId !== prior.sectionId || !sameData(block, prior.block))
      throw new OpRefused('stale', `${surface} changed the target block or section`);
  }
}

/** @template {State} S @param {S} state @param {Target[]} selected */
function isolateTargets(state, selected) {
  const surfaces = { ...state.surfaces };
  for (const { surface, block } of selected) {
    const section = surfaces[surface];
    const blocks = section.blocks.map((entry) => entry === block ? snapshot(block) : entry);
    surfaces[surface] = { ...section, blocks };
  }
  return { ...state, surfaces };
}

/** @param {Target} target @param {FieldPlan} plan */
function checkAttachment({ surface, block }, plan) {
  if (own(block, 'binding') !== undefined || (!Object.hasOwn(block, 'binding') && 'binding' in block))
    throw new OpRefused('binding', `${surface} already has a block binding`);
  const contract = own(BLOCK_CONTRACTS, block.type);
  if (contract && !contract.bindingModes.includes(plan.binding.mode))
    throw new OpRefused('binding-type', `${surface} needs a compatible binding mode`);
}

/** @template {State} S @param {S} state @param {Target[]} selected @param {FieldPlan} plan */
function stage(state, selected, plan) {
  const { blockId, field: { name }, binding } = plan;
  const { doc, schema, surfaces } = state;
  if (bindingKeys(state).has(name)) throw new OpRefused('field-exists', 'the field key is referenced by a block');
  for (const target of selected) checkAttachment(target, plan);

  const web = applyFieldCreation({ section: surfaces.web, doc, schema }, plan);
  const shared = { doc: web.state.doc, schema: web.state.schema };
  const op = /** @type {const} */ ({ op: 'bind-field', id: blockId, ...binding });
  const email = applyBindingOp({ ...shared, section: surfaces.email }, op);
  const tui = applyBindingOp({ ...shared, section: surfaces.tui }, op);
  const next = { ...state, ...shared, surfaces: {
    ...surfaces, web: web.state.section, email: email.state.section, tui: tui.state.section,
  } };
  const expected = targets(next, blockId).map((target) => ({ ...target, block: snapshot(target.block) }));

  return { state: next, inverse: (/** @type {S} */ current) => {
    const attached = targets(current, blockId);
    checkTargets(attached, expected);
    if (bindingKeys(current, attached).has(name) || current.schema.fields.some((field) => field.name !== name
      && fieldPath(own(field, 'key'))?.[0] === name))
      throw new OpRefused('stale', 'another block or field now references the field key');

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
  if (!sameData(source, restored) || Object.getPrototypeOf(prior) !== Object.getPrototypeOf(reverted)
    || !sameData(Object.getOwnPropertyDescriptors(prior), Object.getOwnPropertyDescriptors(reverted)))
    throw new OpRefused('rollback', 'the inline field change must restore its source state');
}

/** Plan one inline field from the Web block and attach it to the matching block on every Tier-1 surface.
 * A plan is a dry run. Preview rechecks a supplied state, and apply and inverse return complete replacement states.
 * Conflicts throw OpRefused. The inverse preserves edits outside the selected blocks and created field.
 * @template {State} S @param {S} state @param {string} blockId @param {Options} [options]
 */
export function planInlineBindFlow(state, blockId, options) {
  const baseline = isolateTargets(state, targets(state, blockId));
  const selected = targets(baseline, blockId);
  const reserved = [...Object.getOwnPropertyNames(state.doc), ...bindingKeys(state)];
  const doc = Object.fromEntries(reserved.map((key) => [key, undefined]));
  const plan = planFieldCreation({ section: baseline.surfaces.web, schema: state.schema, doc }, blockId, options);
  const checked = stage(baseline, selected, plan);
  verifyRollback(baseline, checked);

  const prepare = (/** @type {S} */ current) => {
    const latest = targets(current, blockId);
    checkTargets(latest, selected);
    return stage(current, latest, plan);
  };
  return Object.freeze({
    apply: (/** @type {S} */ current) => prepare(current).state,
    inverse: (/** @type {S} */ current) => {
      const restored = checked.inverse(current);
      return isolateTargets(restored, targets(restored, blockId));
    },
    preview: (current = state) => {
      const staged = prepare(current);
      verifyRollback(current, staged);
      const projected = (surface) => {
        const block = staged.state.surfaces[surface].blocks.find(({ id }) => id === blockId);
        return snapshot(projectBlock(block, staged.state.doc));
      };
      const { field, binding, initialValue } = plan;
      return { field, binding, initialValue, rollbackVerified: true,
        surfaces: { web: projected('web'), email: projected('email'), tui: projected('tui') } };
    },
  });
}
