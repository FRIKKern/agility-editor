import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {Record<string, unknown>} Data */
/** @typedef {null | string | boolean | number | readonly unknown[] | Data} Json */
/** @typedef {{ op: 'add' | 'replace', path: string, value: Json } | { op: 'remove', path: string }} Step */
/** @typedef {{ doc: Data, schema: Data, values: Data, surfaces: Data, docId?: string }} State */
/** @typedef {{ parent: string | null, data: Data, areas: Data }} Block */

/** @param {string} path @param {string} expected @returns {never} */
function invalid(path, expected) {
  throw new TypeError(`${path}: expected ${expected}`);
}

/** @param {unknown} value @param {string} key */
function own(value, key) {
  if (value === null || typeof value !== 'object') return;
  const slot = Object.getOwnPropertyDescriptor(value, key);
  return slot && Object.hasOwn(slot, 'value') ? slot.value : undefined;
}

/** @param {string} key */
const escapeToken = (key) => key.replaceAll('~', '~0').replaceAll('/', '~1');

/** @param {unknown} value @param {string} path @param {Set<unknown>} [ancestors] @returns {Json} */
function copy(value, path, ancestors = new Set()) {
  if (value === null) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value)) || ancestors.has(value))
    invalid(path, 'acyclic plain JSON data');
  const keys = Object.getOwnPropertyNames(value);
  if (Object.getOwnPropertySymbols(value).length) invalid(path, 'string keys');
  const size = list ? own(value, 'length') : 0;
  if (list && keys.length !== size + 1) invalid(path, 'a dense array');
  const names = list ? Array.from({ length: size }, (_, i) => String(i)) : keys.sort();
  ancestors.add(value);
  const entries = names.map((key) => {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    const at = `${path}/${escapeToken(key)}`;
    if (!slot?.enumerable || !Object.hasOwn(slot, 'value')) invalid(at, 'an own enumerable data property');
    return /** @type {const} */ ([key, copy(slot.value, at, ancestors)]);
  });
  ancestors.delete(value);
  return Object.freeze(list ? entries.map(([, item]) => item) : Object.fromEntries(entries));
}

/** @param {unknown} value @param {string} path @returns {Data} */
function record(value, path) {
  if (!isDataRecord(value)) invalid(path, 'a plain record');
  return /** @type {Data} */ (value);
}

/** @param {unknown} value @param {string} path @returns {string} */
function name(value, path) {
  if (typeof value !== 'string' || !value.trim()) invalid(path, 'a nonempty ID');
  return value;
}

/** @param {unknown} source @param {boolean} overlay */
function projections(source, overlay) {
  /** @type {Data} */ const surfaces = Object.fromEntries(TIER1_SURFACE_IDS.map((id) => [id, null]));
  const seen = new Set();
  for (const key of Object.keys(record(source, 'surfaces'))) {
    const id = normalizeSurfaceId(key);
    if (seen.has(id)) invalid('surfaces', 'one projection per Tier-1 surface');
    seen.add(id);
    const entry = own(source, key);
    const candidate = overlay ? own(record(entry, `surfaces/${key}`), 'candidate') : entry;
    surfaces[id] = candidate === null && !overlay ? null : record(candidate, `surfaces/${key}`);
  }
  return Object.freeze(surfaces);
}

/** Resolve an entry, snapshot, or replay point to a frozen patch target. Stage 2 needs its base store.
 * @param {unknown} input @param {unknown} [store] @returns {{ rev: string | null, state: Readonly<State> }}
 */
