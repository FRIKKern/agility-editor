// buildFieldGraph's reads, on one reader per call (field-graph-read.js): the schema is copied once, each surface's
// own `blocks`, `chunks` or `nodes` is copied once, and the graph is built from those copies with built-ins taken at
// load. Indexed loops only: no spread of a list, no iterator, no live Array, Set or Map method.
import { bindingFinding, fieldPath } from '../model/binding.js';
import { validateFieldSchema } from './field-schema.js';
import { OpRefused } from './place.js';
import { charge, copyIn, listed, put, readCall, slotOf } from './field-graph-read.js';
import { jsonOf } from './field-graph-json.js';

const apply = Reflect.apply, construct = Reflect.construct, hasOwn = Object.hasOwn, isArray = Array.isArray;
const describe = Reflect.getOwnPropertyDescriptor;
const clone = structuredClone, SavedMap = Map, SavedSet = Set, SavedTypeError = TypeError;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const setHas = Set.prototype.has, setAdd = Set.prototype.add;
const strTrim = String.prototype.trim;

/** @typedef {import('./field-graph.js').Edge} Edge */
/** @typedef {import('./field-graph.js').Element} Element */
/** @typedef {import('./field-graph-read.js').Reads} Reads */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const issue = (code, path, message) => ({ code, path, message });

/** An own value of a copy; an inherited member never answers. @param {unknown} value @param {string} key */
function own(value, key) {
  return value !== null && typeof value === 'object' && apply(hasOwn, undefined, [value, key]) ? value[key] : undefined;
}

