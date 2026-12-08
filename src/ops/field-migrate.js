import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { validateFieldSchema } from './field-schema.js';
import { OpRefused } from './place.js';

/** @typedef {{op: 'renameField', from: string, to: string}
 * | {op: 'splitField', from: string, into: string[], separator: string, bindTo?: string}
 * | {op: 'mergeFields', from: string[], to: string, separator?: string, take?: string}
 * | {op: 'coerceFieldType', field: string, to: keyof typeof MODE, constraints?: Record<string, number>}
 * } Migration */

const MODE = { string: 'text', text: 'text', number: 'value', boolean: 'value', url: 'link',
  image: 'media', portableDoc: 'rich' };
const INVERSE = Symbol();

/** @returns {never} */
function refuse(code, path, message = code) {
  throw new OpRefused(code, message, [{ code, path, message }]);
}

function check(findings) {
  const [first] = findings;
  if (first) throw new OpRefused(first.code, first.message, findings);
}

const copy = value => copyData(value, '', refuse.bind(null, 'migration-data'));
const own = (record, key) => record && Object.hasOwn(record, key) ? record[key] : undefined;
const ledger = () => ({ rewrites: [], conflicts: [], coercions: [], warnings: [], unchanged: [] });

function slot(parent, name, create = false) {
  const parts = fieldPath(name);
  if (!parts) refuse('binding-path', 'field');
  const key = parts.pop();
  for (const part of parts) {
    if (create && !Object.hasOwn(parent, part)) parent[part] = {};
    parent = own(parent, part);
    if (parent === undefined) return {};
    if (!isDataRecord(parent)) refuse('field-path', name);
  }
  return { parent, key, value: own(parent, key) };
}

function convert(value, type) {
  if (value == null || acceptsFieldValue(type, value)) return value;
  if (MODE[type] === 'text' && ['number', 'boolean'].includes(typeof value)) return String(value);
  if (typeof value !== 'string') return;
  const input = value.trim();
  if (type === 'number' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(input)) {
    const n = Number(input);
    if (Number.isFinite(n)) return n;
  }
  if (type === 'boolean' && /^(true|false)$/i.test(input)) return input.toLowerCase() === 'true';
  if (type === 'portableDoc') return { blocks: [{ type: 'text', text: value }] };
}

function coerce(before, type, path, plan) {
  const after = convert(before, type);
  if (before != null && after === undefined) refuse('field-coercion', path);
  if (Object.is(before, after)) plan.unchanged.push(path);
  else plan.coercions.push({ field: path, before, after });
  if (typeof before === 'string' && MODE[type] === 'value' && String(after) !== before)
    plan.warnings.push({ field: path, code: 'spelling-loss' });
  return after;
}

function outputs(op, sources, plan) {
  const [{ field: source, value }] = sources;
  const { from, to, separator } = op;
  if (op.op === 'coerceFieldType') {
    const { field: name, to: type } = op;
    if (!isFieldType(type)) refuse('field-type', name);
    const field = { title: name, name, ...source, type };
    if (op.constraints !== undefined) field.constraints = op.constraints;
    if (field.default !== undefined) field.default = coerce(field.default, type, `${name} (default)`, plan);
    return [[field, coerce(value, type, name, plan)]];
  }
  if (op.op === 'renameField') return [[{ ...source, name: to }, value]];
  const text = name => ({ name, type: 'string', title: name });
  if (op.op === 'splitField') {
    const { into, bindTo } = op;
    if (!Array.isArray(into) || into.length < 2 || typeof separator !== 'string' || !separator
      || bindTo !== undefined && !into.includes(bindTo)) refuse('field-split', from);
    if (value != null && typeof value !== 'string') refuse('field-type', from);
    const parts = value?.split(separator) ?? [];
    return into.map((name, i) => [text(name), value == null ? value : i < into.length - 1
      ? parts[i] ?? '' : parts.slice(i).join(separator)]);
  }
  if (op.take !== undefined) {
    const index = from.indexOf(op.take);
    if (index < 0) refuse('field-merge', op.take);
    const { field, value: after } = sources[index];
    for (const [i, { value: before }] of sources.entries()) {
      if (i !== index && before !== undefined) plan.conflicts.push({ field: from[i], before, after });
    }
    return [[{ ...field, name: to }, after]];
  }
  const values = sources.map(s => s.value);
  const kept = values.filter(item => item != null);
  const join = separator ?? ' ';
  if (typeof join !== 'string' || kept.some(item => typeof item !== 'string')) refuse('field-merge', to);
  if (kept.length > 1) plan.warnings.push({ field: to, code: 'boundary-loss' });
  return [[text(to), kept.length ? kept.join(join) : values.find(item => item === null)]];
}

