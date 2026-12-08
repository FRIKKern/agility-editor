import assert from 'node:assert/strict';
import test from 'node:test';
import { applyElementBindPatch, invertElementBindPatch, planElementBindPatch } from './element-bind-patch.js';

/** @import {Operation, Target} from './element-bind-patch.js' */
/** @import {FieldBinding, FieldSchema} from '../model/binding.js' */

const headline = { blockId: 'headline' };
const caption = { blockId: 'feature', slot: 'caption' };
const media = { blockId: 'feature', slot: 'media' };
const flag = { blockId: 'feature', slot: 'badge' };
const link = { blockId: 'feature', slot: 'action' };
const body = { blockId: 'feature', slot: 'body' };

/** @param {string} name @param {FieldSchema['type']} type */
const field = (name, type) => ({ name, type, title: name });

/** @returns {any} */
function state() {
  return {
    section: { id: 'story', blocks: [
      { id: 'headline', type: 'heading', text: 'Draft heading' },
      { id: 'feature', type: 'hero', slots: {
        caption: { text: 'Draft caption' }, media: { alt: 'Station entrance', src: '/station' },
        badge: 'Draft badge', action: { href: '/draft', label: 'Open timetable' }, body: 'Draft notes',
        items: [{ id: 'entry', type: 'paragraph', text: 'Platform details' }],
      } },
    ] },
    schema: { type: 'story', fields: [
      field('s.title', 'string'), field('s.summary', 'text'), field('s.photo', 'image'),
      field('s.url', 'url'), field('s.available', 'boolean'), field('s.notes', 'portableDoc'),
      field('s.optional', 'string'), field('s.count', 'number'),
    ] },
    doc: { s: {
      title: 'Timetable', summary: 'Service updates', photo: { src: '/station-new', alt: 'Main entrance' },
      url: '/timetable', available: false, notes: { blocks: [{ text: 'Next departure' }] }, count: 0,
    } },
  };
}

/** @param {Target} target @param {string} field @param {Omit<FieldBinding, 'field'>} [metadata] @returns {Operation} */
function bind(target, field, metadata) {
  return { op: 'bind', target, binding: { field, ...metadata } };
}

/** @param {Target} target @param {string} field @param {Omit<FieldBinding, 'field'>} [metadata] @returns {Operation} */
function rebind(target, field, metadata) {
  return { op: 'rebind', target, binding: { field, ...metadata } };
}

/** @param {Target} target @returns {Operation} */
const unbind = (target) => ({ op: 'unbind', target });

/** @param {Target} target @param {Target} other @returns {Operation} */
const swap = (target, other) => ({ op: 'swap', target, with: other });

const apply = (doc, ops) => run(doc, plan(doc, ops));
const feature = (doc) => doc.section.blocks[1].slots;
const expect = (fn, code) => assert.throws(fn, { name: 'TypeError', code });
const raw = (fn, ...args) => Reflect.apply(fn, undefined, args);
const plan = planElementBindPatch, run = applyElementBindPatch, invert = invertElementBindPatch;

test('binds across surfaces and normalizes mail', () => {
  const source = state();
  const ops = [bind(headline, 's.title'), bind(caption, 's.summary'),
    bind(media, 's.photo'), bind(flag, 's.available'), bind(link, 's.url'), bind(body, 's.notes')];
  for (const surface of /** @type {const} */ (['web', 'mail', 'email', 'tui'])) {
    const patch = plan(source, ops, { surface });
    assert.equal(patch.surface, surface === 'mail' ? 'email' : surface);
    const next = run(source, patch, { surface });
    assert.deepEqual(next.section.blocks[0].binding, { field: 's.title', mode: 'text' });
    assert.deepEqual(feature(next).caption.binding, { field: 's.summary', mode: 'text' });
    assert.deepEqual(feature(next).media.binding, { field: 's.photo', mode: 'media' });
    assert.deepEqual(feature(next).action.binding, { field: 's.url', mode: 'link' });
    assert.deepEqual(feature(next).body.binding, { field: 's.notes', mode: 'rich' });
    assert.deepEqual(feature(next).badge.binding, { field: 's.available', mode: 'value' });
    assert.deepEqual(feature(next).items, feature(source).items);
    assert.deepEqual(next.doc, source.doc);
  }
  assert.deepEqual(source, state());
});

