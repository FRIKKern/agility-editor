import { acceptsFieldValue, fieldPath, isFieldType } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {Readonly<Record<string, unknown>>} Data */
/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/binding.js').FieldSchema['type']} FieldType */
/** @typedef {Readonly<{ doc: Data, schema: Data, surfaces: Readonly<Record<Surface, Data>>,
 *   projections: Readonly<Record<Surface, object | null>> }>} Snapshot */
/** @typedef {Readonly<{ id: string, baseRev: string, change: Data }>} Entry */
/** @typedef {Readonly<{ rev: string, cursor: number, snapshot: Snapshot, entry: Entry | null }>} Point */

const modes = new Map([
  ['string', 'text'], ['text', 'text'], ['portableDoc', 'rich'], ['image', 'media'],
  ['url', 'link'], ['boolean', 'value'], ['number', 'value'],
]);
const slots = new Map([
  ['title', ['text']], ['body', ['text', 'rich', 'value']], ['media', ['media']], ['caption', ['text']],
  ['action', ['link']], ['badge', ['text', 'value']],
]);

/** @param {string} message @returns {never} */
function refuse(message) { throw new TypeError(message); }

function own(value, key) {
  const slot = value != null && Object.getOwnPropertyDescriptor(value, key);
  return slot && Object.hasOwn(slot, 'value') ? slot.value : undefined;
}

/** Copy only own JSON data, preserving dense array order and normalizing record key order. */
function snapshot(value, path, active = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (Number.isFinite(value)) return value === 0 ? 0 : value;
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : isDataRecord(value)) || active.has(value))
    refuse(`${path} needs acyclic plain data`);
  const keys = Reflect.ownKeys(value);
  const length = list ? own(value, 'length') : undefined;
  if (list && (!Number.isSafeInteger(length) || length < 0 || keys.length !== length + 1))
    refuse(`${path} needs a dense array`);
  if (keys.some((key) => typeof key !== 'string')) refuse(`${path} needs string keys`);
  const names = list ? Array.from({ length }, (_, index) => String(index)) : keys.sort();
  active.add(value);
  const pairs = names.map((key) => {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (!slot?.enumerable || !Object.hasOwn(slot, 'value')) refuse(`${path}.${String(key)} needs own data`);
    return [key, snapshot(slot.value, `${path}.${String(key)}`, active)];
  });
  active.delete(value);
  return Object.freeze(list ? pairs.map(([, item]) => item) : Object.fromEntries(pairs));
}

/** @param {unknown} value @param {string} label @returns {Data} */
function record(value, label) {
  return isDataRecord(value) ? value : refuse(`${label} needs a plain record`);
}

/** @param {unknown} value @param {string} label @returns {string} */
function id(value, label) {
  if (typeof value !== 'string' || !value || value.trim() !== value) refuse(`${label} needs an id`);
  return value;
}

/** @returns {Snapshot['projections']} */
const pending = () => Object.freeze({ web: null, email: null, tui: null });

/** @param {unknown} input @returns {Snapshot} */
function baseline(input) {
  const data = record(snapshot(input, 'checkpoint'), 'checkpoint');
  const doc = record(own(data, 'doc'), 'doc'), schema = record(own(data, 'schema'), 'schema');
  const fields = own(schema, 'fields'), names = new Set();
  if (!Array.isArray(fields)) refuse('schema needs fields');
  for (const field of fields) {
    const name = own(field, 'name');
    if (!isDataRecord(field) || !fieldPath(name) || !isFieldType(own(field, 'type')) || names.has(name))
      refuse('schema needs distinct typed field paths');
    names.add(name);
  }
  const source = record(own(data, 'surfaces'), 'surfaces'), surfaces = new Map();
  for (const key of Object.keys(source)) {
    const surface = normalizeSurfaceId(key), section = record(own(source, key), surface);
    const blocks = own(section, 'blocks'), ids = new Set();
    if (surfaces.has(surface) || !Array.isArray(blocks)) refuse('expected one section per Tier-1 surface');
    for (const block of blocks) {
      const key = id(own(record(block, 'element'), 'id'), 'element');
      if (ids.has(key)) refuse('duplicate element id');
      ids.add(key);
    }
    surfaces.set(surface, section);
  }
  if (surfaces.size !== TIER1_SURFACE_IDS.length) refuse('expected every Tier-1 surface');
  return Object.freeze({ doc, schema, surfaces: Object.freeze(Object.fromEntries(surfaces)), projections: pending() });
}

/** @param {Data} schema @param {unknown} name @returns {FieldType} */
function fieldType(schema, name) {
  const field = own(schema, 'fields').find((field) => own(field, 'name') === name);
  if (!field) refuse('unknown document field');
  return own(field, 'type');
}

/** @param {Data} doc @param {string[]} path @param {unknown} value @returns {Data} */
function setField(doc, [key, ...rest], value) {
  const child = own(doc, key);
  const next = rest.length ? setField(record(child ?? {}, 'field parent'), rest, value) : value;
  return Object.freeze({ ...doc, [key]: next });
}