export function readRevisionCheckpoint(input, store) {
  const point = record(copy(input, 'checkpoint'), 'checkpoint');
  const canonical = own(point, 'canonical');
  if (canonical !== undefined) {
    const sections = own(record(canonical, 'canonical'), 'sections');
    if (!Array.isArray(sections)) invalid('canonical/sections', 'a list');
    const state = Object.freeze({
      doc: Object.freeze({ sections }),
      schema: record(own(canonical, 'schema'), 'schema'), values: record(own(canonical, 'doc'), 'values'),
      surfaces: projections(own(point, 'taste'), false),
    });
    return Object.freeze({ rev: name(own(point, 'rev'), 'rev'), state });
  }
  const entry = own(point, 'snapshot');
  const snapshot = entry === undefined ? point : record(entry, 'snapshot');
  const rev = entry === undefined ? null : name(own(point, 'id'), 'id');
  const overlay = own(snapshot, 'stage') === 2;
  let base = snapshot;
  if (overlay) {
    const entries = own(copy(store, 'store'), 'entries');
    if (!Array.isArray(entries)) invalid('store/entries', 'a checkpoint list');
    const id = name(own(snapshot, 'base'), 'base');
    const key = Object.keys(entries).find((key) => own(own(entries, key), 'id') === id);
    base = record(own(own(entries, key), 'snapshot'), 'base checkpoint');
  }
  const surfaces = projections(overlay ? own(snapshot, 'overlays') : {}, overlay);
  if (own(base, 'stage') !== 1) invalid('checkpoint', 'a Stage 1 snapshot');
  const state = Object.freeze({ docId: name(own(base, 'docId'), 'docId'), surfaces,
    doc: record(own(base, 'doc'), 'doc'), schema: record(own(base, 'schema'), 'schema'),
    values: record(own(base, 'values'), 'values') });
  return Object.freeze({ rev, state });
}

const keysOf = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();

/** @param {unknown} a @param {unknown} b @returns {boolean} */
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) ? !Array.isArray(b) : !isDataRecord(a) || !isDataRecord(b)) return false;
  return keysOf(a, b).every((key) => same(own(a, key), own(b, key)));
}

/** @returns {Step} */
function step(before, after, path) {
  if (after === undefined) return Object.freeze({ op: 'remove', path });
  return Object.freeze({ op: before === undefined ? 'add' : 'replace', path, value: after });
}

/** @param {Json} before @param {Json} after @param {string} path
 * @param {Step[]} redo @param {Step[]} undo
 */
function patch(before, after, path, redo, undo) {
  if (isDataRecord(before) && isDataRecord(after)) {
    for (const key of keysOf(before, after)) patch(own(before, key), own(after, key),
      `${path}/${escapeToken(key)}`, redo, undo);
  } else if (!same(before, after)) {
    redo.push(step(before, after, path));
    undo.push(step(after, before, path));
  }
}

/** @param {Readonly<State>} state */
function index(state) {
  /** @type {Map<string, Block>} */ const blocks = new Map();
  /** @type {Map<string, Data>} */ const bindings = new Map();
  const fields = new Map();
  /** @param {unknown} field @param {string} path @param {Json} value */
  function bind(field, path, value) {
    if (typeof field !== 'string' || !fieldPath(field)) return;
    if (!bindings.has(field)) bindings.set(field, Object.create(null));
    bindings.get(field)[path] = value;
  }
  /** @param {Json} value @param {string} path */
  function attachments(value, path) {
    if (value === null || typeof value !== 'object') return;
    const binding = own(value, 'binding');
    bind(own(binding, 'field'), `${path}/binding`, [own(value, 'type') ?? null, binding]);
    const refs = own(value, 'boundFieldRefs');
    if (Array.isArray(refs)) {
      for (const key of Object.keys(refs)) bind(own(refs, key), `${path}/boundFieldRefs`, true);
    }
    for (const key of Object.keys(value)) attachments(own(value, key), `${path}/${escapeToken(key)}`);
  }
  /** @param {string | null} parent */
  function visit(value, parent, frames) {
    const block = record(value, 'block');
    const id = name(own(block, 'id'), 'block/id');
    if (blocks.has(id)) invalid('block/id', 'unique block IDs');
    const data = Object.fromEntries(Object.keys(block).filter((key) => key !== 'blocks')
      .map((key) => [key, own(block, key)]));
    const areas = Object.fromEntries(Object.keys(frames ?? {}).flatMap((frame) => {
      const area = own(own(own(own(frames, frame), 'places'), id), 'area');
      return area === undefined ? [] : [[frame, area]];
    }));
    blocks.set(id, { parent, data, areas });
    attachments(data, `/${escapeToken(id)}`);
    const children = own(block, 'blocks');
    if (children !== undefined) visitList(children, id, own(own(block, 'layout'), 'frames'));
  }
  /** @param {string | null} parent */
  function visitList(list, parent, frames) {
    if (!Array.isArray(list)) invalid('blocks', 'a list');
    for (const key of Object.keys(list)) visit(own(list, key), parent, frames);
  }
  if (own(state.doc, 'type') === 'section') visit(state.doc, null, null);
  else visitList(own(state.doc, 'sections') ?? own(state.doc, 'blocks'), null);
  const schema = own(state.schema, 'fields');
  if (!Array.isArray(schema)) invalid('schema/fields', 'a list');
  for (const key of Object.keys(schema)) {
    const field = own(schema, key);
    const id = own(field, 'name');
    if (!fieldPath(id) || fields.has(id)) invalid('schema/fields', 'unique Document Field paths');
    fields.set(id, field);
  }
  return { blocks, bindings, fields };
}

