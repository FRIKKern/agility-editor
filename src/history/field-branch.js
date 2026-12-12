import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId } from '../model/surface-id.js';

/** @typedef {import('../model/binding.js').DocSchema} Schema */
/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {{ rev: number, doc: Record<string, unknown>, schema: Schema,
 *   surfaces: Partial<Record<Surface, import('../model/binding.js').BindingSection>> }} State */
/** @typedef {{ op: 'bind-field' | 'unbind-field', id: string, surface: Surface }} BindingEdit */
/** @typedef {{ op: 'set-doc-field', field: string, value: unknown } | BindingEdit} Edit */
/** @typedef {Readonly<{ name: string, baseRev: number, base: State, state: State,
 *   surface: Surface, edits: readonly Edit[] }>} Branch */
/** @typedef {{ ok: true, state: State } | { ok: false, code: string, path: string,
 *   conflicts?: readonly (readonly string[])[] }} MergeResult */

const STRUCTURAL = new Set(['blocks', 'cells', 'child', 'children', 'items', 'layout', 'rows', 'slots']);
const BINDING_KEYS = ['field', 'mode', 'fallback'];
const plain = (value) => !Array.isArray(value) && isDataRecord(value);
const own = (value, key) => value == null ? undefined : Object.getOwnPropertyDescriptor(value, key)?.value;
const named = (value) => typeof value === 'string' && value.length > 0 && value.trim() === value;
const revision = (value) => Number.isSafeInteger(value) && value >= 0;

class BranchError extends TypeError {
  constructor(code, path) {
    super(`${path}: ${code}`);
    this.code = code;
    this.path = path;
    Object.freeze(this);
  }
}

/** @returns {never} */
const refuse = (code, path) => { throw new BranchError(code, path); };

/** Bound array work by own keys. @returns {any} */
function copy(value, path, active = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value))
    return value;
  const list = Array.isArray(value);
  if (active.has(value) || !(list ? Object.getPrototypeOf(value) === Array.prototype : plain(value)))
    refuse('branch-data', path);
  const keys = Reflect.ownKeys(value);
  if (list && (keys.pop() !== 'length' || keys.length !== own(value, 'length'))) refuse('branch-data', path);
  if (keys.some((key) => typeof key !== 'string')) refuse('branch-data', path);
  if (!list) keys.sort();
  active.add(value);
  const entries = keys.map((key, index) => {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if ((list && key !== String(index)) || !slot?.enumerable || !Object.hasOwn(slot, 'value'))
      refuse('branch-data', path);
    return [key, copy(slot.value, `${path}.${String(key)}`, active)];
  });
  active.delete(value);
  return list ? entries.map(([, item]) => item) : Object.fromEntries(entries);
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function equal(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) =>
    Object.hasOwn(b, key) && equal(own(a, key), own(b, key)));
}

const surfaceId = (value, path) => isTier1Surface(value) ? normalizeSurfaceId(value) : refuse('branch-surface', path);

const readField = (data, parts) => parts.reduce((parent, key) => plain(parent) ? own(parent, key) : undefined, data);
function write(record, key, value) {
  Object.defineProperty(record, key, { value, enumerable: true, configurable: true, writable: true });
}

function checkBinding(block, binding, schema, path) {
  if (!plain(binding)) refuse('binding-path', path);
  const field = own(binding, 'field'), mode = own(binding, 'mode'), fallback = own(binding, 'fallback');
  const issue = bindingFinding({ id: block.id, type: block.type, binding: { field, mode, fallback } }, schema, path);
  if (issue) refuse(issue.code, issue.path);
}

