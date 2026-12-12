import { isDeepStrictEqual, types } from 'node:util';
import { acceptsFieldValue, bindingFinding, fieldPath, resolveBlockValue } from '../../src/model/binding.js';

const SURFACES = ['web', 'email', 'tui'];
const MODES = new Map([['string', 'text'], ['text', 'text'], ['portableDoc', 'rich'], ['image', 'media'],
  ['url', 'link'], ['boolean', 'value'], ['number', 'value']]);
const SLOT_MODES = new Map([['title', ['text']], ['body', ['text', 'rich', 'value']], ['media', ['media']],
  ['caption', ['text']], ['action', ['link']], ['badge', ['text', 'value']], ['items', []]]);
const MEDIA = new Set(['image', 'figure', 'media', 'video', 'audio', 'embed']);
const CTA = new Set(['action', 'link', 'button', 'cta']);
const EMPTY = Object.freeze(Object.create(null));
const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);

function record(value) {
  if (value === null || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const property = (value, key) => record(value) ? Object.getOwnPropertyDescriptor(value, key) : undefined;
const data = (entry) => entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
const own = (value, key) => data(property(value, key));
class InvalidData extends Error {}

// Detach evidence without invoking getters.
/** @returns {any} */
function copy(value, path, ancestors = new Set()) {
  if (value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value)) return value;
  const list = !types.isProxy(value) && Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype;
  if ((!list && !record(value)) || ancestors.has(value)) throw new InvalidData(path);
  const keys = Reflect.ownKeys(value);
  const length = list ? data(Object.getOwnPropertyDescriptor(value, 'length')) : 0;
  if (list && keys.length !== length + 1) throw new InvalidData(path);
  function read(key) {
    const at = `${path}.${String(key)}`;
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key === 'symbol' || !entry?.enumerable || !Object.hasOwn(entry, 'value')) throw new InvalidData(at);
    return copy(entry.value, at, ancestors);
  }
  ancestors.add(value);
  const result = list ? Array.from({ length }, (_, i) => read(i))
    : Object.setPrototypeOf(Object.fromEntries(keys.map((key) => [key, read(key)])), null);
  ancestors.delete(value);
  return result;
}

function snapshot(value, path, report) {
  try {
    if (record(value)) return copy(value, path);
  } catch (error) {
    if (error instanceof InvalidData) path = error.message;
  }
  report('invalid-evidence', path);
}

function indexFields(schema, doc, report) {
  const fields = new Map();
  if (!Array.isArray(schema?.fields)) {
    report('invalid-schema', 'schema.fields');
    return fields;
  }
  for (const [i, row] of schema.fields.entries()) {
    const path = `schema.fields[${i}]`;
    const { name, type, required } = record(row) ? row : EMPTY;
    const parts = fieldPath(name);
    const mode = MODES.get(type);
    if (!parts || !mode) report('invalid-field', path);
    else if (fields.has(name)) report('duplicate-field', path);
    else {
      const live = parts.reduce(own, doc);
      if (live == null ? required === true : !acceptsFieldValue(type, live)) report('binding-value', path);
      fields.set(name, { mode, live, row });
    }
  }
  return fields;
}

function indexBlocks(root, path, report, authored) {
  const blocks = new Map();
  function visit(rows, base) {
    if (!Array.isArray(rows) || !rows.length) return report('invalid-blocks', base);
    for (const [index, block] of rows.entries()) {
      const at = `${base}[${index}]`;
      if (!record(block) || !visible(block.id) || (authored && !visible(block.type))) report('invalid-block', at);
      else if (authored && block.type === 'section' && block.binding === undefined && block.slots === undefined) {
        visit(block.blocks, at);
      } else if (!authored && (block.hidden === true || block.visible === false)) report('missing-block', at);
      else if (blocks.has(block.id)) report('duplicate-block', at);
      else {
        blocks.set(block.id, { block, at });
        const items = block.type === 'section' ? block.blocks : own(block.slots, 'items') ?? block.items;
        if (authored && Array.isArray(items)) visit(items, at);
      }
    }
  }
  visit(root?.blocks, path);
  return blocks;
}

