import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { createFieldFromBlock, diffFieldSchemas, validateFieldSchema } from './field-schema.js';
import { OpRefused } from './place.js';
import { buildFieldGraph, fanOut, idsOf } from './field-graph-build.js';
import { copyIn, listed, readCall, slotOf } from './field-graph-read.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('./field-schema.js').DynamicField} Field */
/** @typedef {{ type: string, fields: Field[] }} Schema */
/** @typedef {'web' | 'email' | 'tui'} Surface */
/** @typedef {{ blocks: readonly Block[] }} BlockList */
/** @typedef {{
 *   web?: BlockList, email?: BlockList | ReturnType<typeof import('./mail-transform.js').transformWebToMail>,
 *   tui?: BlockList | { nodes: { block: Block }[] }
 * }} Surfaces */
/** @typedef {{ surface: Surface, id: string, path: string }} Location */
/** @typedef {Location & { field: string, token: string, direct: boolean }} Edge */
/** @typedef {{ block: Block, path: string, edges: Edge[] }} Element */
/** @typedef {{ kind: 'rename', field: string, to: string }
 *   | { kind: 'type-change', field: string, type: Field['type'] }
 *   | { kind: 'delete', field: string }
 *   | { kind: 'promote', field: Field, surface: Surface, id: string }
 * } Change */
/** @typedef {'retarget' | 'retain' | 'refresh' | 'detach' | 'remove-reference' | 'bind' | 'needs-decision'} Action */
/** @typedef {Location & { action: Action }} Impact */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const issue = (code, path, message) => ({ code, path, message });
export { buildFieldGraph };
const apply = Reflect.apply, hasOwn = Object.hasOwn, startsWith = String.prototype.startsWith, clone = structuredClone;
/** A copy's own value; nullish throws as a property read did. @param {unknown} value @param {string} key */
function own(value, key) {
  const record = /** @type {Record<string, unknown>} */ (value);
  if (value === null || value === undefined) return record[key];
  return typeof value === 'object' && apply(hasOwn, undefined, [value, key]) ? record[key] : undefined;
}
/** @typedef {import('./field-graph-read.js').Reads} Reads */

/** @typedef {ReturnType<typeof buildFieldGraph>} Graph */
/** @param {Graph} graph @param {string} field */
export function fieldBlastRadius(graph, field) {
  return radiusOf(field, (graph.byField.get(field) ?? []).map((edge) => ({ ...edge })));
}

/** @param {string} field @param {Edge[]} edges */
function radiusOf(field, edges) {
  const ids = idsOf(edges);
  const surfaces = [...new Set(edges.map(({ surface }) => surface))];
  return { field, edges, ids, surfaces, conflicts: fanOut(field, ids) };
}

/** @param {Reads} reads @param {Graph} graph @param {Extract<Change, { kind: 'promote' }>} change
 * @param {unknown} doc */
function promote(reads, graph, { id, surface, field }, doc) {
  const findings = [];
  const origin = graph.byElement[surface]?.get(id);
  if (!origin) throw new OpRefused('block-id', 'unknown block');
  let schema;
  try {
    const { blocks, ...block } = origin.block;
    schema = createFieldFromBlock(graph.schema, [block], id, field).after;
  } catch (error) {
    if (typeof error.code !== 'string') throw error;
    findings.push(issue(error.code, origin.path, error.message));
  }
  const name = /** @type {string} */ (own(field, 'name'));
  const { edges } = fieldBlastRadius(graph, name);
  /** @type {Impact[]} */ const impacts = [];
  for (const peer of SURFACES) {
    const entry = graph.byElement[peer].get(id);
    if (!entry) continue;
    const { block, path } = entry;
    const invalid = block.binding !== undefined
      ? issue('create-field', path, 'block already bound')
      : schema && bindingFinding({ ...block, binding: { field: name } }, schema, `${path}.binding`);
    if (invalid && peer !== surface) findings.push(invalid);
    const at = { surface: peer, id, path };
    const direct = Boolean(schema && !invalid);
    impacts.push({ ...at, action: direct ? 'bind' : 'needs-decision' });
    if (!edges.some((edge) => edge.path === path)) edges.push({ ...at, field: name, token: `doc.${name}`, direct });
  }
  checkDestination(reads, graph, name, doc, findings);
  const radius = radiusOf(name, edges);
  return { kind: 'promote', from: null, to: name, schema: schema ?? null, radius, impacts, findings };
}

/** @param {Graph} graph @param {Edge[]} edges @param {Field} from @param {Field} to */
function typeDecisions(graph, edges, from, to) {
  const invalid = new Set();
  const blocks = edges.flatMap(({ direct, surface, id, path }) => {
    if (!direct) return [];
    const { blocks, ...block } = graph.byElement[surface].get(id).block;
    if (!bindingFinding(block, graph.schema, path)) return [{ ...block, id: path }];
    invalid.add(path);
    return [];
  });
  const schema = (/** @type {Field} */ { name, title, type, constraints }) => ({
    type: graph.schema.type, fields: [{ name, title, type, ...(constraints && { constraints }) }],
  });
  const { impacts } = diffFieldSchemas(schema(from), schema(to), blocks);
  for (const { blockId, status } of impacts)
    if (status === 'needs-decision') invalid.add(blockId);
  return invalid;
}