/** @param {unknown} value */
function list(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** @param {unknown} value */
const isRecord = (value) => value !== null && typeof value === 'object' && !list(value);

/** A root entry with no prototype, so an inherited `refs` never answers. */
const entry = (block, path, refs) => ({ __proto__: null, block, path, refs });

/** Destructuring as main did it: nullish throws the same TypeError, anything else gives its own value only.
 * @param {unknown} value @param {string} key */
function part(value, key) {
  if (value === null || value === undefined) throw new SavedTypeError(`Cannot destructure '${key}' of ${value}`);
  return own(value, key);
}

/** @param {unknown[]} items @param {string} name */
function needList(items, name) {
  if (!list(items)) throw new SavedTypeError(`${name}.map is not a function`);
}

/** The surface's own list at `key`, copied once, or undefined. @param {Reads} reads @param {object} data
 * @param {string} key @param {string} path @returns {unknown[] | undefined} */
function ownList(reads, data, key, path) {
  const slot = slotOf(reads, data, key, path);
  if (slot.found && !slot.data) throw new OpRefused('graph-data', `${path}: expected data properties`);
  return listed(reads, slot.value, path) ? /** @type {unknown[]} */ (copyIn(reads, slot.value, path)) : undefined;
}

/** @param {Reads} reads @param {unknown} input @param {'web' | 'email' | 'tui'} surface */
function roots(reads, input, surface) {
  if (input === null || typeof input !== 'object' || listed(reads, input, surface))
    throw new OpRefused('surface', `invalid ${surface} input`);
  const snapshot = (value, path) => jsonOf(reads, value, path);
  const data = /** @type {object} */ (input), out = [];
  const blocks = ownList(reads, data, 'blocks', `${surface}.blocks`);
  if (blocks) {
    const path = `${surface}.blocks`, copy = /** @type {unknown[]} */ (snapshot(blocks, path));
    for (let i = 0; i < copy.length; i += 1) put(out, i, entry(copy[i], `${path}[${i}]`, []));
    return out;
  }
  const chunks = surface === 'email' ? ownList(reads, data, 'chunks', 'email.chunks') : undefined;
  if (chunks) {
    for (let chunk = 0; chunk < chunks.length; chunk += 1) {
      const nodes = /** @type {unknown[]} */ (part(chunks[chunk], 'nodes'));
      needList(nodes, 'nodes');
      for (let index = 0; index < nodes.length; index += 1) {
        const path = `email.chunks[${chunk}].nodes[${index}]`;
        const node = nodes[index], id = part(node, 'id'), type = own(node, 'sourceType'), intent = own(node, 'intent');
        const content = own(node, 'content'), boundFields = /** @type {unknown[]} */ (own(node, 'boundFields'));
        const copied = /** @type {object} */ (snapshot(content, path));
        const block = { ...copied, id, type, intent: snapshot(intent ?? {}, path) };
        needList(boundFields, 'boundFields');
        const refs = [];
        for (let i = 0; i < boundFields.length; i += 1) {
          const field = part(boundFields[i], 'field');
          if (field === null || field === undefined) throw new SavedTypeError(`Cannot read 'name' of ${field}`);
          put(refs, i, own(field, 'name'));
        }
        put(out, out.length, entry(block, path, refs));
      }
    }
    return out;
  }
  const nodes = surface === 'tui' ? ownList(reads, data, 'nodes', 'tui.nodes') : undefined;
  if (nodes) {
    for (let index = 0; index < nodes.length; index += 1) {
      const path = `tui.nodes[${index}].block`;
      put(out, index, entry(snapshot(part(nodes[index], 'block'), path), path, []));
    }
    return out;
  }
  throw new OpRefused('surface', `invalid ${surface} input`);
}

/** The schema as bindingFinding reads it: each listed, enumerable field's own enumerable `name` and `type`, in
 * records with no prototype, so a wide field record is never re-read per block. @param {object} schema */
function slimOf(schema) {
  const fields = [], all = /** @type {unknown[]} */ (own(schema, 'fields'));
  for (let i = 0; list(all) && i < all.length; i += 1) {
    if (apply(describe, undefined, [all, i]).enumerable !== true) continue;
    const item = all[i], slim = { __proto__: null };
    for (let k = 0; k < 2; k += 1) {
      const key = k === 0 ? 'name' : 'type';
      const at = item !== null && typeof item === 'object' ? apply(describe, undefined, [item, key]) : undefined;
      if (at !== undefined && at.enumerable === true && apply(hasOwn, undefined, [at, 'value']))
        put(slim, key, at.value);
    }
    put(fields, fields.length, slim);
  }
  return { __proto__: null, fields };
}

/** Unique ids in edge order. @param {Edge[]} edges */
export function idsOf(edges) {
  const seen = construct(SavedSet, []), ids = [];
  for (let i = 0; i < edges.length; i += 1) {
    const id = edges[i].id;
    if (apply(setHas, seen, [id])) continue;
    apply(setAdd, seen, [id]);
    put(ids, ids.length, id);
  }
  return ids;
}

export const fanOut = (field, ids) => ids.length < 2 ? [] : [{ code: 'fan-out', field, ids }];

/** @param {import('./field-graph.js').Schema} schema @param {import('./field-graph.js').Surfaces} [surfaces] */
export function buildFieldGraph(schema, surfaces = {}) {
  return readCall((reads) => {
    const fields = /** @type {import('./field-graph.js').Schema} */ (copyIn(reads, schema, 'schema'));
    const errors = validateFieldSchema(fields);
    if (errors.length) throw new OpRefused(errors[0].code, errors[0].message, errors);
    return build(reads, fields, surfaces);
  });
}

/** @param {Reads} reads @param {import('./field-graph.js').Schema} schema @param {unknown} surfaces */
function build(reads, schema, surfaces) {
  const byField = /** @type {Map<string, Edge[]>} */ (construct(SavedMap, []));
  const declared = construct(SavedSet, []), order = [];
  for (let i = 0; i < schema.fields.length; i += 1) {
    const name = own(schema.fields[i], 'name');
    if (!apply(mapHas, byField, [name])) put(order, order.length, name);
    apply(mapSet, byField, [name, []]);
    apply(setAdd, declared, [name]);
  }
  const slim = /** @type {import('./field-graph.js').Schema} */ (/** @type {unknown} */ (slimOf(schema)));
  const map = () => /** @type {Map<string, Element>} */ (construct(SavedMap, []));
  const byElement = { web: map(), email: map(), tui: map() };
  const findings = [];
  for (let s = 0; s < SURFACES.length; s += 1) {
    const surface = SURFACES[s], slot = slotOf(reads, surfaces, surface, surface);
    if (slot.found && !slot.data) throw new OpRefused('graph-data', `${surface}: expected data properties`);
    if (slot.value === undefined) continue;
    /** @type {Map<string, Element>} */ const elements = byElement[surface];

    /** @param {unknown} block @param {string} path @param {unknown[]} refs */
    function visit(block, path, refs) {
      const id = own(block, 'id'), type = own(block, 'type');
      if (typeof id !== 'string' || !apply(strTrim, id, []) || typeof type !== 'string'
        || apply(mapHas, elements, [id]))
        throw new OpRefused('block-id', `invalid or duplicate block at ${path}`);
      /** @type {Edge[]} */ const edges = [];
      apply(mapSet, elements, [id, { block, path, edges }]);
      const bindable = /** @type {import('../model/binding.js').BindingBlock} */ (block);
      for (let i = 0; i <= slim.fields.length; i += 1) charge(reads, path);
      const problem = bindingFinding(bindable, slim, `${path}.binding`);
      if (problem) put(findings, findings.length, problem);
      const intent = own(block, 'intent'), named = isRecord(intent) ? own(intent, 'boundFieldRefs') : undefined;
      if (named !== undefined && !list(named))
        put(findings, findings.length, issue('intent-refs', path, 'boundFieldRefs must be a list'));
      const seen = construct(SavedSet, []), names = [];
      const add = (name) => {
        if (apply(setHas, seen, [name])) return;
        apply(setAdd, seen, [name]);
        put(names, names.length, name);
      };
      for (let i = 0; i < refs.length; i += 1) add(refs[i]);
      for (let i = 0; list(named) && i < /** @type {unknown[]} */ (named).length; i += 1) add(named[i]);
      const direct = own(own(block, 'binding'), 'field');
      if (fieldPath(direct)) add(direct);
      for (let i = 0; i < names.length; i += 1) {
        const field = names[i];
        if (!fieldPath(field)) {
          put(findings, findings.length, issue('binding-path', path, 'unsafe reference'));
          continue;
        }
        const known = apply(mapHas, byField, [field]), edgeList = known ? apply(mapGet, byField, [field]) : [];
        const edge = { surface, id, path, field, token: `doc.${field}`, direct: field === direct };
        put(edges, edges.length, edge);
        put(edgeList, edgeList.length, edge);
        if (!known) put(order, order.length, field);
        apply(mapSet, byField, [field, edgeList]);
      }
      const children = own(block, 'blocks');
      for (let i = 0; list(children) && i < children.length; i += 1) visit(children[i], `${path}.blocks[${i}]`, []);
    }

    const list_ = roots(reads, slot.value, surface);
    for (let i = 0; i < list_.length; i += 1) {
      visit(list_[i].block, list_[i].path, list_[i].refs);
    }
  }
  const orphanFields = [], danglingFields = [], conflicts = [];
  for (let i = 0; i < order.length; i += 1) {
    const name = order[i], edges = apply(mapGet, byField, [name]);
    if (apply(setHas, declared, [name]) && !edges.length) put(orphanFields, orphanFields.length, name);
    if (!apply(setHas, declared, [name])) put(danglingFields, danglingFields.length, name);
    const fan = fanOut(name, idsOf(edges));
    if (fan.length) put(conflicts, conflicts.length, fan[0]);
  }
  return { schema: clone(schema), byField, byElement, orphanFields, danglingFields, conflicts, findings };
}
