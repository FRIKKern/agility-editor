import {
  acceptsFieldValue, bindingFinding, fieldPath, isFieldType, projectBlock, resolveBlockValue,
} from '../model/binding.js';

/** @typedef {import('../model/binding.js').FieldSchema & {
 * key?: string, default?: unknown, constraints?: Record<string, number> }} DynamicField */
/** @typedef {{blockId: string, from: string | null, to: string | null, value?: unknown}} Decision */
/** @typedef {{renames?: Record<string, string>, ledger?: Decision[]}} Options */

const textType = (type) => type === 'string' || type === 'text';
const plain = (value) => value !== null && typeof value === 'object'
  && [null, Object.prototype].includes(Object.getPrototypeOf(value));
const ordered = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

function fingerprint(root) {
  const active = new Set();
  function check(value) {
    if (value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value)) return;
    const list = Array.isArray(value);
    if (active.has(value) || !(list ? Object.getPrototypeOf(value) === Array.prototype : plain(value)))
      fail('data', 'invalid JSON');
    active.add(value);
    const keys = Reflect.ownKeys(value);
    if (list && (keys.pop() !== 'length' || keys.length !== value.length)) fail('data', 'invalid list');
    for (const [i, key] of keys.entries()) {
      const slot = Object.getOwnPropertyDescriptor(value, key);
      if (!slot.enumerable || !Object.hasOwn(slot, 'value') || typeof key !== 'string'
        || (list && String(i) !== key)) fail('data', 'invalid slot');
      check(slot.value);
    }
    active.delete(value);
  }
  check(root);
  return JSON.stringify(root);
}

function validBounds(type, bounds) {
  if (!plain(bounds)) return false;
  return Object.entries(bounds).every(([key, n]) => {
    if (type === 'number') return ['min', 'max'].includes(key) && Number.isFinite(n);
    return (textType(type) || type === 'url') && ['minLength', 'maxLength'].includes(key)
      && Number.isSafeInteger(n) && n >= 0;
  }) && (bounds.min ?? -Infinity) <= (bounds.max ?? Infinity)
    && (bounds.minLength ?? 0) <= (bounds.maxLength ?? Infinity);
}

function accepts({ type, constraints }, value) {
  if (!acceptsFieldValue(type, value)) return false;
  const { min, max, minLength, maxLength } = constraints ?? {};
  if (type === 'number') return value >= (min ?? -Infinity) && value <= (max ?? Infinity);
  return typeof value !== 'string' || value.length >= (minLength ?? 0) && value.length <= (maxLength ?? Infinity);
}

/** @param {any} schema @returns {import('../model/types.js').Finding[]} */
export function validateFieldSchema(schema) {
  try {
    fingerprint(schema);
  } catch {
    return [{ code: 'schema-data', path: '', message: 'invalid JSON' }];
  }
  if (!plain(schema) || !fieldPath(schema.type) || !Array.isArray(schema.fields))
    return [{ code: 'field-schema', path: '', message: 'invalid schema' }];
  const findings = [], names = new Set(), keys = new Set();
  for (const [index, field] of schema.fields.entries()) {
    const add = (code, slot, message) => findings.push({ code, path: `fields[${index}]${slot}`, message });
    if (!plain(field)) { add('field', '', 'invalid'); continue; }
    const { name, type, title, required, constraints } = field;
    const key = Object.hasOwn(field, 'key') ? field.key : name;
    if (!fieldPath(name) || names.has(name)) add('field-name', '.name', 'invalid field name');
    if (!fieldPath(key) || keys.has(key)) add('field-key', '.key', 'invalid field key');
    names.add(name);
    keys.add(key);
    if (!isFieldType(type)) add('field-type', '.type', 'unsupported');
    if (typeof title !== 'string') add('field-title', '.title', 'invalid title');
    if (required !== undefined && typeof required !== 'boolean') add('field-required', '.required', 'expected boolean');
    if (constraints !== undefined && !validBounds(type, constraints))
      add('field-constraints', '.constraints', 'invalid bounds');
    else if (Object.hasOwn(field, 'default') && !accepts(field, field.default))
      add('field-default', '.default', 'invalid default');
  }
  for (const name of names) {
    const parts = fieldPath(name);
    if (parts?.slice(1).some((_, i) => names.has(parts.slice(0, i + 1).join('.'))))
      findings.push({ code: 'field-overlap', path: 'fields', message: `overlapping path ${name}` });
  }
  return findings;
}

