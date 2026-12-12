import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @import {SurfaceIdInput, Tier1SurfaceId as Surface} from '../model/surface-id.js' */
/** @import {Finding} from '../model/types.js' */
/** @typedef {Readonly<{ surface: Surface, elementId: string, slot: string | null, field: string }>} Edge */
/** @typedef {{ kind?: 'mutation' | 'delete', surfaces?: readonly SurfaceIdInput[] }} QueryOptions */
/** @typedef {{ surface: Surface, id: string, type: unknown, path: string, edges: Map<string, Edge>,
 *   targets: Map<string, Set<string>>, refs: Set<string> }} Target */

const SURFACES = [...TIER1_SURFACE_IDS].sort();
const SLOTS = ['action', 'badge', 'body', 'caption', 'media', 'title', 'items'];
const compare = (a, b) => a < b ? -1 : Number(a > b);
const escape = (key) => key.replaceAll('~', '~0').replaceAll('/', '~1');
const named = (id) => typeof id === 'string' && id.trim().length > 0;

/** @param {string} message @returns {never} */
function invalid(message) {
  throw new TypeError(message);
}

/** @param {unknown} value */
function record(value) {
  if (Array.isArray(value) || !isDataRecord(value)) invalid('Expected a plain record');
  return value;
}

function own(value, key) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (entry && !Object.hasOwn(entry, 'value')) invalid(`Expected a data property for ${key}`);
  return entry?.value;
}

function* list(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    invalid('Expected a standard array');
  const length = own(value, 'length'), dense = 'Expected a dense array';
  if (length && (!Object.hasOwn(value, length - 1) || !Object.hasOwn(value, length >>> 1))) invalid(dense);
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length') invalid(dense);
  for (const [index, key] of keys.entries()) {
    if (key !== String(index)) invalid(dense);
    yield own(value, key);
  }
}

function fieldName(value) {
  if (!fieldPath(value)) invalid('Invalid field path');
  return value;
}

function slotName(value) {
  if (value === undefined || value === null) return null;
  const slot = fieldName(value);
  if (slot.includes('.')) invalid('Invalid slot name');
  return slot;
}

function primarySlot(type, mode) {
  if (['image', 'figure', 'media', 'video', 'audio', 'embed'].includes(type) || mode === 'media') return 'media';
  if (['action', 'link', 'button'].includes(type) || mode === 'link') return 'action';
  if (type === 'heading' || type === 'hero') return 'title';
  return type === 'badge' ? 'badge' : 'body';
}

/** @returns {Edge} */
const edge = ({ surface, id: elementId }, slot, field) => Object.freeze({ surface, elementId, slot, field });

/** @template T @param {[string, T][]} entries @returns {Readonly<Record<string, T>>} */
function lookup(entries) {
  const table = Object.create(null);
  for (const [key, value] of entries.sort(([a], [b]) => compare(a, b))) table[key] = value;
  return Object.freeze(table);
}

const byLocation = (/** @type {Edge} */ a, /** @type {Edge} */ b) => compare(a.surface, b.surface)
  || compare(a.elementId, b.elementId) || compare(a.slot ?? '', b.slot ?? '') || compare(a.field, b.field);

