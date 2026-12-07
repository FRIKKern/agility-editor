import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType, isRecord } from '../model/binding.js';
import { copyData } from '../model/intent.js';
import { createFieldFromBlock, diffFieldSchemas, validateFieldSchema } from './field-schema.js';
import { OpRefused } from './place.js';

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

function snapshot(value, path) {
  return copyData(value, path, (at, message) => { throw new OpRefused('graph-data', `${at}: ${message}`); });
}

/** @param {unknown} input */
function roots(input, surface) {
  const data = isRecord(input) ? input : null;
  if (Array.isArray(data?.blocks)) {
    const path = `${surface}.blocks`;
    return snapshot(data.blocks, path).map((block, i) => ({ block, path: `${path}[${i}]` }));
  }
  if (surface === 'email' && Array.isArray(data?.chunks)) {
    return data.chunks.flatMap(({ nodes }, chunk) => nodes.map((node, index) => {
      const path = `email.chunks[${chunk}].nodes[${index}]`;
      const { id, sourceType: type, intent, content, boundFields } = node;
      const block = { ...snapshot(content, path), id, type, intent: snapshot(intent ?? {}, path) };
      return { block, path, refs: boundFields.map(({ field }) => field.name) };
    }));
  }
  if (surface === 'tui' && Array.isArray(data?.nodes)) {
    return data.nodes.map(({ block }, index) => {
      const path = `tui.nodes[${index}].block`;
      return { block: snapshot(block, path), path };
    });
  }
  throw new OpRefused('surface', `invalid ${surface} input`);
}

/** @param {Schema} schema @param {Surfaces} [surfaces] */
export function buildFieldGraph(schema, surfaces = {}) {
  const errors = validateFieldSchema(schema);
  if (errors.length) throw new OpRefused(errors[0].code, errors[0].message, errors);
  /** @type {Map<string, Edge[]>} */
  const byField = new Map(schema.fields.map(({ name }) => [name, []]));
  const declared = new Set(byField.keys());
  /** @type {Record<Surface, Map<string, Element>>} */
  const byElement = { web: new Map(), email: new Map(), tui: new Map() };
  /** @type {Finding[]} */ const findings = [];
  for (const surface of SURFACES) {
    const input = surfaces[surface];
    if (input === undefined) continue;
    const elements = byElement[surface];

    /** @param {Block} block @param {string} path @param {string[]} [refs] */
    function visit(block, path, refs = []) {
      const id = block?.id;
      if (typeof id !== 'string' || !id.trim() || typeof block.type !== 'string' || elements.has(id))
        throw new OpRefused('block-id', `invalid or duplicate block at ${path}`);
      /** @type {Edge[]} */ const edges = [];
      elements.set(id, { block, path, edges });
      const problem = bindingFinding(block, schema, `${path}.binding`);
      if (problem) findings.push(problem);
      const declared = isRecord(block.intent) ? block.intent.boundFieldRefs : undefined;
      if (declared !== undefined && !Array.isArray(declared))
        findings.push(issue('intent-refs', path, 'boundFieldRefs must be a list'));
      const names = new Set([...refs, ...(Array.isArray(declared) ? declared : [])]);
      const direct = block.binding?.field;
      if (fieldPath(direct)) names.add(direct);
      for (const field of names) {
        if (!fieldPath(field)) {
          findings.push(issue('binding-path', path, 'unsafe reference'));
          continue;
        }
        const list = byField.get(field) ?? [];
        const edge = { surface, id, path, field, token: `doc.${field}`, direct: field === direct };
        edges.push(edge);
        list.push(edge);
        byField.set(field, list);
      }
      if (Array.isArray(block.blocks)) block.blocks.forEach((child, i) => visit(child, `${path}.blocks[${i}]`));
    }

    for (const { block, path, refs } of roots(input, surface)) visit(block, path, refs);
  }
  const orphanFields = [...declared].filter((name) => !byField.get(name).length);
  const danglingFields = [...byField.keys()].filter((name) => !declared.has(name));
  const conflicts = [...byField].flatMap(([field, edges]) => fanOut(field, idsOf(edges)));
  return { schema: structuredClone(schema), byField, byElement, orphanFields, danglingFields, conflicts, findings };
}

const idsOf = (/** @type {Edge[]} */ edges) => [...new Set(edges.map(({ id }) => id))];
const fanOut = (field, ids) => ids.length < 2 ? [] : [{ code: 'fan-out', field, ids }];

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

/** @param {Graph} graph @param {Extract<Change, { kind: 'promote' }>} change */
function promote(graph, { id, surface, field }, doc) {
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
  const name = field.name;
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
  checkDestination(graph, name, doc, findings);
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

function storedSlot(doc, name) {
  const parts = fieldPath(name);
  const leaf = parts.pop();
  for (const part of parts) {
    const entry = Object.getOwnPropertyDescriptor(doc, part);
    if (entry && !Object.hasOwn(entry, 'value')) return { blocked: true };
    if (entry?.value == null) return {};
    if (!isRecord(entry.value)) return { blocked: true };
    doc = entry.value;
  }
  return { entry: Object.getOwnPropertyDescriptor(doc, leaf) };
}

/** @param {Graph} graph */
function checkDestination(graph, name, doc, findings, moving = '') {
  if (!fieldPath(name)) return;
  if (graph.danglingFields.includes(name)) findings.push(issue('field-target-in-use', name, 'unresolved references'));
  if (moving && name.startsWith(`${moving}.`)) return;
  const { entry, blocked } = storedSlot(doc, name);
  if (entry) findings.push(issue('field-value-exists', name, 'destination has data'));
  if (blocked) findings.push(issue('binding-path', name, 'destination must traverse records'));
}

/**
 * Preview an edit. Findings require a decision. Fan-out is advisory.
 * @param {Graph} graph @param {Change} change @param {Record<string, unknown>} [doc]
 */
export function planFieldCascade(graph, change, doc = {}) {
  const { kind } = change;
  if (kind === 'promote') return promote(graph, change, doc);
  const findings = [];
  const from = graph.schema.fields.find(({ name }) => name === change.field);
  if (!from) throw new OpRefused('binding-field', 'unknown field');
  let to;
  switch (kind) {
    case 'rename':
      if (!fieldPath(change.to)) throw new OpRefused('field-name', 'unsafe destination path');
      to = { ...from, name: change.to };
      if (from.name !== to.name) checkDestination(graph, to.name, doc, findings, from.name);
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
    schema: errors.length ? null : structuredClone(next), radius: fieldBlastRadius(graph, from.name), findings };
  if (to?.name === from.name && to.type === from.type) return { ...plan, impacts: [] };
  let incompatible;
  if (kind === 'type-change') {
    const invalidBounds = errors.some(({ code }) => code === 'field-constraints');
    const target = invalidBounds ? { ...to, constraints: undefined } : to;
    incompatible = typeDecisions(graph, plan.radius.edges, from, target);
    const { entry } = storedSlot(doc, from.name);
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