function tighter(from, to) {
  const a = from.constraints ?? {}, b = to.constraints ?? {};
  return (to.required && !from.required) || (b.min ?? -Infinity) > (a.min ?? -Infinity)
    || (b.max ?? Infinity) < (a.max ?? Infinity) || (b.minLength ?? 0) > (a.minLength ?? 0)
    || (b.maxLength ?? Infinity) < (a.maxLength ?? Infinity);
}

function indexBlocks(blocks) {
  fingerprint(blocks);
  const index = new Map();
  function walk(blocks) {
    if (!Array.isArray(blocks)) fail('blocks', 'invalid blocks');
    for (const block of blocks) {
      const { id, type } = block ?? {};
      if (!plain(block) || typeof id !== 'string' || !id || typeof type !== 'string')
        fail('block', 'invalid block');
      if (index.has(id)) fail('block-id', 'duplicate id');
      index.set(id, block);
      if (Object.hasOwn(block, 'blocks')) walk(block.blocks);
    }
  }
  walk(blocks);
  return index;
}

/** @param {import('../model/binding.js').BindingBlock} block */
function inlineValue({ binding, ...block }, { type }) {
  if (type === 'image') return block.content ?? (block.alt === undefined ? block.src : {
    src: block.src, alt: block.alt,
  });
  const value = type === 'url' ? block.href : type === 'portableDoc' ? block.content : undefined;
  return value ?? resolveBlockValue(block, {}) ?? binding?.fallback;
}

function retarget(block, from, to, schema, decision) {
  if (!to) return;
  const { type, name } = to;
  const changed = from.type !== type, rich = textType(from.type) && type === 'portableDoc';
  const replace = decision && Object.hasOwn(decision, 'value');
  if (changed && !replace && !rich && !(textType(type) && (textType(from.type) || from.type === 'url'))) return;
  const binding = { ...block.binding, field: name };
  if (changed && (binding.mode || rich))
    binding.mode = { portableDoc: 'rich', image: 'media', url: 'link', number: 'value', boolean: 'value' }[type]
      ?? 'text';
  const next = { ...block, binding };
  if (bindingFinding(next, schema, 'binding')) return;
  let value = replace ? decision.value : inlineValue(block, from);
  if (rich && !replace && typeof value === 'string') value = { blocks: [{ type: 'text', text: value }] };
  if ((replace || value !== undefined) && (decision || changed || tighter(from, to))
    && !accepts(to, value)) return;
  if ((rich || replace) && value !== undefined) {
    const doc = fieldPath(name).reduceRight((child, key) => ({ [key]: child }), value);
    return projectBlock(next, doc);
  }
  return !changed && from.name === name ? block : next;
}