test('orders rebind, swap and unbind and carries metadata', () => {
  const bound = apply(state(), [bind(headline, 's.title', { fallback: 'Original heading' }),
    bind(caption, 's.summary', { fallback: 'Original caption' })]);
  const patched = apply(bound, [rebind(headline, 's.optional', { fallback: 'Replacement heading' }),
    swap(headline, caption), unbind(headline)]);
  assert.equal(Object.hasOwn(patched.section.blocks[0], 'binding'), false);
  assert.equal(patched.section.blocks[0].text, 'Draft heading');
  assert.deepEqual(feature(patched).caption, {
    text: 'Draft caption', binding: { field: 's.optional', mode: 'text', fallback: 'Replacement heading' },
  });
});

test('restores the exact canonical binding table', () => {
  const source = state();
  Object.assign(source.section.blocks[0], { binding: { field: 's.title', fallback: '' } });
  Object.assign(feature(source).caption, { binding: { field: 's.summary', mode: 'text' } });
  const ops = [swap(headline, caption), unbind(caption), bind(media, 's.photo'),
    bind(flag, 's.count', { fallback: '' })];
  const patch = plan(source, ops, { surface: 'mail' });
  const inverse = invert(source, patch);
  assert.equal(inverse.surface, 'email');
  assert.deepEqual(invert(run(source, patch), inverse), patch);
  const restored = run(run(source, JSON.parse(JSON.stringify(patch))), inverse);
  const table = (doc) => [doc.section.blocks[0].binding,
    ...Object.values(feature(doc)).map((value) => Reflect.get(Object(value), 'binding'))];
  assert.equal(JSON.stringify(table(restored)), JSON.stringify(table(source)));
});

test('rejects structural slots, incompatible swaps, and competing primary bindings', () => {
  const source = state();
  for (const slot of ['items', 'blocks', 'constructor', 'missing']) {
    expect(() => plan(source, [bind({ blockId: 'feature', slot }, 's.summary')]), 'binding-slot');
  }
  const bound = apply(source, [bind(headline, 's.title'), bind(media, 's.photo')]);
  expect(() => plan(bound, [swap(headline, media)]), 'binding-type');
  expect(() => plan(source, [bind(headline, 's.title'),
    bind({ ...headline, slot: 'title' }, 's.summary')]), 'binding-slot');
  const next = apply(bound, [bind({ ...headline, slot: 'title' }, 's.summary'), unbind(headline)]);
  assert.equal(next.section.blocks[0].slots.title.binding.field, 's.summary');
  const invalid = state();
  Object.assign(feature(invalid), { items: { binding: { field: 's.title' } } });
  expect(() => plan(invalid, [bind(headline, 's.title')]), 'binding-target');
});

test('checks targets, fields, modes and live values', () => {
  const source = state();
  expect(() => plan(source, [bind({ blockId: 'missing' }, 's.title')]), 'binding-target');
  expect(() => plan(source, [bind(headline, 's.missing')]), 'binding-field');
  expect(() => plan(source, [bind(headline, 's.constructor')]), 'binding-path');
  expect(() => plan(source, [bind(headline, 's.photo')]), 'binding-type');
  expect(() => plan(source, [bind(caption, 's.title', { mode: 'link' })]), 'binding-type');
  expect(() => plan(source, [rebind(headline, 's.title')]), 'binding-op');
  expect(() => plan(source, [unbind(headline)]), 'binding-op');
  const invalid = state();
  Object.assign(invalid.doc.s, { title: 1 });
  expect(() => plan(invalid, [bind(headline, 's.title')]), 'binding-value');
  const orphan = state();
  Object.assign(feature(orphan).caption, { binding: { field: 's.missing' } });
  expect(() => plan(orphan, [bind(headline, 's.title')]), 'binding-field');
});

