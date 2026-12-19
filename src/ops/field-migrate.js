// Field migrations: rename, split, merge and coerce a document field, and rewrite every surface that binds it.
// Each public call reads the document, surfaces, migration and inverse through one reader (field-migrate-read.js),
// then works on those copies only, with every built-in taken at load; the caller gets ordinary objects back.
import { bindingFinding } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { validateFieldSchema } from './field-schema.js';
import { addTo, append, inSet, isRecord, mapAt, mapPut, newMap, newSet, own, put, reader, refuse }
  from './field-migrate-read.js';
import { restore } from './field-migrate-undo.js';
import { check, fieldNamed, ledger, modeOf, outputs, records, schemaFields, slot }
  from './field-migrate-values.js';

/** @typedef {{op: 'renameField', from: string, to: string}
 * | {op: 'splitField', from: string, into: string[], separator: string, bindTo?: string}
 * | {op: 'mergeFields', from: string[], to: string, separator?: string, take?: string}
 * | {op: 'coerceFieldType', field: string, to: string, constraints?: Record<string, number>}
 * } Migration */
/** @typedef {import('./field-migrate-read.js').Reader} Reader */
/** @typedef {Record<string, unknown>} Data */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, isArray = Array.isArray;
const startsWith = String.prototype.startsWith;
const INVERSE = Symbol('field-migration');
const OPS = { __proto__: null, renameField: true, splitField: true, mergeFields: true, coerceFieldType: true };
const LISTS = { __proto__: null, web: 'blocks', email: 'chunks', mail: 'chunks', tui: 'nodes' };

/** @param {Reader} r @param {Data} doc @param {Data} op @param {import('./field-migrate-values.js').Plan} plan */
function migrate(r, doc, op, plan) {
  const schema = doc.schema, fields = /** @type {Data} */ (doc.fields), list = schemaFields(schema), kind = op.op;
  const names = kind === 'coerceFieldType' ? [op.field] : kind === 'mergeFields' ? op.from : [op.from];
  if (!isArray(names) || kind === 'mergeFields' && names.length < 2) refuse('field-source', 'migration');
  const seen = newSet(), sources = [];
  for (let i = 0; i < names.length; i++) {
    r.charge(1);
    if (inSet(seen, names[i])) refuse('field-source', 'migration');
    addTo(seen, names[i]);
  }
  for (let i = 0; i < names.length; i++) {
    const stored = slot(r, fields, names[i]), field = list ? fieldNamed(r, list, names[i]) : undefined;
    if (list ? !field : stored.value === undefined) refuse('field-missing', names[i]);
    append(sources, { __proto__: null, ...stored, field });
  }
  const entries = outputs(r, op, sources, plan), rest = [], used = newSet();
  for (let i = 0; i < sources.length; i++) if (sources[i].parent) delete sources[i].parent[sources[i].key];
  let index = -1;
  for (let i = 0; list && i < list.length; i++) {
    r.charge(1);
    if (!inSet(seen, own(list[i], 'name'))) {
      append(rest, list[i]);
      addTo(used, own(list[i], 'name'));
    } else if (index < 0) index = i;
  }
  for (let i = 0; i < entries.length; i++) {
    const field = entries[i][0], value = entries[i][1], name = field.name;
    const at = slot(r, fields, name, value !== undefined);
    if (inSet(used, name) || at.value !== undefined || inSet(seen, name) && kind !== 'coerceFieldType') {
      refuse('field-exists', name);
    }
    addTo(used, name);
    if (value == null && field.required) refuse('field-required', name);
    if (field.type) check(validateFieldSchema(/** @type {never} */ ({ __proto__: null, type: 'page',
      fields: [value == null ? field : { __proto__: null, ...field, default: value }] })));
    if (value !== undefined) put(at.parent, at.key, value);
  }
  if (list) {
    const next = [];
    for (let i = 0; i <= rest.length; i++) {
      r.charge(1);
      if (i === index) for (let j = 0; j < entries.length; j++) append(next, entries[j][0]);
      if (i < rest.length) append(next, rest[i]);
    }
    /** @type {Data} */ (schema).fields = next;
  }
  let bound = entries[0][0];
  for (let i = 0; i < entries.length; i++) {
    if (kind === 'splitField' && entries[i][0].name === op.bindTo) bound = entries[i][0];
  }
  const targets = newMap();
  for (let i = 0; i < names.length; i++) mapPut(targets, names[i], bound);
  return targets;
}