/** A slot answer with no prototype, so an inherited `entry` or `blocked` never answers.
 * @param {boolean} blocked @param {{ value: unknown }} [entry] */
const answer = (blocked, entry) => ({ __proto__: null, blocked, entry });

/** The doc's own slot at the field path, each object read once through the call's reader; an accessor never runs.
 * @param {Reads} reads @param {unknown} doc @param {string} name */
function storedSlot(reads, doc, name) {
  const parts = fieldPath(name), last = parts.length - 1;
  for (let i = 0; i < last; i += 1) {
    const slot = slotOf(reads, doc, parts[i], 'doc', i);
    if (slot.found && !slot.data) return answer(true);
    if (!slot.found || slot.value == null) return answer(false);
    const value = slot.value;
    if (value === null || typeof value !== 'object' || listed(reads, value, 'doc')) return answer(true);
    doc = value;
  }
  const slot = slotOf(reads, doc, parts[last], 'doc', last);
  return answer(false, slot.found ? slot : undefined);
}

/** @param {Graph} graph */
function checkDestination(reads, graph, name, doc, findings, moving = '') {
  if (!fieldPath(name)) return;
  if (graph.danglingFields.includes(name)) findings.push(issue('field-target-in-use', name, 'unresolved references'));
  if (moving && apply(startsWith, name, [`${moving}.`])) return;
  const { entry, blocked } = storedSlot(reads, doc, name);
  if (entry) findings.push(issue('field-value-exists', name, 'destination has data'));
  if (blocked) findings.push(issue('binding-path', name, 'destination must traverse records'));
}

/**
 * Preview an edit. Findings require a decision. Fan-out is advisory.
 * @param {Graph} graph @param {Change} change @param {Record<string, unknown>} [doc]
 */
export function planFieldCascade(graph, change, doc = {}) {
  return readCall((reads) => {
    const copy = copyIn(reads, change, 'change');
    // Only a record's own data names a change: a list or a primitive reads as an empty record, so no prototype
    // supplies `kind` or `field`. Nullish still throws the TypeError main's destructuring threw.
    const record = copy === null || copy === undefined || (typeof copy === 'object' && !listed(reads, copy, 'change'))
      ? copy : { __proto__: null };
    return plan(reads, graph, /** @type {Change} */ (record), doc);
  });
}

/** @param {Reads} reads @param {Graph} graph @param {Change} change @param {unknown} doc */
function plan(reads, graph, change, doc) {
  const { kind } = change;
  if (kind === 'promote') return promote(reads, graph, change, doc);
  const findings = [];
  const from = graph.schema.fields.find(({ name }) => name === change.field);
  if (!from) throw new OpRefused('binding-field', 'unknown field');
  let to;
  switch (kind) {
    case 'rename':
      if (!fieldPath(change.to)) throw new OpRefused('field-name', 'unsafe destination path');
      to = { ...from, name: change.to };
      if (from.name !== to.name) checkDestination(reads, graph, to.name, doc, findings, from.name);
      break;
    case 'type-change':
      if (!isFieldType(change.type)) throw new OpRefused('field-type', 'unsupported destination type');
      to = { ...from, type: change.type };
      break;
    case 'delete': to = null; break;
    default: throw new OpRefused('op', 'unknown change');
  }
  const next = { ...graph.schema, fields: graph.schema.fields.flatMap((field) => field === from ? to ?? [] : field) };
  const errors = validateFieldSchema(next);
  findings.push(...errors);
  const plan = { kind, from: from.name, to: to?.name ?? null,
    schema: errors.length ? null : clone(next), radius: fieldBlastRadius(graph, from.name), findings };
  if (to?.name === from.name && to.type === from.type) return { ...plan, impacts: [] };
  let incompatible;
  if (kind === 'type-change') {
    const invalidBounds = errors.some(({ code }) => code === 'field-constraints');
    const target = invalidBounds ? { ...to, constraints: undefined } : to;
    incompatible = typeDecisions(graph, plan.radius.edges, from, target);
    const { entry } = storedSlot(reads, doc, from.name);
    if (entry?.value != null && !acceptsFieldValue(to.type, entry.value))
      findings.push(issue('binding-value', from.name, 'value needs migration'));
  }
  const impacts = plan.radius.edges.map(({ surface, id, path, direct }) => {
    /** @type {Action} */ let action;
    if (kind === 'rename') action = 'retarget';
    else if (kind === 'delete') {
      action = direct ? 'detach' : 'remove-reference';
      findings.push(issue('orphan-binding', path, 'resolve before deletion'));
    } else if (incompatible?.has(path)) {
      action = 'needs-decision';
      findings.push(issue('binding-type', path, 'binding needs migration'));
    } else action = direct ? 'retain' : 'refresh';
    return { surface, id, path, action };
  });
  return { ...plan, impacts };
}