function migrate(doc, op, plan) {
  const { schema, fields } = doc;
  if (schema !== undefined) check(validateFieldSchema(schema));
  const names = op.op === 'coerceFieldType' ? [op.field] : op.op === 'mergeFields' ? op.from : [op.from];
  if (!Array.isArray(names) || new Set(names).size !== names.length || op.op === 'mergeFields' && names.length < 2)
    refuse('field-source', 'migration');
  const sources = names.map(name => {
    const stored = slot(fields, name), field = schema?.fields.find(f => f.name === name);
    if (schema ? !field : stored.value === undefined) refuse('field-missing', name);
    return { ...stored, field };
  });
  const entries = outputs(op, sources, plan);
  for (const { parent, key } of sources) if (parent) delete parent[key];
  const rest = schema?.fields.filter(f => !names.includes(f.name)) ?? [];
  const used = new Set(rest.map(f => f.name));
  for (const [field, value] of entries) {
    const { name } = field;
    const { parent, key, value: prior } = slot(fields, name, value !== undefined);
    if (used.has(name) || prior !== undefined || names.includes(name) && op.op !== 'coerceFieldType')
      refuse('field-exists', name);
    used.add(name);
    if (value == null && field.required) refuse('field-required', name);
    if (field.type) check(validateFieldSchema({ type: 'page', fields: [value == null ? field : {
      ...field, default: value,
    }] }));
    if (value !== undefined) parent[key] = value;
  }
  if (schema) {
    const index = schema.fields.findIndex(f => names.includes(f.name));
    schema.fields = rest.toSpliced(index, 0, ...entries.map(([field]) => field));
  }
  const [field] = entries.find(([f]) => op.op === 'splitField' && f.name === op.bindTo) ?? entries[0];
  return new Map(names.map(name => [name, field]));
}

const records = value => Array.isArray(value) && value.every(isDataRecord);