function slotChange(state, block, change, kind) {
  const slot = own(change, 'slot'), allowed = slots.get(slot);
  if (!allowed) refuse('unknown bindable slot');
  const authored = record(own(block, 'slots') ?? {}, 'slots');
  const flat = Object.hasOwn(block, slot);
  if (flat && Object.hasOwn(authored, slot)) refuse('duplicate slot');
  const local = own(flat ? block : authored, slot);
  const key = slot === 'media' ? 'src' : slot === 'action' ? 'href' : 'value';
  const payload = isDataRecord(local) ? local : local === undefined ? {} : { [key]: local };
  const next = { ...payload };
  if (kind === 'slot-bind') {
    const supplied = record(own(change, 'binding'), 'binding');
    const field = own(supplied, 'field'), mode = modes.get(fieldType(state.schema, field));
    const explicit = own(supplied, 'mode'), fallback = own(supplied, 'fallback');
    if (!allowed.includes(mode) || (explicit !== undefined && explicit !== mode) ||
      (fallback !== undefined && typeof fallback !== 'string')) refuse('binding is incompatible with the slot');
    next.binding = Object.freeze({ field, mode, ...(fallback === undefined ? {} : { fallback }) });
  } else {
    if (!Object.hasOwn(next, 'binding')) refuse('slot has no binding');
    delete next.binding;
  }
  const target = { ...(flat ? block : authored) }, keys = Object.keys(next);
  if (keys.length) target[slot] = kind === 'slot-unbind' && keys.length === 1 && keys[0] === key
    ? own(next, key) : Object.freeze(next);
  else delete target[slot];
  return Object.freeze(flat ? target : { ...block, slots: Object.freeze(target) });
}

/** @param {Snapshot} state @param {Surface} surface @param {Data} change @returns {Snapshot} */
function apply(state, surface, change) {
  const kind = own(change, 'kind');
  switch (kind) {
    case 'field-set': {
      const field = own(change, 'field'), value = own(change, 'value');
      if (!acceptsFieldValue(fieldType(state.schema, field), value)) refuse('value has the wrong field type');
      return Object.freeze({ ...state, doc: setField(state.doc, fieldPath(field), value), projections: pending() });
    }
    case 'slot-bind':
    case 'slot-unbind': {
      const elementId = id(own(change, 'elementId'), 'element'), section = state.surfaces[surface];
      const blocks = own(section, 'blocks');
      const index = blocks.findIndex((block) => own(block, 'id') === elementId);
      if (index < 0) refuse('unknown element');
      const next = Object.freeze(blocks.with(index, slotChange(state, blocks[index], change, kind)));
      const surfaces = Object.freeze({ ...state.surfaces, [surface]: Object.freeze({ ...section, blocks: next }) });
      const projections = Object.freeze({ ...state.projections, [surface]: null });
      return Object.freeze({ ...state, surfaces, projections });
    }
    case 'surface-sync': {
      const projection = own(change, 'projection');
      if (projection === null || typeof projection !== 'object') refuse('sync needs a projection record or array');
      return Object.freeze({ ...state, projections: Object.freeze({ ...state.projections, [surface]: projection }) });
    }
    default: return refuse('unknown field mutation');
  }
}

/**
 * Start from a checkpoint revision and { doc, schema, surfaces }, with one block section per Tier-1 surface.
 * A write supplies { ifRev, rev }. The fresh revision also identifies its ledger entry. An edit or rollback
 * replaces the redo path. Earlier revisions stay replayable and every successful cursor move is recorded.
 * @param {string} rev @param {unknown} initial
 */
export function createFieldJournal(rev, initial) {
  id(rev, 'checkpoint revision');
  /** @type {Point} */ let current = Object.freeze({ rev, cursor: 0, snapshot: baseline(initial), entry: null });
  const points = new Map([[rev, current]]);
  /** @type {Entry[]} */ const ledger = [];
  const lineage = [rev];

  function fence(input) {
    const write = record(snapshot(input, 'write'), 'write');
    if (own(write, 'ifRev') !== current.rev) refuse('stale base revision');
    const next = id(own(write, 'rev'), 'new revision');
    if (points.has(next)) refuse('revision already in use');
    return next;
  }

  /** @param {string} rev @param {Snapshot} snapshot @param {Data} change @param {number} cursor */
  function publish(rev, snapshot, change, cursor) {
    const entry = Object.freeze({ id: rev, baseRev: current.rev, change: Object.freeze(change) });
    current = Object.freeze({ rev, cursor, snapshot, entry });
    points.set(rev, current);
    ledger.push(entry);
    return current;
  }

  function edit(rev, snapshot, change) {
    const cursor = current.cursor + 1;
    lineage.length = cursor;
    lineage.push(rev);
    return publish(rev, snapshot, change, cursor);
  }

  function take(kind, direction, write, steps) {
    const rev = fence(write);
    if (!Number.isSafeInteger(steps) || steps < 1) refuse('steps must be a positive safe integer');
    const cursor = current.cursor + direction * steps;
    if (cursor < 0 || cursor >= lineage.length) refuse('steps are out of range');
    const targetRev = lineage[cursor];
    return publish(rev, points.get(targetRev).snapshot, { kind, targetRev, steps }, cursor);
  }

  function replay(rev = current.rev) {
    return points.get(rev) ?? refuse('unknown checkpoint revision');
  }

  return Object.freeze({
    /** Every mutation names its surface and kind. Field writes carry { field, value }, slot changes carry
     * { elementId, slot } and binds add { binding }. Sync records { projection } computed at the base revision.
     * Field writes invalidate all projections, and slot edits invalidate their own surface's projection.
     */
    record(input, write) {
      const change = record(snapshot(input, 'mutation'), 'mutation');
      const surface = normalizeSurfaceId(own(change, 'surface')), rev = fence(write);
      return edit(rev, apply(current.snapshot, surface, change), { ...change, surface });
    },
    replay,
    entries: () => Object.freeze([...ledger]),
    entry: (id) => points.get(id)?.entry ?? refuse('unknown entry id'),
    undo: (write, steps = 1) => take('undo', -1, write, steps),
    redo: (write, steps = 1) => take('redo', 1, write, steps),
    rollback(targetRev, write) {
      const rev = fence(write), target = points.get(targetRev) ?? refuse('unknown checkpoint revision');
      return edit(rev, target.snapshot, { kind: 'rollback', targetRev });
    },
  });
}
