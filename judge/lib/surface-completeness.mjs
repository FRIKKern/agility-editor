import { types } from 'node:util';
import { acceptsFieldValue, fieldPath, isFieldType } from '../../src/model/binding.js';
import { TIER1_SURFACE_IDS } from '../../src/model/surface-id.js';

/** @typedef {Readonly<{ code: string, path: string }>} Failure */
/** @typedef {Readonly<{ status: 'pass' | 'fail', failures: readonly Failure[] }>} Summary */
/** @typedef {Summary & { readonly surfaces: Readonly<Record<string, Summary>> }} Verdict */

const CTA = new Set(['action', 'button', 'link', 'cta']);
const MEDIA = new Set(['image', 'figure', 'media', 'video', 'audio', 'embed']);
const PLACEHOLDER = /^(?:[.\u2026]+|[-\u2013\u2014]+|\[?(?:todo|tbd|placeholder)\]?|\{\{.*\}\})$/iu;
const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);
const text = (value) => value.trim().replace(/\s+/gu, ' ');
const meaningful = (value) => visible(value) && !PLACEHOLDER.test(text(value)) ? text(value) : undefined;
const safeHref = (v) => acceptsFieldValue('url', v)
  && !/^\/\/|^(?:[?#]|mailto:|tel:)$|[\p{Cc}\p{Cf}\p{Cs}]|%(?![\da-f]{2})|%(?:[01][\da-f]|7f)/iu.test(v);
const canonical = (value) => JSON.stringify(typeof value === 'string' ? text(value) : value);

function record(value) {
  if (value === null || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const property = (value, key) => record(value) ? Object.getOwnPropertyDescriptor(value, key) : undefined;
const data = (entry) => entry?.enumerable && Object.hasOwn(entry, 'value') ? entry.value : undefined;
const own = (value, key) => data(property(value, key));
const atKey = (path, key) => `${path}[${JSON.stringify(key)}]`;
const array = (v) => !types.isProxy(v) && Array.isArray(v) && Object.getPrototypeOf(v) === Array.prototype;
const lengthOf = (v) => Object.getOwnPropertyDescriptor(v, 'length').value;
class InvalidData extends Error {}

/** Reject sparse lists before copying entries. */
function copy(value, path, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  const list = array(value);
  if ((!list && !record(value)) || ancestors.has(value) || ancestors.size >= 128) throw new InvalidData(path);
  const length = list ? lengthOf(value) : 0;
  if (length && (!Object.hasOwn(value, 0) || !Object.hasOwn(value, length - 1))) throw new InvalidData(path);
  const keys = Reflect.ownKeys(value);
  if (list && (keys.length !== length + 1 || keys.pop() !== 'length')) throw new InvalidData(path);
  if (keys.some((key, i) => typeof key !== 'string' || (list && key !== String(i)))) throw new InvalidData(path);
  ancestors.add(value);
  const read = (key) => copy(data(Object.getOwnPropertyDescriptor(value, key)), atKey(path, key), ancestors);
  const result = list ? keys.map(read)
    : Object.setPrototypeOf(Object.fromEntries(keys.sort().map((key) => [key, read(key)])), null);
  ancestors.delete(value);
  return result;
}

/** @returns {any} */
function snapshot(value, path, report) {
  try { if (record(value)) return copy(value, path); }
  catch (error) {
    if (!(error instanceof InvalidData)) throw error;
    path = error.message;
  }
  report('invalid-data', path);
}

function present(value) {
  if (typeof value === 'string') return meaningful(value) !== undefined;
  if (Array.isArray(value)) return value.some(present);
  if (record(value)) return present(value.text ?? value.content ?? value.blocks);
  return typeof value === 'boolean' || Number.isFinite(value);
}

function fieldInventory(rows, values, report) {
  const fields = new Map();
  if (!record(values)) report('invalid-data', 'doc.fields');
  if (!Array.isArray(rows)) report('invalid-field-schema', 'schema.fields');
  for (const row of Array.isArray(rows) ? rows : []) {
    const { name, type, required } = row ?? {};
    const parts = fieldPath(name);
    if (!record(row) || !parts || !isFieldType(type) || fields.has(name)) {
      report('invalid-field', 'schema.fields');
      continue;
    }
    const live = parts.reduce(own, values);
    if (![true, false, undefined].includes(required)) report('invalid-field', 'schema.fields');
    if (required && !(acceptsFieldValue(type, live) && (type === 'image' || present(live))))
      report('missing-required-value', atKey('doc.fields', name));
    fields.set(name, { required, live });
  }
  return fields;
}

function blocksOf(rows, base, report) {
  const blocks = new Map();
  function visit(rows, at) {
    if (!Array.isArray(rows)) return report('invalid-blocks', at);
    for (const [i, block] of rows.entries()) {
      const path = `${at}[${i}]`;
      if (!record(block) || !visible(block.id) || !visible(block.type)) {
        report('invalid-block', path);
        continue;
      }
      const { id, type, binding, slots: declared = {} } = block;
      if (!record(declared) || block.hidden === true || block.visible === false || block.placeholder === true) {
        report('empty-projection', path);
        continue;
      }
      const { items = block.items, ...members } = declared;
      if (items !== undefined && (!Array.isArray(items) || (block.items !== undefined && 'items' in declared)))
        report('structural-slot', `${path}.items`);
      else if (items?.length) visit(items, `${path}.items`);
      if (type === 'section' && block.blocks !== undefined) visit(block.blocks, `${path}.blocks`);
      const slots = new Map(Object.entries(members));
      if (type === 'section' && !slots.size && binding === undefined) continue;
      const semantic = CTA.has(type) ? 'action' : MEDIA.has(type) ? 'media' : null;
      const primary = semantic ?? (['hero', 'heading'].includes(type) ? 'title' : 'body');
      if (!slots.has(primary) && (semantic || (!slots.size && !items?.length && type !== 'divider')))
        slots.set(primary, block);
      if (binding !== undefined && slots.get(primary) !== block) report('invalid-binding', path);
      if (blocks.has(id)) report('duplicate-block', path);
      else blocks.set(id, { kind: semantic ?? type, slots, path });
    }
  }
  visit(rows, `${base}.blocks`);
  if (!blocks.size) report('empty-projection', base);
  return blocks;
}

function describe(raw, name, fields, path, report, surface) {
  const slot = record(raw) ? raw : { value: raw };
  const { binding, href, fallback } = slot;
  const field = own(binding, 'field'), spec = fields.get(field);
  if (!spec && (binding !== undefined || slot.required === true)) report('unbound-required-slot', path);
  const observed = slot.value ?? href ?? slot.heading ?? slot.text ?? slot.content ?? fallback;
  const value = surface ? observed : spec?.live ?? own(binding, 'fallback') ?? observed;
  const link = surface ? href : spec ? own(value, 'href') ?? value : href ?? value;
  const native = slot.alt ?? own(slot.child, 'alt') ?? (!surface && own(value, 'alt'));
  const alt = (surface !== 'tui' && meaningful(native)) || meaningful(fallback);
  if (slot.placeholder === true || (name !== 'action' && name !== 'media' && !present(value)))
    report('empty-projection', path);
  if (name === 'action' && !safeHref(link)) report('missing-cta-href', path);
  if (!surface && name === 'media' && slot.decorative !== true && !alt) report('missing-alt', path);
  return { field, value: canonical(value), link, alt, label: meaningful(slot.label ?? slot.text) };
}

function inspect(root, path, fields, report, surface = null, source = new Map()) {
  const blocks = root ? blocksOf(root.blocks, path, report) : new Map();
  const covered = new Set();
  for (const [id, row] of blocks) {
    const expected = source.get(id);
    if (surface && expected?.kind !== row.kind) report('semantic-mismatch', row.path);
    for (const name of new Set([...row.slots.keys(), ...(expected?.slots.keys() ?? [])])) {
      const at = atKey(`${row.path}.slots`, name), original = expected?.slots.get(name);
      const actual = row.slots.has(name) && describe(row.slots.get(name), name, fields, at, report, surface);
      const fail = (code) => report(code, at);
      if (!surface) {
        row.slots.set(name, actual);
        if (fields.has(actual.field)) covered.add(actual.field);
      }
      if (!original) continue;
      if (original.field !== undefined) {
        if (actual?.field !== original.field) fail('unbound-required-slot');
        else if (original.value !== actual.value) fail('field-value-mismatch');
        else covered.add(actual.field);
      }
      if (name === 'media' && original.alt && actual?.alt !== original.alt)
        fail(actual?.alt ? 'alt-mismatch' : 'missing-alt');
      if (name === 'action') {
        if (!actual) fail('missing-cta');
        if (safeHref(actual?.link) && actual.link !== original.link) fail('cta-href-mismatch');
        if (actual && original.label && original.label !== actual.label) fail('content-mismatch');
      }
      if (name !== 'action' && name !== 'media' && original.value !== actual?.value && !original.field)
        fail('content-mismatch');
    }
  }
  for (const [id, row] of source) if (!blocks.has(id))
    report(row.slots.has('action') ? 'missing-cta' : 'missing-block', atKey(`${path}.blocks`, id));
  for (const [field, { required }] of fields) if (required && !covered.has(field))
    report('missing-required-field', atKey(`${path}.fields`, field));
  return blocks;
}

/** @param {Failure[]} failures @returns {Summary} */
function summarize(failures) {
  const key = ({ path, code }) => `${path}\0${code}`;
  failures.sort((a, b) => key(a) < key(b) ? -1 : Number(key(a) > key(b)));
  return Object.freeze({ status: failures.length ? 'fail' : 'pass', failures: Object.freeze(failures) });
}

/**
 * Grade {source: {blocks}, doc: {fields}, schema, surfaces: {web, email, tui}}.
 * TUI captures supply observed media fallback text.
 * @param {unknown} input @param {{schema?: object}} [options] @returns {Verdict}
 */
export function judgeSurfaceCompleteness(input, options = {}) {
  /** @type {Failure[]} */ const failures = [];
  const report = (code, path) => failures.push(Object.freeze({ code, path }));
  const settings = snapshot(options, 'options', report);
  const schema = settings?.schema ?? snapshot(own(input, 'schema'), 'schema', report);
  const fields = fieldInventory(schema?.fields, snapshot(own(input, 'doc'), 'doc', report)?.fields, report);
  const source = inspect(snapshot(own(input, 'source'), 'source', report), 'source', fields, report);
  const map = own(input, 'surfaces');
  const shared = failures.slice();
  const surfaces = Object.fromEntries(TIER1_SURFACE_IDS.map((surface) => {
    const path = `surfaces.${surface}`, start = failures.length;
    const entry = property(map, surface), mail = surface === 'email' ? property(map, 'mail') : null;
    if (entry && mail) report('surface-alias-conflict', path);
    else inspect(snapshot(data(entry ?? mail), path, report), path, fields, report, surface, source);
    return [surface, summarize([...shared, ...failures.slice(start)])];
  }));
  return Object.freeze({ ...summarize(failures), surfaces: Object.freeze(surfaces) });
}

/** @type {typeof judgeSurfaceCompleteness} */
export function assertTier1SurfaceReady(input, options) {
  const verdict = judgeSurfaceCompleteness(input, options);
  if (verdict.status === 'fail') throw Object.assign(new Error('Incomplete surfaces'),
    { code: 'tier1-surface-incomplete', verdict });
  return verdict;
}

/** @param {Verdict} verdict */
export function formatCompletenessMatrix(verdict) {
  const rows = ['Surface | Status | Failures'];
  for (const id of TIER1_SURFACE_IDS) {
    const row = own(own(verdict, 'surfaces'), id), list = own(row, 'failures');
    const status = own(row, 'status') === 'pass' ? 'PASS' : 'FAIL';
    rows.push(`${id.padEnd(7)} | ${status}   | ${array(list) ? lengthOf(list) : 0}`);
  }
  return rows.join('\n');
}