/** @param {Map<string, Block>} blocks @param {Map<string, Block>} other */
function ranks(blocks, other) {
  const counts = new Map(), order = new Map();
  for (const [id, { parent }] of blocks) {
    if (other.get(id)?.parent !== parent) continue;
    const rank = counts.get(parent) ?? 0;
    counts.set(parent, rank + 1);
    order.set(id, rank);
  }
  return order;
}

/** Compare checkpoints by content. Arrays patch as units, including block lists.
 * Moves include reparenting, changes in retained sibling rank and pinned area changes.
 * @param {unknown} before @param {unknown} after @param {unknown} [store]
 */
export function diffRevisions(before, after, store) {
  const a = readRevisionCheckpoint(before, store), b = readRevisionCheckpoint(after, store);
  const left = index(a.state), right = index(b.state);
  const added = [], removed = [], moved = [], updated = [];
  const priorRank = ranks(left.blocks, right.blocks), nextRank = ranks(right.blocks, left.blocks);
  for (const id of [...new Set([...left.blocks.keys(), ...right.blocks.keys()])].sort()) {
    const old = left.blocks.get(id), next = right.blocks.get(id);
    if (!old) added.push(id);
    else if (!next) removed.push(id);
    else {
      if (old.parent !== next.parent || priorRank.get(id) !== nextRank.get(id) || !same(old.areas, next.areas))
        moved.push(id);
      if (!same(old.data, next.data)) updated.push(id);
    }
  }
  const fields = [...new Set([...left.fields.keys(), ...right.fields.keys(),
    ...left.bindings.keys(), ...right.bindings.keys()])].sort();
  const fieldSlots = fields.filter((id) => {
    const parts = fieldPath(id);
    return !same(left.fields.get(id), right.fields.get(id)) || !same(left.bindings.get(id), right.bindings.get(id))
      || !same(parts.reduce(own, a.state.values), parts.reduce(own, b.state.values));
  }).map((id) => `doc.${id}`);
  /** @type {Step[]} */ const redo = [], undo = [];
  patch(a.state, b.state, '', redo, undo);
  const shared = redo.some(({ path }) => !path.startsWith('/surfaces/'));
  const impacted = TIER1_SURFACE_IDS.filter((id) =>
    shared || !same(own(a.state.surfaces, id), own(b.state.surfaces, id)));
  const blocks = Object.freeze({ added: Object.freeze(added), removed: Object.freeze(removed),
    moved: Object.freeze(moved), updated: Object.freeze(updated) });
  return Object.freeze({ beforeRev: a.rev, afterRev: b.rev, fieldSlots: Object.freeze(fieldSlots),
    blocks, impactedSurfaces: Object.freeze(impacted),
    redo: Object.freeze(redo), undo: Object.freeze(undo.reverse()),
  });
}
