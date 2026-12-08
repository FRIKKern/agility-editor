import { acceptsFieldValue, fieldPath, isFieldType } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { OpRefused } from '../ops/place.js';

const SLOTS = ['title', 'subtitle', 'body', 'media', 'caption', 'action', 'cta', 'badge', 'meta'];
const at = (path, key) => `${path}/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`;
const revision = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const named = (value) => typeof value === 'string' && value.trim() !== '';

/** @returns {never} */
function refuse(code, path, message) {
  throw new OpRefused(code, message, [{ code, path, message }]);
}

const plain = (value) => !Array.isArray(value) && isDataRecord(value);

function record(value, path) {
  if (!plain(value)) refuse('invalid-data', path, 'Expected a plain record');
  return value;
}

function own(value, key) {
  const entry = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key) : undefined;
  return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
}

function data(value, key, path) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (!entry?.enumerable || !Object.hasOwn(entry, 'value'))
    refuse('invalid-data', path, 'Expected an enumerable data property');
  return entry.value;
}

function listKeys(value, path) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    refuse('invalid-data', path, 'Expected a standard array');
  // Reject trailing holes before enumerating present keys.
  const length = own(value, 'length');
  if (length && !Object.hasOwn(value, length - 1)) refuse('invalid-data', path, 'Expected a dense array');
  const keys = Reflect.ownKeys(value);
  if (keys.length !== length + 1 || keys.pop() !== 'length' || keys.some((key, i) => key !== String(i)))
    refuse('invalid-data', path, 'Expected a dense array');
  return keys;
}

function snapshot(value, path, copies = new WeakMap(), depth = 0) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value + 0;
  if (typeof value !== 'object' || depth >= 128 || copies.get(value) === null)
    refuse('invalid-data', path, 'Invalid or excessively nested data');
  if (copies.has(value)) return copies.get(value);
  const list = Array.isArray(value);
  const keys = list ? listKeys(value, path) : Reflect.ownKeys(record(value, path));
  if (keys.some((key) => typeof key !== 'string')) refuse('invalid-data', path, 'Expected string keys');
  if (!list) keys.sort();
  const result = list ? [] : Object.create(Object.getPrototypeOf(value));
  copies.set(value, null);
  for (const key of keys) {
    const child = at(path, key), item = snapshot(data(value, key, child), child, copies, depth + 1);
    Object.defineProperty(result, key, { value: item, enumerable: true });
  }
  copies.set(value, Object.freeze(result));
  return result;
}

function surfaceId(value, path) {
  if (!isTier1Surface(value)) refuse('surface', path, 'Expected a Tier-1 surface');
  return normalizeSurfaceId(value);
}

const locked = (value) => own(value, 'source') === 'projection' || own(value, 'editable') === false ||
  own(value, 'readOnly') === true || own(value, 'readonly') === true;

function indexFields(schema) {
  record(schema, '/schema');
  if (!named(own(schema, 'type'))) refuse('field-schema', '/schema/type', 'Invalid schema type');
  const index = new Map();
  const rows = own(schema, 'fields');
  if (!Array.isArray(rows)) refuse('field-schema', '/schema/fields', 'Expected field declarations');
  for (const [i, row] of rows.entries()) {
    const path = at('/schema/fields', i);
    record(row, path);
    const name = own(row, 'name'), type = own(row, 'type');
    const flags = ['required', 'readOnly', 'readonly'].map((key) => own(row, key));
    if (!fieldPath(name) || !isFieldType(type) || typeof own(row, 'title') !== 'string' ||
        flags.some((flag) => flag !== undefined && typeof flag !== 'boolean') || index.has(name))
      refuse('field-schema', path, 'Invalid field declaration');
    index.set(name, { type, required: flags[0], readOnly: locked(row) });
  }
  for (const name of index.keys()) {
    const parts = fieldPath(name);
    while (parts.pop()) if (index.has(parts.join('.')))
      refuse('field-schema', '/schema/fields', 'Field paths cannot overlap');
  }
  return index;
}