test('rejects stale and partially invalid batches atomically', () => {
  const source = state(), snapshot = structuredClone(source);
  expect(() => plan(source, [bind(headline, 's.title'), rebind(media, 's.photo')]), 'binding-op');
  const patch = plan(source, [bind(headline, 's.title'), bind(media, 's.photo')]);
  const forged = structuredClone(patch);
  forged.changes[1].after.field = 's.missing';
  expect(() => run(source, forged), 'binding-field');
  expect(() => invert(source, forged), 'binding-field');
  assert.deepEqual(source, snapshot);
  const stale = apply(source, [bind(headline, 's.title')]);
  const staleSnapshot = structuredClone(stale);
  expect(() => run(stale, patch), 'binding-stale');
  expect(() => run(source, patch, { surface: 'tui' }), 'binding-surface');
  assert.deepEqual(stale, staleSnapshot);
});

test('rejects getters across every argument without reading them', () => {
  let reads = 0;
  function accessor(object, key) {
    return Object.defineProperty(object, key, { enumerable: true, get() { reads++; throw Error('Getter ran'); } });
  }
  const source = state(), ops = [bind(headline, 's.title')], patch = plan(source, ops);
  expect(() => raw(plan, accessor(state(), 'schema'), ops), 'binding-data');
  expect(() => raw(plan, source, [accessor({}, 'target')]), 'binding-data');
  expect(() => raw(plan, source, accessor([ops[0]], '0')), 'binding-data');
  expect(() => raw(plan, source, ops, accessor({}, 'surface')), 'binding-data');
  expect(() => raw(run, source, accessor({ ...patch }, 'changes')), 'binding-data');
  expect(() => raw(invert, source, { ...patch, changes: [accessor({}, 'after')] }), 'binding-data');
  assert.equal(reads, 0);
});

test('accepts null prototypes and rejects inherited data', () => {
  const source = state(), op = bind(headline, 's.title');
  const inherited = Object.create({ get blockId() { throw Error('Inherited getter ran'); } });
  expect(() => raw(plan, source, [{ ...op, target: inherited }]), 'binding-data');
  expect(() => raw(plan, Object.create(source), [op]), 'binding-data');
  const detached = Object.assign(Object.create(null), source);
  const patch = plan(detached, [Object.assign(Object.create(null), op)]);
  assert.equal(Object.getPrototypeOf(run(detached, patch)), null);
});

test('rejects sparse arrays, extra keys and subclasses', () => {
  const source = state(), op = bind(headline, 's.title'), patch = plan(source, [op]);
  class Entries extends Array {}
  const sparse = new Array(1_000_000);
  sparse[999_999] = op;
  const padded = Object.assign(new Array(2), { 0: op, extra: op });
  for (const invalid of [sparse, padded, Entries.of(op), Object.setPrototypeOf([op], null)]) {
    expect(() => raw(plan, source, invalid), 'binding-data');
    expect(() => raw(run, source, { ...patch, changes: invalid }), 'binding-data');
    expect(() => raw(plan, { ...source, schema: { fields: invalid } }, [op]), 'binding-data');
  }
});

test('rejects invalid arguments and malformed operation tags', () => {
  const source = state(), op = bind(headline, 's.title');
  for (const invalid of [null, 7, 'bind', {}, new Set()]) {
    assert.throws(() => raw(plan, source, invalid), TypeError);
    assert.throws(() => raw(run, source, invalid), TypeError);
  }
  expect(() => raw(plan, source, [{ ...op, op: 'replace' }]), 'binding-op');
  expect(() => raw(plan, source, [{ ...op, binding: { field: true } }]), 'binding-path');
  expect(() => raw(plan, source, [{ ...op, binding: { field: 's.title', fallback: [] } }]),
    'binding-fallback');
  assert.throws(() => raw(plan, source, [op], { surface: null }), RangeError);
});

test('returns detached, frozen and deterministic results', () => {
  const source = state(), ops = [bind(headline, 's.title'), bind(caption, 's.summary')];
  const patch = plan(source, ops);
  const next = run(source, patch), inverse = invert(source, patch);
  assert.deepEqual(patch, plan(source, ops.toReversed()));
  function frozen(value) {
    if (value === null || typeof value !== 'object') return;
    assert.equal(Object.isFrozen(value), true);
    for (const item of Object.values(value)) frozen(item);
  }
  for (const output of [patch, inverse, next]) frozen(output);
  assert.notEqual(next.doc.s, source.doc.s);
  assert.equal(Object.isFrozen(source.doc.s), false);
  assert.throws(() => { patch.changes[0].target.blockId = 'changed'; }, TypeError);
});