/** @param {unknown} docState */
export function buildFieldBindingIndex(docState) {
  const state = record(docState), schema = own(state, 'schema');
  const fields = own(record(schema === undefined ? own(state, 'doc') : schema), 'fields');
  /** @type {Map<string, Edge[]>} */ const byField = new Map();
  for (const value of list(fields)) {
    const field = fieldName(own(record(value), 'name'));
    if (byField.has(field)) invalid('Duplicate field name');
    byField.set(field, []);
  }
  const declared = new Set(byField.keys()), surfaces = record(own(state, 'surfaces'));
  if (Object.hasOwn(surfaces, 'mail') && Object.hasOwn(surfaces, 'email'))
    invalid('Conflicting email and mail keys');
  /** @type {Map<Surface, Map<string, Target>>} */ const targets = new Map();
  /** @type {Readonly<Finding>[]} */ const findings = [];
  const report = (code, path, message) => findings.push(Object.freeze({ code, path, message }));

  function attach(target, slot, binding, type = target.type) {
    const path = slot === null ? target.path + '/binding' : `${target.path}/slots/${slot}`;
    const field = fieldName(own(binding, 'field'));
    if (!declared.has(field)) report('dangling-field', path, field);
    if (!target.id) report('orphan-element', path, 'Missing element');
    const structural = slot === 'items' || slot === 'blocks';
    if (structural) report('structural-slot', path, 'Structural slot binding');
    if (!target.id || structural) return;
    const logical = slot ?? primarySlot(type, own(binding, 'mode'));
    const at = target.path + '/slots/' + logical;
    const seen = target.targets.get(logical) ?? new Set();
    if (seen.has(field)) report('duplicate-binding', at, field);
    else if (seen.size === 1) report('ambiguous-binding', at, 'Conflicting fields');
    seen.add(field);
    target.targets.set(logical, seen);
    target.edges.set(JSON.stringify([slot, field]), edge(target, slot, field));
  }

  for (const surface of SURFACES) {
    /** @type {Map<string, Target>} */ const elements = new Map();
    const key = surface === 'email' && Object.hasOwn(surfaces, 'mail') ? 'mail' : surface;
    targets.set(surface, elements);
    if (!Object.hasOwn(surfaces, key)) continue;
    const profile = record(own(surfaces, key)), active = new Set(), visited = new WeakSet();

    function visit(value, path, projection = false) {
      const node = record(value), block = projection ? record(own(node, 'content')) : node;
      const id = own(node, 'id'), type = own(node, projection ? 'sourceType' : 'type');
      if ((id !== undefined && !named(id)) || (type !== undefined && !named(type))) invalid('Invalid element');
      if (active.has(block) || active.size >= 128) invalid('Cyclic or deeply nested blocks');
      const at = id ? `/${surface}/${escape(id)}` : path;
      const existing = elements.get(id);
      /** @type {Target} */ const target = existing ?? {
        surface, id, type, path: at, edges: new Map(), targets: new Map(), refs: new Set(),
      };
      if (existing) {
        report('ambiguous-element', at, 'Duplicate ID');
        if (existing.type !== type) existing.type = undefined;
      }
      if (visited.has(node)) return;
      visited.add(node);
      active.add(block);
      if (id) elements.set(id, target);
      const binding = own(block, 'binding'), slots = own(block, 'slots'), intent = own(node, 'intent');
      if (binding !== undefined) attach(target, null, record(binding), type);
      const intentRefs = intent === undefined ? undefined : own(record(intent), 'boundFieldRefs');
      for (const refs of [own(node, 'boundFieldRefs'), intentRefs])
        if (refs !== undefined) for (const ref of list(refs)) target.refs.add(fieldName(ref));
      const projected = projection ? own(node, 'boundFields') : undefined;
      if (projected !== undefined) for (const ref of list(projected))
        target.refs.add(fieldName(own(record(own(record(ref), 'field')), 'name')));
      for (const owner of slots === undefined ? [block] : [block, record(slots)]) {
        const names = owner === block ? SLOTS : Object.getOwnPropertyNames(owner).sort();
        for (const name of names) {
          const source = own(owner, name);
          const binding = source !== null && typeof source === 'object' && !Array.isArray(source)
            ? own(record(source), 'binding') : undefined;
          if (binding !== undefined) attach(target, slotName(name), record(binding));
          else if (name === 'items' && source !== undefined) visitList(source, at + '/items');
        }
      }
      const children = own(block, 'blocks');
      if (children !== undefined) visitList(children, at + '/blocks');
      active.delete(block);
    }
    function visitList(values, path) {
      let index = 0;
      for (const block of list(values)) visit(block, `${path}/${index++}`);
    }

    const blocks = own(profile, 'blocks');
    if (blocks !== undefined) visitList(blocks, `/${surface}/blocks`);
    else if (surface === 'email' && Object.hasOwn(profile, 'chunks'))
      for (const chunk of list(own(profile, 'chunks')))
        for (const node of list(own(record(chunk), 'nodes')))
          visit(node, '/email/nodes', true);
    else if (surface === 'tui' && Object.hasOwn(profile, 'nodes'))
      for (const node of list(own(profile, 'nodes'))) visit(own(record(node), 'block'), 'tui');
  }

  const bindings = own(state, 'bindings');
  for (const row of list(bindings === undefined ? [] : bindings)) {
    const binding = record(row), id = own(binding, 'elementId'), slot = slotName(own(binding, 'slot'));
    if (!named(id)) invalid('Invalid binding element ID');
    const matching = [...targets.values()].map((map) => map.get(id)).filter(Boolean);
    if (!matching.length) attach({ id: undefined, path: '/bindings/' + escape(id) }, slot, binding);
    for (const target of matching) attach(target, slot, binding);
  }

  const byElement = lookup([...targets].map(([surface, elements]) => [surface, lookup([...elements].map(([id, t]) => {
    const attached = new Set([...t.edges.values()].map(({ field }) => field));
    for (const field of t.refs) if (!attached.has(field)) {
      if (!declared.has(field)) report('dangling-field', t.path + '/boundFieldRefs', field);
      t.edges.set(field, edge(t, null, field));
    }
    const edges = [...t.edges.values()].sort(byLocation);
    for (const edge of edges) {
      const dependents = byField.get(edge.field) ?? [];
      dependents.push(edge);
      byField.set(edge.field, dependents);
    }
    return [id, Object.freeze(edges)];
  }))]));
  findings.sort((a, b) => compare(a.path, b.path) || compare(a.code, b.code) || compare(a.message, b.message));
  return Object.freeze({
    byField: lookup([...byField].map(([field, edges]) => [field, Object.freeze(edges.sort(byLocation))])),
    byElement, findings: Object.freeze(findings),
  });
}