function inspect(before, after, docBlocks, { renames = {}, ledger = undefined }) {
  for (const schema of [before, after]) {
    const [error] = validateFieldSchema(schema);
    if (error) fail(error.code, error.message);
  }
  const prior = new Map(before.fields.map((f) => [f.name, f]));
  const next = new Map(after.fields.map((f) => [f.name, f]));
  const renamed = new Set();
  if (!plain(renames)) fail('rename', 'invalid map');
  fingerprint(renames);
  const names = new Map(Object.entries(renames));
  for (const [from, to] of names) {
    if (!prior.has(from) || !next.has(to) || next.has(from) || prior.has(to) || renamed.has(to))
      fail('rename', 'invalid pair');
    renamed.add(to);
  }
  const changes = [], impacts = [], affected = new Map();
  for (const [name, from] of prior) {
    const to = next.get(names.get(name) ?? name);
    const kinds = [];
    if (!to) kinds.push('removed');
    else {
      if (name !== to.name) kinds.push('renamed');
      if (from.type !== to.type) kinds.push('type-changed');
      if (tighter(from, to)) kinds.push('constraint-tightened');
    }
    for (const kind of kinds) changes.push({ kind, field: name, to: to?.name ?? null });
    if (kinds.length) affected.set(name, { to, kinds });
  }
  for (const name of next.keys()) {
    if (!prior.has(name) && !renamed.has(name)) changes.push({ kind: 'added', field: name, to: name });
  }
  if (ledger !== undefined && !Array.isArray(ledger)) fail('ledger', 'invalid ledger');
  const decisions = new Map((ledger ?? []).map((entry) => [entry?.blockId, entry]));
  if (ledger && decisions.size !== ledger.length) fail('ledger', 'duplicate entry');
  const edits = new Map();
  for (const [blockId, block] of indexBlocks(docBlocks)) {
    const error = bindingFinding(block, before, 'binding');
    if (error) fail(error.code, error.message);
    const from = block.binding?.field ?? null, change = affected.get(from);
    const decision = decisions.get(blockId);
    if (!change && !decision) continue;
    const to = decision ? decision.to : change.to?.name ?? null;
    const field = next.get(to);
    let edit;
    if (decision) {
      decisions.delete(blockId);
      if (decision.from !== from) fail('ledger', `wrong source for ${blockId}`);
      const replacement = Object.hasOwn(decision, 'value');
      if (from === null && field && !prior.has(to) && !renamed.has(to) && !replacement
        && Object.hasOwn(field, 'default')) {
        const bound = { ...block, binding: { field: to } };
        if (!bindingFinding(bound, after, 'binding')) edit = bound;
      } else if (change && to === null && !replacement) {
        const { binding, ...local } = projectBlock(block, {});
        edit = local;
      } else if (change) edit = retarget(block, prior.get(from), field, after, decision);
      if (!edit) fail('ledger', `invalid decision on ${blockId}`);
    } else edit = retarget(block, prior.get(from), field, after);
    if (edit && edit !== block) edits.set(blockId, edit);
    const status = edit ? (to === null ? 'unbound' : 'retained') : 'needs-decision';
    impacts.push({ blockId, from, to, kinds: change?.kinds ?? ['added'], status });
  }
  if (decisions.size) fail('ledger', 'unknown block');
  changes.sort((a, b) => ordered(a.field, b.field) || ordered(a.kind, b.kind));
  impacts.sort((a, b) => ordered(a.blockId, b.blockId));
  const orphan = ledger && impacts.find((r) => r.status === 'needs-decision');
  if (orphan) fail('orphan-binding', `decision needed on ${orphan.blockId}`);
  return { changes, impacts, edits };
}

export function diffFieldSchemas(before, after, docBlocks, renames = {}) {
  const { changes, impacts } = inspect(before, after, docBlocks, { renames });
  return { changes, impacts };
}

/** Use null for unbound. @param {Options} [opts] */
export function planSchemaMigration(before, after, docBlocks, opts = {}) {
  fingerprint(opts);
  const { changes, impacts } = inspect(before, after, docBlocks, { ledger: [], ...opts });
  return { source: fingerprint([before, docBlocks]), ...structuredClone({ after, opts, changes, impacts }) };
}

/** @param {ReturnType<typeof planSchemaMigration>} plan */
export function applySchemaMigration(schema, docBlocks, plan) {
  if (plan?.source !== fingerprint([schema, docBlocks])) fail('stale-plan', 'stale inputs');
  const { after, opts } = plan;
  fingerprint(opts);
  const { edits } = inspect(schema, after, docBlocks, { ledger: [], ...opts });
  const rewrite = (blocks) => blocks.map((block) => {
    const next = edits.get(block.id) ?? block;
    return block.blocks ? { ...next, blocks: rewrite(block.blocks) } : next;
  });
  return { schema: structuredClone(after), docBlocks: edits.size ? rewrite(docBlocks) : docBlocks };
}

/** @param {DynamicField} field */
export function createFieldFromBlock(schema, docBlocks, blockId, field) {
  fingerprint(field);
  const block = indexBlocks(docBlocks).get(blockId);
  if (!block || block.binding) fail('create-field', 'block must be unbound');
  const entry = { ...field, default: inlineValue(block, field) };
  return planSchemaMigration(schema, { ...schema, fields: [...schema.fields, entry] }, docBlocks,
    { ledger: [{ blockId, from: null, to: field.name }] });
}