function slotsOf(block, at, report) {
  if (record(block.slots)) return block.slots;
  if (block.slots !== undefined) report('invalid-slots', at);
  return EMPTY;
}

const slotAt = (at, name) => `${at}.slots[${JSON.stringify(name)}]`;

function requirements({ block, at }, fields, report) {
  const { type, binding, href: blockHref } = block;
  const slots = slotsOf(block, at, report);
  const names = new Set(Object.keys(slots).sort());
  for (const name of SLOT_MODES.keys()) if (block[name] !== undefined) {
    if (Object.hasOwn(slots, name)) report('duplicate-slot', slotAt(at, name));
    names.add(name);
  }
  const legacy = MEDIA.has(type) || own(binding, 'mode') === 'media' ? 'media'
    : CTA.has(type) || own(binding, 'mode') === 'link' ? 'action'
      : type === 'heading' || type === 'hero' ? 'title' : type === 'badge' ? 'badge' : 'body';
  if (binding !== undefined) names.add(legacy);
  if (CTA.has(type) || blockHref !== undefined) names.add('action');
  if (MEDIA.has(type) || block.alt !== undefined) names.add('media');
  return new Map(Array.from(names, (name) => {
    const authored = slots[name] ?? block[name];
    const slot = record(authored) ? authored : EMPTY;
    const path = slotAt(at, name);
    const outer = name === legacy ? block.binding : undefined;
    const inner = slot.binding;
    const binding = outer === undefined ? inner : outer;
    const field = own(binding, 'field'), declared = own(binding, 'mode'), backup = own(binding, 'fallback');
    const { mode, live, row } = fields.get(field) ?? EMPTY;
    const literal = outer === undefined
      ? slot.value ?? (name === 'action' ? slot.href : undefined) ?? slot.text ?? slot.content ?? slot.href ?? slot.src
      : (name === 'action' ? slot.href ?? blockHref : undefined) ?? resolveBlockValue(block, undefined);
    const value = live ?? backup ?? literal;
    if (binding !== undefined) {
      if (outer !== undefined && inner !== undefined) report('duplicate-binding', path);
      if (!fieldPath(field)) report('invalid-binding', path);
      else if (!mode) report('orphan-field', path);
      else if (SLOT_MODES.get(name)?.includes(mode) === false || (declared !== undefined && declared !== mode)
        || (outer !== undefined && bindingFinding(block, { type, fields: [row] }, path)?.code === 'binding-type'))
        report('binding-type', path);
      if (backup !== undefined && typeof backup !== 'string') report('binding-fallback', path);
      if (value == null) report('binding-value', path);
    }
    const href = name === 'action' ? own(value, 'href') ?? value ?? authored ?? blockHref ?? block.content : undefined;
    if (name === 'action' && !acceptsFieldValue('url', href)) report('missing-cta-link', path);
    const media = name === 'media' && (slot.decorative ?? block.decorative) !== true;
    const alt = media ? own(value, 'alt') ?? slot.alt ?? slot.fallback ?? block.alt
      ?? own(block.child ?? block.content, 'alt') : undefined;
    if (media && !visible(alt)) report('missing-alt', path);
    return [name, { field, mode, value, href, alt }];
  }));
}