/** @param {unknown} input @param {string} path @returns {State} */
function readState(input, path) {
  const data = copy(input, path);
  if (!plain(data) || !revision(own(data, 'rev'))) refuse('branch-revision', `${path}.rev`);
  const doc = own(data, 'doc'), schema = own(data, 'schema'), surfaces = own(data, 'surfaces');
  if (!plain(doc) || !plain(surfaces)) refuse('branch-state', path);
  if (!plain(schema) || !fieldPath(own(schema, 'type')) || !Array.isArray(own(schema, 'fields')))
    refuse('field-schema', `${path}.schema`);
  const at = `${path}.schema.fields`, names = new Set();
  for (const field of own(schema, 'fields')) {
    if (!plain(field)) refuse('field-schema', at);
    const name = own(field, 'name'), type = own(field, 'type'), parts = fieldPath(name);
    if (!parts || !isFieldType(type) || typeof own(field, 'title') !== 'string' || names.has(name))
      refuse('field-schema', at);
    names.add(name);
    const value = readField(doc, parts);
    if (value != null && !acceptsFieldValue(type, value)) refuse('field-value', `${path}.doc.${name}`);
  }
  const prefixes = [...names].map((name) => `${name}.`).sort();
  if (prefixes.some((prefix, i) => prefixes[i + 1]?.startsWith(prefix))) refuse('field-schema', at);
  if (Object.hasOwn(surfaces, 'mail') && Object.hasOwn(surfaces, 'email'))
    refuse('surface-alias', `${path}.surfaces.email`);
  const normalized = Object.entries(surfaces).map(([key, section]) => {
    const at = `${path}.surfaces.${key}`, surface = surfaceId(key, at);
    if (!plain(section) || !Array.isArray(own(section, 'blocks'))) refuse('branch-state', at);
    const ids = new Set();
    for (const block of own(section, 'blocks')) {
      const id = own(block, 'id');
      if (!plain(block) || !named(id) || !named(own(block, 'type')) || ids.has(id)) refuse('branch-block', at);
      ids.add(id);
      if (Object.hasOwn(block, 'binding')) checkBinding(block, own(block, 'binding'), schema, at);
    }
    return [surface, section];
  });
  return { ...data, surfaces: Object.fromEntries(normalized) };
}

/** @returns {Edit} */
function readEdit(input, fallback) {
  const path = 'edits';
  if (!plain(input)) refuse('branch-edit', path);
  const op = own(input, 'op');
  const keys = op === 'set-doc-field' ? ['op', 'field', 'value'] : ['op', 'id', 'surface'];
  if (op === 'bind-field') keys.push(...BINDING_KEYS);
  if (Object.keys(input).some((key) => !keys.includes(key))) refuse('branch-edit', path);
  const field = own(input, 'field');
  if (op === 'set-doc-field' || op === 'bind-field') {
    const parts = fieldPath(field);
    if (!parts) refuse('binding-path', path);
    if (parts.some((key) => STRUCTURAL.has(key))) refuse('field-structural', path);
  }
  if (op === 'set-doc-field') return { op, field, value: own(input, 'value') };
  if (op !== 'bind-field' && op !== 'unbind-field') refuse('branch-edit', path);
  const id = own(input, 'id'), surface = surfaceId(Object.hasOwn(input, 'surface') ? input.surface : fallback, path);
  if (!named(id)) refuse('branch-block', path);
  return { ...input, op, id, surface };
}

function option(input, key, fallback) {
  const options = copy(input, 'options');
  if (!plain(options)) refuse('branch-options', 'options');
  return Object.hasOwn(options, key) ? own(options, key) : fallback;
}

/** @param {{ surface?: import('../model/surface-id.js').SurfaceIdInput }} [options] @returns {Branch}
 */
export function createFieldBranch(baseState, name, options = {}) {
  if (!named(name)) refuse('branch-name', 'name');
  const base = readState(baseState, 'base'), surface = surfaceId(option(options, 'surface', 'web'), 'options.surface');
  return freeze({ name, baseRev: base.rev, base, state: base, surface, edits: [] });
}