/** Checks, and with `targets` rewrites, every binding in the state's document and surfaces.
 * @param {Reader} r @param {Data} data @param {Map<unknown, unknown> | null} [targets]
 * @param {import('./field-migrate-values.js').Plan | null} [plan] */
function rewrite(r, data, targets = null, plan = null) {
  const doc = /** @type {Data} */ (data.doc), surfaces = /** @type {Data} */ (data.surfaces);
  const fields = /** @type {Data} */ (doc.fields), list = schemaFields(doc.schema);
  /** @param {unknown} from @param {string} path */
  function ref(from, path) {
    const target = /** @type {Data | undefined} */ (targets === null ? undefined : mapAt(targets, from));
    const to = target ? target.name : from;
    const field = target || (list ? fieldNamed(r, list, to) : undefined), value = slot(r, fields, to).value;
    if (!field && (list || value === undefined)) refuse('binding-field', path);
    if (target) append(plan.rewrites, { __proto__: null, path, from, to });
    return { __proto__: null, to, field, value, target };
  }
  /** @param {Data} node @param {unknown} binding @param {unknown} type @param {string} path */
  function bind(node, binding, type, path) {
    if (binding === null && node.block) return;
    if (!isRecord(binding)) refuse('binding', path);
    const { to, field, target } = ref(binding.field, `${path}.field`), mode = modeOf(own(field, 'type'));
    if (target) {
      const token = apply(startsWith, to, ['doc.']) ? to : `doc.${to}`;
      if (mode && binding.mode !== undefined) binding.mode = mode;
      if (binding.token === binding.field || binding.token === `doc.${binding.field}`) binding.token = token;
      binding.field = to;
      if (node.block) {
        node.fieldKey = to;
        node.bindingMode = binding.mode ?? null;
        node.fieldToken = binding.token ?? token;
      }
    }
    if (!mode) return;
    const modes = typeof type === 'string' ? own(own(BLOCK_CONTRACTS, type), 'bindingModes') : undefined;
    if (isArray(modes) && r.find(modes, mode) < 0) refuse('binding-type', path);
    const finding = bindingFinding(/** @type {never} */ ({ __proto__: null, ...node, type }),
      /** @type {never} */ ({ __proto__: null, type: '', fields: [field] }), path);
    if (finding) check([finding]);
  }
  /** @param {unknown} node @param {string} path @param {unknown} [parentType] */
  function visit(node, path, parentType = null) {
    r.charge(1);
    if (isArray(node)) {
      for (let i = 0; i < node.length; i++) visit(node[i], `${path}[${i}]`);
      return;
    }
    if (!isRecord(node)) return;
    const type = node.sourceType ?? node.type ?? parentType, keys = ownKeys(node), values = [];
    r.charge(keys.length);
    for (let i = 0; i < keys.length; i++) append(values, node[/** @type {string} */ (keys[i])]);
    for (let i = 0; i < keys.length; i++) {
      const key = /** @type {string} */ (keys[i]), child = values[i], at = `${path}.${key}`;
      if (node === doc && (key === 'fields' || key === 'schema')) continue;
      if (key === 'binding') bind(node, child, type, at);
      else if (key === 'boundFieldRefs') {
        if (!isArray(child)) refuse('field-refs', at);
        const refs = [], seen = newSet();
        for (let j = 0; j < child.length; j++) {
          const name = ref(child[j], `${at}[${j}]`).to;
          if (!inSet(seen, name)) append(refs, name);
          addTo(seen, name);
        }
        if (targets) node[key] = r.sorted(refs);
      } else if (key === 'boundFields') {
        if (!records(r, child)) refuse('surface-shape', at);
        const unique = newMap(), order = [];
        for (let j = 0; j < child.length; j++) {
          const entry = child[j], hit = ref(own(entry.field, 'name'), `${at}[${j}].field.name`);
          if (hit.target) {
            entry.field = own(hit.field, 'type') ? r.clone(hit.field)
              : { __proto__: null, ...r.clone(entry.field), name: hit.to };
            entry.placeholder = hit.value == null;
            if (hit.value == null) delete entry.value;
            else entry.value = r.clone(hit.value);
          }
          if (mapAt(unique, hit.to) === undefined) append(order, hit.to);
          mapPut(unique, hit.to, entry);
        }
        if (targets) {
          const names = r.sorted(order), next = [];
          for (let j = 0; j < names.length; j++) append(next, mapAt(unique, names[j]));
          node[key] = next;
        }
      } else {
        if ((key === 'blocks' || key === 'chunks' || key === 'nodes') && !records(r, child)) {
          refuse('surface-shape', at);
        }
        visit(child, at, key === 'content' ? type : undefined);
      }
    }
  }
  visit(doc, 'doc');
  const keys = ownKeys(surfaces);
  r.charge(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]), surface = surfaces[key], name = LISTS[key];
    if (!name || !isRecord(surface) || !(surface.blocks || surface[name])) refuse('surface-shape', key);
    visit(surface, key);
  }
}