function checkBlock({ block, at }, expected, fields, surface, report) {
  const slots = slotsOf(block, at, report);
  if (block.binding !== undefined) report('unexpected-binding', at);
  for (const name of new Set([...expected.keys(), ...Object.keys(slots).sort()])) {
    const { field, mode, value, href, alt } = expected.get(name) ?? EMPTY;
    const path = slotAt(at, name);
    const slot = slots[name];
    const binding = own(slot, 'binding');
    const ref = own(binding, 'field');
    const declared = own(binding, 'mode');
    if (binding !== undefined && !fields.has(ref)) report('orphan-field', path);
    if (field === undefined) {
      if (binding !== undefined) report('unexpected-binding', path);
    } else if (binding === undefined) report('missing-binding', path);
    else if (ref !== field || (declared !== undefined && declared !== mode)) report('altered-binding', path);
    else if (!isDeepStrictEqual(own(slot, 'value'), value)) report('binding-value-mismatch', path);
    if (href !== undefined && own(slot, 'href') !== href) report('cta-link-mismatch', path);
    const text = surface === 'tui' ? own(slot, 'fallback') : own(slot, 'alt') ?? own(slot, 'fallback');
    if (visible(alt) && text !== alt) report('alt-mismatch', path);
  }
}

/**
 * Audit { source: { doc_id, rev, blocks }, schema: { fields }, doc, surfaces }.
 * Captures supply { checkpoint: { doc_id, rev }, blocks } in emitted order. Slots record
 * { binding: { field, mode? }, value }, href and alt. TUI uses fallback for alt.
 * @param {unknown} bundle
 */
export function verifySpineContract(bundle) {
  const violations = [];
  const reporter = (surface) => (code, path) => { violations.push(Object.freeze({ code, path, surface })); };
  const report = reporter(null);
  const source = snapshot(own(bundle, 'source'), 'source', report);
  const schema = snapshot(own(bundle, 'schema'), 'schema', report);
  const doc = snapshot(own(bundle, 'doc'), 'doc', report);
  const id = source?.doc_id, rev = source?.rev;
  const identified = visible(id) && (visible(rev) || (Number.isSafeInteger(rev) && rev >= 0));
  if (!identified) report('invalid-revision', 'source');
  const fields = indexFields(schema, doc, report);
  const blocks = indexBlocks(source, 'source', report, true);
  const expected = new Map([...blocks].map(([id, entry]) => [id, requirements(entry, fields, report)]));
  const sourceOk = violations.length === 0;
  const evidence = own(bundle, 'surfaces');
  function inspect(surface, mark) {
    const path = `surfaces.${surface}`;
    const primary = property(evidence, surface);
    const alias = surface === 'email' ? property(evidence, 'mail') : undefined;
    if (primary && alias) return mark('surface-alias-conflict', path);
    const capture = data(primary ?? alias);
    if (!record(capture)) return mark('missing-projection', path);
    const checkpoint = own(capture, 'checkpoint');
    if (!identified || own(checkpoint, 'doc_id') !== id || own(checkpoint, 'rev') !== rev) {
      return mark('revision-mismatch', `${path}.checkpoint`);
    }
    const row = snapshot(capture, path, mark);
    if (!row) return;
    const actual = indexBlocks(row, path, mark, false);
    if (!isDeepStrictEqual([...actual.keys()], [...blocks.keys()])) mark('reading-order-mismatch', path);
    for (const [id, slots] of expected) {
      const entry = actual.get(id);
      if (entry) checkBlock(entry, slots, fields, surface, mark);
      else mark('missing-block', `${path}[${id}]`);
    }
    for (const [id, entry] of actual) if (!expected.has(id)) mark('unexpected-block', entry.at);
  }
  const surfaces = Object.freeze(Object.fromEntries(SURFACES.map((surface) => {
    const start = violations.length;
    inspect(surface, reporter(surface));
    return [surface, Object.freeze({ ok: sourceOk && start === violations.length,
      violations: Object.freeze(violations.slice(start)) })];
  })));
  const metrics = Object.freeze({
    blocks: blocks.size,
    boundSlots: [...expected.values()].flatMap((slots) => [...slots.values()]).filter((slot) => slot.field).length,
    passedSurfaces: SURFACES.filter((surface) => surfaces[surface].ok).length,
  });
  const ok = violations.length === 0;
  return Object.freeze({ ok, verdict: ok ? 'pass' : 'fail', violations: Object.freeze(violations), surfaces, metrics });
}