/** @param {ReturnType<typeof buildFieldBindingIndex>} index @param {string} fieldId @param {QueryOptions} [options] */
export function queryFieldDependents(index, fieldId, options = {}) {
  const fields = record(own(record(index), 'byField')), opts = record(options);
  const raw = fieldName(fieldId), field = Object.hasOwn(fields, raw) ? raw : raw.replace(/^doc\./, '');
  const operation = own(opts, 'kind'), kind = operation === undefined ? 'mutation' : operation;
  const requested = own(opts, 'surfaces');
  if (kind !== 'mutation' && kind !== 'delete') invalid('Expected mutation or delete');
  const selected = new Set(requested === undefined ? SURFACES : [...list(requested)].map(normalizeSurfaceId));
  /** @type {Edge[]} */ const slots = [];
  const rows = own(fields, field);
  for (const value of list(rows === undefined ? [] : rows)) {
    const row = record(value), surface = normalizeSurfaceId(own(row, 'surface'));
    const id = own(row, 'elementId'), slot = slotName(own(row, 'slot'));
    if (!named(id)) invalid('Invalid element ID');
    if (selected.has(surface)) slots.push(edge({ surface, id }, slot, field));
  }
  slots.sort(byLocation);
  /** @param {Edge[]} rows */
  const summarize = (rows) => Object.freeze({
    elementIds: Object.freeze([...new Set(rows.map((row) => row.elementId))].sort()), slots: Object.freeze(rows),
  });
  const bySurface = lookup(SURFACES.filter((surface) => selected.has(surface))
    .map((surface) => [surface, summarize(slots.filter((row) => row.surface === surface))]));
  return Object.freeze({ field, kind, ...summarize(slots), bySurface });
}

/** @param {unknown} docState */
export const detectOrphanedBindings = (docState) => buildFieldBindingIndex(docState).findings;