/** Stage set-doc-field, bind-field or unbind-field. @returns {Branch} */
export function stageBranchEdits(branch, edits) {
  const prior = copy(branch, 'branch'), batch = copy(edits, 'edits');
  if (!plain(prior) || !named(own(prior, 'name')) || !Array.isArray(own(prior, 'edits')) || !Array.isArray(batch))
    refuse('branch-edit', 'edits');
  const base = readState(own(prior, 'base'), 'base'), surface = surfaceId(own(prior, 'surface'), 'branch.surface');
  if (own(prior, 'baseRev') !== base.rev) refuse('branch-revision', 'branch.baseRev');
  const state = copy(base, 'state');
  const staged = [...prior.edits, ...batch].map((edit) => readEdit(edit, surface));
  for (const edit of staged) apply(state, edit, 'edits');
  return freeze({ name: prior.name, baseRev: base.rev, base, state, surface, edits: staged });
}

/** Merge disjoint or convergent changes. @param {{ rev?: number }} [options]
 * @returns {Readonly<MergeResult>}
 */
export function mergeFieldBranch(currentMain, branch, options = {}) {
  try {
    const { base, state: draft, edits } = stageBranchEdits(branch, []), state = readState(currentMain, 'main');
    const rev = option(options, 'rev', state.rev + 1);
    if (!revision(rev) || rev <= state.rev || state.rev < base.rev
      || (state.rev === base.rev && !equal(state, base))) refuse('branch-revision', 'main.rev');
    const targets = new Map(edits.map((edit) => [edit.op === 'set-doc-field' ? `doc.${edit.field}`
      : `surfaces.${edit.surface}.${edit.id}`, edit]));
    const conflicts = [], pending = [];
    for (const key of [...targets.keys()].sort()) {
      const edit = targets.get(key);
      const parts = edit.op === 'set-doc-field' ? fieldPath(edit.field) : null;
      const slot = (point) => {
        if (parts) return readField(point.doc, parts);
        const block = blockFor(point, /** @type {BindingEdit} */ (edit));
        return block && [block.type, own(block, 'binding')];
      };
      const before = slot(base), after = slot(draft), current = slot(state);
      if (equal(before, after) || equal(current, after)) continue;
      if (equal(before, current)) pending.push(edit);
      else conflicts.push(edit.op === 'set-doc-field' ? ['doc', ...parts]
        : ['surfaces', edit.surface, 'blocks', edit.id, 'binding']);
    }
    if (conflicts.length) return freeze({ ok: false, code: 'branch-conflict', path: 'main', conflicts });
    for (const edit of pending) apply(state, edit, 'main');
    state.rev = rev;
    return freeze({ ok: true, state });
  } catch (error) {
    if (!(error instanceof BranchError)) throw error;
    return freeze({ ok: false, code: error.code, path: error.path });
  }
}

/** @param {State} state */
function blockFor(state, { surface, id }) {
  return own(own(state.surfaces, surface), 'blocks')?.find((entry) => entry.id === id);
}

/** @param {State} state @param {Edit} edit */
function apply(state, edit, path) {
  if (edit.op === 'set-doc-field') {
    const declared = state.schema.fields.find(({ name }) => name === edit.field);
    if (!declared) refuse('binding-field', path);
    if (!acceptsFieldValue(declared.type, edit.value)) refuse('field-value', path);
    let target = state.doc;
    const parts = fieldPath(edit.field), leaf = parts.pop();
    for (const segment of parts) {
      if (!Object.hasOwn(target, segment)) write(target, segment, {});
      const child = own(target, segment);
      if (!plain(child)) refuse('binding-path', path);
      target = child;
    }
    write(target, leaf, edit.value);
  } else {
    const block = blockFor(state, edit);
    if (!block) refuse('branch-block', path);
    if (edit.op === 'unbind-field') delete block.binding;
    else {
      const binding = Object.fromEntries(BINDING_KEYS.filter((key) => Object.hasOwn(edit, key))
        .map((key) => [key, own(edit, key)]));
      checkBinding(block, binding, state.schema, path);
      write(block, 'binding', binding);
    }
  }
}
