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

const copy = (value) => copyData(value, '', (path, message) => refuse('migration-data', path, message));
const own = (record, key) => record && Object.hasOwn(record, key) ? record[key] : undefined;
const ledger = () => ({ rewrites: [], conflicts: [], coercions: [], warnings: [], unchanged: [] });

function slot(parent, name, create = false) {
  const parts = fieldPath(name);
  if (!parts) refuse('binding-path', 'field');
  const key = parts.pop();
  for (const part of parts) {
    if (!Object.hasOwn(parent, part)) {
      if (!create) return {};
      parent[part] = {};
    }
    parent = parent[part];
    if (!isDataRecord(parent)) refuse('field-path', name);
  }
  return { parent, key };
}

function convert(value, type) {
  if (value == null || acceptsFieldValue(type, value)) return value;
  if (MODE[type] === 'text' && ['number', 'boolean'].includes(typeof value)) return String(value);
  if (typeof value !== 'string') return;
  const input = value.trim();
  if (type === 'number' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(input)) return Number(input);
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

function outputs(op, names, sources, values, plan) {
  const [source] = sources, [value] = values;
  if (op.op === 'coerceFieldType') {
    const { field: name, to: type } = op;
    if (!isFieldType(type)) refuse('field-type', name);
    const field = { title: name, name, ...source, type };
    if (op.constraints !== undefined) field.constraints = op.constraints;
    if (field.default !== undefined) field.default = coerce(field.default, type, `${name} (default)`, plan);
    return [[field, coerce(value, type, name, plan)]];
  }
  if (op.op === 'renameField') return [[{ ...source, name: op.to }, value]];
  const text = name => ({ name, type: 'string', title: name });
  if (op.op === 'splitField') {
    if (!Array.isArray(op.into) || op.into.length < 2 || typeof op.separator !== 'string' || !op.separator
      || op.bindTo !== undefined && !op.into.includes(op.bindTo))
      refuse('field-split', op.from);
    if (value != null && typeof value !== 'string') refuse('field-type', op.from);
    const parts = value?.split(op.separator) ?? [];
    return op.into.map((name, i) => [text(name), value == null ? value : i < op.into.length - 1
      ? parts[i] ?? '' : parts.slice(i).join(op.separator)]);
  }
  if (op.take !== undefined) {
    const index = names.indexOf(op.take);
    if (index < 0) refuse('field-merge', op.take);
    const after = values[index];
    for (const [i, before] of values.entries()) {
      if (i !== index && before !== undefined) plan.conflicts.push({ field: names[i], before, after });
    }
    return [[{ ...sources[index], name: op.to }, after]];
  }
  const present = values.filter(item => item != null), separator = op.separator ?? ' ';
  if (typeof separator !== 'string' || present.some(item => typeof item !== 'string')) refuse('field-merge', op.to);
  if (present.length > 1) plan.warnings.push({ field: op.to, code: 'boundary-loss' });
  return [[text(op.to), present.length ? present.join(separator) : values.includes(null) ? null : undefined]];
}

function migrate(doc, op, plan) {
  const { schema, fields } = doc;
  if (schema !== undefined) check(validateFieldSchema(schema));
  const names = op.op === 'coerceFieldType' ? [op.field] : op.op === 'mergeFields' ? op.from : [op.from];
  if (!Array.isArray(names) || new Set(names).size !== names.length || op.op === 'mergeFields' && names.length < 2)
    refuse('field-source', 'migration');
  const slots = names.map((name) => slot(fields, name));
  const values = slots.map(({ parent, key }) => own(parent, key));
  const sources = names.map((name, i) => {
    const source = schema?.fields.find(field => field.name === name);
    if (schema ? !source : values[i] === undefined) refuse('field-missing', name);
    return source;
  });
  const entries = outputs(op, names, sources, values, plan);
  for (const { parent, key } of slots) if (parent) delete parent[key];
  const remaining = schema?.fields.filter(({ name }) => !names.includes(name)) ?? [];
  const occupied = new Set(remaining.map(field => field.name));
  for (const [field, value] of entries) {
    const { name } = field;
    const { parent, key } = slot(fields, name, value !== undefined);
    if (occupied.has(name) || own(parent, key) !== undefined || names.includes(name) && op.op !== 'coerceFieldType')
      refuse('field-exists', name);
    occupied.add(name);
    if (value == null && field.required) refuse('field-required', name);
    if (field.type) check(validateFieldSchema({ type: 'page', fields: [value == null ? field : {
      ...field, default: value,
    }] }));
    if (value !== undefined) parent[key] = structuredClone(value);
  }
  if (schema) {
    const index = schema.fields.findIndex(({ name }) => names.includes(name));
    remaining.splice(index, 0, ...entries.map(([field]) => field));
    schema.fields = remaining;
    check(validateFieldSchema(schema));
  }
  const [field] = entries.find(([f]) => op.op === 'splitField' && f.name === op.bindTo) ?? entries[0];
  return new Map(names.map((name) => [name, field]));
}

const records = value => Array.isArray(value) && value.every(isDataRecord);

function rewrite(doc, surfaces, targets, plan) {
  function ref(from, path) {
    const target = targets.get(from), to = target?.name ?? from;
    const field = target ?? doc.schema?.fields.find(f => f.name === to);
    const { parent, key } = slot(doc.fields, to);
    const value = own(parent, key);
    if (!field && (doc.schema || value === undefined)) refuse('binding-field', path);
    if (target) plan.rewrites.push({ path, from, to });
    return { to, field, value, target };
  }
  function bind(node, binding, type, path) {
    if (binding === null && node.block) return;
    if (!isDataRecord(binding)) refuse('binding', path);
    const { to, field, target } = ref(binding.field, `${path}.field`);
    const mode = MODE[field?.type];
    if (target) {
      if (mode && binding.mode !== undefined) binding.mode = mode;
      if ([binding.field, `doc.${binding.field}`].includes(binding.token))
        binding.token = to.startsWith('doc.') ? to : `doc.${to}`;
      binding.field = to;
      if (node.block) Object.assign(node, { fieldKey: to, bindingMode: binding.mode ?? null,
        fieldToken: binding.token ?? (to.startsWith('doc.') ? to : `doc.${to}`) });
    }
    if (mode) {
      const modes = own(BLOCK_CONTRACTS, type)?.bindingModes;
      if (modes && !modes.includes(mode)) refuse('binding-type', path);
      const issue = bindingFinding({ ...node, type }, { type: '', fields: [field] }, path);
      if (issue) check([issue]);
    }
  }
  function visit(node, path, parentType = null) {
    if (Array.isArray(node)) node.forEach((item, i) => visit(item, `${path}[${i}]`));
    if (!isDataRecord(node)) return;
    const type = node.sourceType ?? node.type ?? parentType;
    for (const [key, child] of Object.entries(node)) {
      const at = `${path}.${key}`;
      if (node === doc && ['fields', 'schema'].includes(key)) continue;
      if (key === 'binding') bind(node, child, type, at);
      else if (key === 'boundFieldRefs') {
        if (!Array.isArray(child)) refuse('field-refs', at);
        const refs = child.map((name, i) => ref(name, `${at}[${i}]`).to);
        if (targets.size) node[key] = [...new Set(refs)].sort();
      } else if (key === 'boundFields') {
        if (!records(child)) refuse('surface-shape', at);
        const unique = new Map();
        child.forEach((entry, i) => {
          const { to, field, value, target } = ref(own(entry.field, 'name'), `${at}[${i}].field.name`);
          if (target) {
            Object.assign(entry.field, field, { name: to });
            entry.placeholder = value == null;
            if (value == null) delete entry.value;
            else entry.value = structuredClone(value);
          }
          unique.set(to, entry);
        });
        if (targets.size) node[key] = [...unique.keys()].sort().map(name => unique.get(name));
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
  rewrite(after.doc, after.surfaces, migrate(after.doc, op, plan), plan);
  return { ...after, plan: structuredClone(plan), inverse: { [INVERSE]: { before, after: copy(after) } } };
}

export const planFieldMigration = (doc, surfaces, op) => applyFieldMigration(doc, surfaces, op).plan;

function restore(before, after, live, path) {
  const json = JSON.stringify, saved = json(after);
  if (json(before) === saved) return live;
  if (json(live) === saved) return before;
  if (Array.isArray(after) && Array.isArray(live) && before?.length === after.length
    && after.every((item, i) => item?.id && item.id === live[i]?.id))
    return [...after.map((item, i) => restore(before[i], item, live[i], `${path}[${i}]`)), ...live.slice(after.length)];
  if (!isDataRecord(before) || !isDataRecord(after) || !isDataRecord(live))
    refuse('migration-conflict', path);
  return Object.fromEntries(Object.keys({ ...before, ...after, ...live }).map(key => [key,
    restore(own(before, key), own(after, key), own(live, key), `${path}.${key}`),
  ]).filter(([, value]) => value !== undefined));
}

export function undoFieldMigration(doc, surfaces, inverse) {
  const payload = inverse?.[INVERSE];
  if (!payload) refuse('migration-inverse', 'inverse');
  const result = copy(restore(payload.before, payload.after, state(doc, surfaces), 'state'));
  if (result.doc.schema !== undefined) check(validateFieldSchema(result.doc.schema));
  rewrite(result.doc, result.surfaces, new Map(), ledger());
  return result;
}