const slotData = (block, slot) => own(own(block, 'slots'), slot) ?? own(block, slot);

function indexRoutes(view, path) {
  const routes = new Map();
  function visit(blocks, path, inheritedLock) {
    if (!Array.isArray(blocks)) refuse('surface', path, 'Expected a block array');
    for (const [i, row] of blocks.entries()) {
      const here = at(path, i), block = record(row, here), id = own(block, 'id');
      if (!named(id) || routes.has(id)) refuse('element', here, 'Invalid or duplicate block ID');
      const immutable = inheritedLock || locked(block), refs = new Set();
      const addRef = (ref) => fieldPath(ref) ? refs.add(ref) : refuse('binding-path', here, 'Invalid field reference');
      for (const entry of [block, own(block, 'intent')]) {
        const declared = own(entry, 'boundFieldRefs') ?? [];
        if (!Array.isArray(declared)) refuse('binding-path', here, 'Invalid field references');
        declared.forEach(addRef);
      }
      for (const entry of [block, ...SLOTS.map((slot) => slotData(block, slot))]) {
        const binding = own(entry, 'binding');
        if (binding !== undefined) addRef(own(binding, 'field'));
      }
      routes.set(id, { refs, block, locked: immutable });
      for (const [key, children] of [['blocks', own(block, 'blocks')], ['items', slotData(block, 'items')]])
        if (children !== undefined) visit(children, at(here, key), immutable);
    }
  }
  visit(own(view, 'blocks'), path + '/blocks', locked(view));
  return routes;
}

function prepare(input) {
  const state = record(snapshot(input, ''), ''), rev = own(state, 'rev');
  if (!revision(rev)) refuse('revision', '/rev', 'Invalid revision');
  const doc = record(own(state, 'doc'), '/doc'), fields = indexFields(own(state, 'schema'));
  const views = record(own(state, 'surfaces'), '/surfaces'), surfaces = {}, routes = new Map();
  if (Object.hasOwn(views, 'mail') && Object.hasOwn(views, 'email'))
    refuse('surface-alias-conflict', '/surfaces/email', 'Supply one Email entry');
  for (const key of Object.keys(views)) surfaceId(key, at('/surfaces', key));
  for (const id of TIER1_SURFACE_IDS) {
    const key = id === 'email' && Object.hasOwn(views, 'mail') ? 'mail' : id;
    if (!Object.hasOwn(views, key)) continue;
    surfaces[id] = record(own(views, key), at('/surfaces', id));
    routes.set(id, indexRoutes(surfaces[id], at('/surfaces', id)));
  }
  return { state, doc, fields, rev, surfaces: Object.freeze(surfaces), routes };
}