function rewrite({ doc, surfaces }, targets = null, plan = null) {
  const { schema, fields } = doc;
  if (schema !== undefined) check(validateFieldSchema(schema));
  function ref(from, path) {
    const target = targets?.get(from), to = target?.name ?? from;
    const field = target ?? schema?.fields.find(f => f.name === to);
    const { value } = slot(fields, to);
    if (!field && (schema || value === undefined)) refuse('binding-field', path);
    if (target) plan.rewrites.push({ path, from, to });
    return { to, field, value, target };
  }
  function bind(node, binding, type, path) {
    if (binding === null && node.block) return;
    if (!isDataRecord(binding)) refuse('binding', path);
    const { to, field, target } = ref(binding.field, `${path}.field`);
    const mode = MODE[field?.type];
    if (target) {
      const token = to.startsWith('doc.') ? to : `doc.${to}`;
      if (mode && binding.mode !== undefined) binding.mode = mode;
      if ([binding.field, `doc.${binding.field}`].includes(binding.token)) binding.token = token;
      binding.field = to;
      if (node.block) Object.assign(node, {
        fieldKey: to, bindingMode: binding.mode ?? null, fieldToken: binding.token ?? token,
      });
    }
    if (!mode) return;
    if (own(BLOCK_CONTRACTS, type)?.bindingModes.includes(mode) === false) refuse('binding-type', path);
    check([bindingFinding({ ...node, type }, { type: '', fields: [field] }, path)]);
  }
  function visit(node, path, parentType = null) {
    if (Array.isArray(node)) return node.forEach((item, i) => visit(item, `${path}[${i}]`));
    if (!isDataRecord(node)) return;
    const type = node.sourceType ?? node.type ?? parentType;
    for (const [key, child] of Object.entries(node)) {
      const at = `${path}.${key}`;
      if (node === doc && ['fields', 'schema'].includes(key)) continue;
      if (key === 'binding') bind(node, child, type, at);
      else if (key === 'boundFieldRefs') {
        if (!Array.isArray(child)) refuse('field-refs', at);
        const refs = child.map((name, i) => ref(name, `${at}[${i}]`).to);
        if (targets) node[key] = [...new Set(refs)].sort();
      } else if (key === 'boundFields') {
        if (!records(child)) refuse('surface-shape', at);
        const unique = {};
        for (const [i, entry] of child.entries()) {
          const { to, field, value, target } = ref(own(entry.field, 'name'), `${at}[${i}].field.name`);
          if (target) {
            entry.field = field.type ? structuredClone(field) : { ...copy(entry.field), name: to };
            entry.placeholder = value == null;
            if (value == null) delete entry.value;
            else entry.value = structuredClone(value);
          }
          unique[to] = entry;
        }
        if (targets) node[key] = Object.keys(unique).sort().map(name => unique[name]);
      } else {
        if (['blocks', 'chunks', 'nodes'].includes(key) && !records(child)) refuse('surface-shape', at);
        visit(child, at, key === 'content' ? type : undefined);
      }
    }
  }
  visit(doc, 'doc');
  for (const [key, surface] of Object.entries(surfaces)) {
    const list = own({ web: 'blocks', email: 'chunks', mail: 'chunks', tui: 'nodes' }, key);
    if (!list || !isDataRecord(surface) || !(surface.blocks || surface[list])) refuse('surface-shape', key);
    visit(surface, key);
  }
}

function state(doc, surfaces) {
  const data = copy({ doc, surfaces });
  if (!isDataRecord(data.doc?.fields) || !isDataRecord(data.surfaces)) refuse('migration-state', 'state');
  return data;
}

/** @param {Migration} migration */
export function applyFieldMigration(doc, surfaces, migration) {
  const before = state(doc, surfaces), after = structuredClone(before), plan = ledger();
  const op = copy(migration);
  if (!['renameField', 'splitField', 'mergeFields', 'coerceFieldType'].includes(op?.op)) refuse('op', '');
  rewrite(after, migrate(after.doc, op, plan), plan);
  return { ...after, plan: structuredClone(plan), inverse: { [INVERSE]: { before, after: copy(after) } } };
}

export const planFieldMigration = (doc, surfaces, op) => applyFieldMigration(doc, surfaces, op).plan;

function restore(before, after, live, path) {
  const json = JSON.stringify, saved = json(after);
  if (json(before) === saved) return live;
  if (json(live) === saved) return before;
  if (Array.isArray(after) && Array.isArray(live) && before?.length === after.length
    && after.every((item, i) => item?.id && item.id === live[i]?.id))
    return live.map((item, i) => i < after.length ? restore(before[i], after[i], item, `${path}[${i}]`) : item);
  if (!isDataRecord(before) || !isDataRecord(after) || !isDataRecord(live)) refuse('migration-conflict', path);
  return Object.fromEntries(Object.keys({ ...before, ...after, ...live }).map(key => [key,
    restore(own(before, key), own(after, key), own(live, key), `${path}.${key}`),
  ]).filter(([, value]) => value !== undefined));
}

export function undoFieldMigration(doc, surfaces, inverse) {
  const { before, after } = inverse?.[INVERSE] ?? refuse('migration-inverse', 'inverse');
  const result = copy(restore(before, after, state(doc, surfaces), 'state'));
  rewrite(result);
  return result;
}