/** The document and surfaces as copied data. @param {Reader} r @param {unknown} doc @param {unknown} surfaces */
function state(r, doc, surfaces) {
  const data = { __proto__: null, doc: r.copy(doc, 'doc'), surfaces: r.copy(surfaces, 'surfaces') };
  if (!isRecord(data.doc) || !isRecord(data.doc.fields) || !isRecord(data.surfaces)) {
    refuse('migration-state', 'state');
  }
  return data;
}

/** @param {unknown} doc @param {unknown} surfaces @param {unknown} migration a Migration, read as data */
export function applyFieldMigration(doc, surfaces, migration) {
  const r = reader(), before = state(r, doc, surfaces), after = r.clone(before), plan = ledger();
  const op = r.copy(migration, 'migration');
  if (!isRecord(op) || typeof op.op !== 'string' || !OPS[op.op]) refuse('op', '');
  rewrite(r, after, migrate(r, after.doc, op, plan), plan);
  const out = r.plain(after), inverse = {};
  put(out, 'plan', r.plain(plan));
  put(inverse, INVERSE, r.plain({ __proto__: null, before, after }));
  put(out, 'inverse', inverse);
  return out;
}

/** @param {unknown} doc @param {unknown} surfaces @param {unknown} op */
export const planFieldMigration = (doc, surfaces, op) => applyFieldMigration(doc, surfaces, op).plan;

/** @param {unknown} doc @param {unknown} surfaces @param {unknown} inverse */
export function undoFieldMigration(doc, surfaces, inverse) {
  const r = reader();
  if (inverse === null || typeof inverse !== 'object') refuse('migration-inverse', 'inverse');
  const payload = r.read('migration-inverse', inverse, INVERSE);
  if (payload === undefined) refuse('migration-inverse', 'inverse');
  const saved = r.copy(payload, 'inverse');
  if (!isRecord(saved)) refuse('migration-inverse', 'inverse');
  const result = restore(r, saved.before, saved.after, state(r, doc, surfaces), 'state');
  if (!isRecord(result) || !isRecord(result.doc) || !isRecord(result.doc.fields) || !isRecord(result.surfaces)) {
    refuse('migration-state', 'state');
  }
  rewrite(r, result);
  return r.plain(result);
}