/** @param {ReturnType<typeof prepare>} ctx */
function apply(ctx, command, path, readOnly) {
  if (own(command, 'op') !== 'doc.field') refuse('op', path + '/op', 'Expected a doc.field command');
  const fence = own(command, 'ifRev'), source = own(command, 'source');
  if (!revision(fence) || ctx.rev === Number.MAX_SAFE_INTEGER) refuse('revision', path + '/ifRev', 'Invalid revision');
  if (fence !== ctx.rev)
    refuse('revision-conflict', path + '/ifRev', `Expected revision ${ctx.rev}, received ${fence}`);
  if (source !== undefined && source !== 'authored' && source !== 'projection')
    refuse('source', path + '/source', 'Invalid write source');
  const slot = own(command, 'slot'), blockId = own(command, 'blockId'), origin = own(command, 'surface');
  if (slot !== undefined && !SLOTS.includes(slot)) refuse('slot', path + '/slot', 'Invalid content slot');
  const surface = origin === undefined ? 'web' : surfaceId(origin, path + '/surface');
  const view = own(ctx.surfaces, surface), route = ctx.routes.get(surface)?.get(blockId);
  if (readOnly || locked(ctx.state) || locked(command) || (origin !== undefined && locked(view)) ||
      route?.locked || (slot !== undefined && locked(slotData(route?.block, slot))))
    refuse('projection-loopback', path, 'Read-only write source');
  if ((origin !== undefined && !view) || (blockId !== undefined && !route)) refuse('element', path, 'Unknown source');
  const name = own(command, 'field'), field = ctx.fields.get(name);
  const target = slot === undefined ? route?.block : slotData(route?.block, slot);
  if (!field || (route && own(own(target, 'binding'), 'field') !== name))
    refuse('binding-field', path + '/field', 'Unknown field at source');
  if (field.readOnly) refuse('read-only', path + '/field', 'Read-only field');
  const value = own(command, 'value');
  if (!acceptsFieldValue(field.type, value) || (field.required &&
      (typeof value === 'string' && !value.trim() || field.type === 'portableDoc' && !own(value, 'blocks').length)))
    refuse('binding-value', path + '/value', 'Invalid field value');
  const parts = fieldPath(name), parents = [ctx.doc];
  for (const key of parts.slice(0, -1)) parents.push(record(own(parents.at(-1), key) ?? {}, path + '/field'));
  ctx.doc = parts.reduceRight((child, key, i) => Object.freeze({ ...parents[i], [key]: child }), value);
  ctx.rev++;
  return name;
}

/** Apply {op: 'doc.field', field, value, ifRev, surface?, blockId?, slot?} in sequence.
 * State is {rev, doc, schema, surfaces}. options.surfaces filters the manifest.
 * @param {unknown} docState @param {unknown} commands @param {unknown} [options]
 */
export function runFieldPipeline(docState, commands, options = {}) {
  let failedIndex = null;
  try {
    const ctx = prepare(docState), settings = record(snapshot(options, '/options'), '/options');
    const filter = own(settings, 'surfaces');
    const included = filter === undefined ? TIER1_SURFACE_IDS :
      listKeys(filter, '/options/surfaces').map((key) => surfaceId(own(filter, key), at('/options/surfaces', key)));
    const fields = new Set(), readOnly = locked(settings);
    for (const [i, key] of listKeys(commands, '/commands').entries()) {
      failedIndex = i;
      const path = at('/commands', key), command = record(snapshot(data(commands, key, path), path), path);
      fields.add(apply(ctx, command, path, readOnly));
    }
    const invalidated = { web: [], email: [], tui: [] };
    for (const id of TIER1_SURFACE_IDS) {
      if (included.includes(id)) for (const [block, { refs }] of ctx.routes.get(id) ?? [])
        if ([...refs].some((ref) => fields.has(ref))) invalidated[id].push(block);
      Object.freeze(invalidated[id].sort());
    }
    const state = Object.freeze({ ...ctx.state, rev: ctx.rev, doc: ctx.doc, surfaces: ctx.surfaces });
    return Object.freeze({ ok: /** @type {const} */ (true), state, rev: ctx.rev,
      fields: Object.freeze([...fields].sort()), invalidated: Object.freeze(invalidated) });
  } catch (error) {
    if (!(error instanceof OpRefused)) throw error;
    return Object.freeze({ ok: /** @type {const} */ (false), reason: error.code, failedIndex,
      path: error.findings[0].path, message: error.message });
  }
}

export function dryRunFieldPipeline(docState, commands, options) {
  return Object.freeze({ ...runFieldPipeline(docState, commands, options), dryRun: true });
}

/** @param {unknown} result */
export function explainPipelineRejection(result) {
  if (!plain(result) || own(result, 'ok') !== false) return null;
  const code = own(result, 'reason'), path = own(result, 'path'), message = own(result, 'message');
  const commandIndex = own(result, 'failedIndex');
  if (typeof code !== 'string' || typeof path !== 'string' || typeof message !== 'string' ||
      (commandIndex !== null && !revision(commandIndex))) return null;
  return Object.freeze({ code, path, message, commandIndex });
}
