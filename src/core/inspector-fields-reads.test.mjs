import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './inspector-fields.js';
import { ownValue } from './inspector-fields-data.js';

// Hostile and loosely typed input is the point here, so the verbs are called untyped.
const { applyInspectorFieldAction, buildInspectorFieldView, planInlineFieldCreation } =
  /** @type {Record<string, Function>} */ (/** @type {unknown} */ (typed));

function fixture() {
  return {
    section: { id: 'page', blocks: [
      { id: 'selected', type: 'heading', heading: 'Local title', binding: { field: 'hero.title' } },
      { id: 'other', type: 'heading', heading: 'Other' },
    ] },
    schema: { type: 'page', fields: [
      { name: 'hero.title', type: 'string', title: 'Hero title' },
      { name: 'subtitle', type: 'string', title: 'Subtitle' },
    ] },
    doc: { hero: { title: 'Live title' }, subtitle: 'Sub' },
  };
}
const view = (/** @type {unknown} */ state) => buildInspectorFieldView(state, 'web', 'selected');
const expected = () => view(fixture());

// model/binding.js's bindingFinding, which this module asks for each mode, still calls Object.getOwnPropertyDescriptor,
// Object.hasOwn, Array.isArray, Array.prototype.includes and Map.prototype.get when it runs; those are its own, outside
// this change, and are left in place here.
test('a page that replaces built-ins after load changes nothing read here', () => {
  const clean = expected();
  const saved = /** @type {[object, PropertyKey][]} */ ([
    [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'getPrototypeOf'], [Reflect, 'apply'],
    [Reflect, 'defineProperty'], [Reflect, 'construct'], [Object, 'getPrototypeOf'], [Object, 'create'],
    [Object, 'assign'], [Object, 'freeze'], [Array, 'from'], [Array.prototype, 'push'], [Array.prototype, 'find'],
    [Array.prototype, 'filter'], [Array.prototype, 'every'], [Array.prototype, 'some'], [Array.prototype, 'map'],
    [Array.prototype, 'reduce'], [Array.prototype, 'unshift'], [String.prototype, 'trim'], [WeakMap.prototype, 'get'],
    [WeakMap.prototype, 'set'], [WeakMap.prototype, 'has'], [Map.prototype, 'set'], [Map.prototype, 'has'],
    [Map.prototype, 'keys'], [Number, 'isInteger'],
  ]).map(([owner, key]) => /** @type {const} */ ([owner, key, Object.getOwnPropertyDescriptor(owner, key)]));
  try {
    for (const [owner, key] of saved)
      Object.defineProperty(owner, key, { value: () => assert.fail(`${String(key)} ran`), configurable: true });
    assert.deepEqual(view(fixture()), clean);
  } finally {
    for (const [owner, key, slot] of saved) Object.defineProperty(owner, key, slot);
  }
});

test('planted prototype members never supply a value, and planted setters never run on output', () => {
  const clean = expected();
  // Not 'value' or 'writable': a planted one breaks every descriptor literal the engine reads, ours or not.
  const keys = ['readOnly', 'locked', 'binding', 'reason', 'field', 'mode', 'fallback', 'type', 'id', 'code', 'title',
    'state', 'inverse', 'initialValue', 'capabilities', 'bindingModes'];
  try {
    for (const key of keys) Object.defineProperty(Object.prototype, key, { get: () => true, set: () => assert.fail(
      `setter ${key} ran`), configurable: true });
    Object.defineProperty(Array.prototype, '0', { set: () => assert.fail('index setter ran'), configurable: true });
    const state = fixture();
    const result = view(state);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), JSON.parse(JSON.stringify(clean)));
    assert.equal(Object.hasOwn(result, 'readOnly') && result.readOnly, false);
  } finally {
    for (const key of keys) delete Object.prototype[/** @type {keyof Object} */ (key)];
    delete Array.prototype[0];
  }
});

/** Wraps every object of `value` in a proxy that counts its traps, keyed by the wrapped object. @param {unknown} value
 * @param {Map<object, Record<string, number>>} counts @returns {ReturnType<typeof fixture>} */
function counted(value, counts) {
  if (value === null || typeof value !== 'object') return /** @type {ReturnType<typeof fixture>} */ (value);
  const tally = { ownKeys: 0, getOwnPropertyDescriptor: 0, getPrototypeOf: 0, get: 0 };
  const proxy = new Proxy(value, {
    ownKeys: (t) => (tally.ownKeys++, Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (tally.getOwnPropertyDescriptor++, Reflect.getOwnPropertyDescriptor(t, k)),
    getPrototypeOf: (t) => (tally.getPrototypeOf++, Reflect.getPrototypeOf(t)),
    get: (t, k, r) => (tally.get++, Reflect.get(t, k, r)),
  });
  counts.set(value, tally);
  for (const key of Reflect.ownKeys(value)) {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (slot && 'value' in slot) Object.defineProperty(value, key, { ...slot, value: counted(slot.value, counts) });
  }
  return /** @type {ReturnType<typeof fixture>} */ (proxy);
}

test('each object this module reads is listed and described once per call, and no getter runs', () => {
  const raw = fixture(), section = raw.section, ours = [raw, section, section.blocks, section.blocks[0],
    section.blocks[0].binding];
  const counts = new Map(), state = counted(raw, counts);
  assert.deepEqual(view(state), expected());
  const before = ours.map((o) => ({ ...counts.get(o) }));
  for (const tally of before) {
    assert.equal(tally.ownKeys, 1);
    assert.equal(tally.getPrototypeOf, 1);
    assert.equal(tally.get, 0);
  }
  assert.equal(counts.get(ours[2]).getOwnPropertyDescriptor, 3);
  // A second call reads afresh, once again.
  assert.deepEqual(view(state), expected());
  ours.forEach((o, i) => assert.equal(counts.get(o).ownKeys, before[i].ownKeys + 1));
});

test('a source that fails once stays unreadable for the call, and the next call reads it afresh', () => {
  const state = fixture();
  let lists = 0;
  state.section = new Proxy(state.section, { ownKeys(t) {
    if (lists++ === 0) throw new Error('first read');
    return Reflect.ownKeys(t);
  } });
  assert.deepEqual(view(state).warnings, ['field-state']);
  assert.equal(lists, 1);
  assert.deepEqual(view(state), expected());
  assert.equal(lists, 2);
});

test('a callable is refused before any trap of it runs', () => {
  const trap = () => assert.fail('trap ran');
  const callable = new Proxy(() => {}, { ownKeys: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap,
    get: trap, has: trap, apply: trap });
  for (const at of ['section', 'schema', 'doc']) {
    const state = { ...fixture(), [at]: callable };
    assert.deepEqual(view(state).warnings, ['field-state']);
  }
  const state = fixture();
  Reflect.set(state.section.blocks[0], 'binding', callable);
  assert.deepEqual(view(state).warnings, ['stale-binding']);
  state.section.blocks[0].binding = { field: 'hero.title' };
  Reflect.set(state.doc, 'hero', callable);
  assert.deepEqual(view(state).warnings, ['missing-value']);
  assert.equal(applyInspectorFieldAction(fixture(), 'web', 'selected', callable).reason, 'action');
  const free = fixture();
  delete free.section.blocks[0].binding;
  assert.equal(planInlineFieldCreation(free, 'web', 'selected', callable).reason, 'field-options');
});

test('a list whose length lies, or that hides an item, is field-state', () => {
  const short = fixture();
  short.section.blocks = new Proxy(short.section.blocks, { getOwnPropertyDescriptor: (t, k) => k === 'length'
    ? { value: 1, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k) });
  assert.deepEqual(view(short).warnings, ['field-state']);
  const holed = fixture();
  holed.schema.fields = [holed.schema.fields[0], , holed.schema.fields[1]];
  assert.deepEqual(view(holed).warnings, ['field-state']);
});

test('the stored value handed on is a copy: a later edit of the source never reaches it', () => {
  const state = fixture();
  state.section.blocks[0].binding = { field: 'body', mode: 'rich' };
  state.section.blocks[0].type = 'paragraph';
  state.schema.fields.push({ name: 'body', type: 'portableDoc', title: 'Body' });
  const body = { blocks: [{ type: 'text', text: 'Hi' }] };
  state.doc = { ...state.doc, body };
  const shown = view(state).binding.value;
  assert.deepEqual(shown, body);
  assert.notEqual(shown, body);
  assert.notEqual(shown.blocks, body.blocks);
  body.blocks[0].text = 'Changed';
  assert.equal(shown.blocks[0].text, 'Hi');
});

/** A list whose own `length` descriptor reports `length`, as a proxy may for a writable length.
 * @param {unknown} length @param {object | null} [proto] */
function lyingLength(length, proto = Array.prototype) {
  const target = Object.setPrototypeOf([], proto);
  const slot = { value: length, writable: true, enumerable: false, configurable: false };
  return new Proxy(target, { getOwnPropertyDescriptor: (t, k) => k === 'length' ? slot
    : Reflect.getOwnPropertyDescriptor(t, k) });
}

test('a list length is checked as a whole number before any copy defines it, so nothing coerces it', () => {
  let traps = 0;
  const callable = new Proxy(() => {}, { get: () => { traps++; return undefined; } });
  const primitive = Object.getOwnPropertyDescriptor(Object.prototype, Symbol.toPrimitive);
  Object.defineProperty(Object.prototype, Symbol.toPrimitive, { get: () => { traps++; return () => 0; },
    configurable: true });
  try {
    for (const length of [callable, {}, 1.5, -1, 2 ** 32, '0']) {
      const state = fixture();
      const rich = { id: 'selected', type: 'paragraph', binding: { field: 'body', mode: 'rich' } };
      Reflect.set(state.section.blocks, 0, rich);
      state.schema.fields.push({ name: 'body', type: 'portableDoc', title: 'Body' });
      Reflect.set(state.doc, 'body', { blocks: lyingLength(length) });
      assert.deepEqual(view(state).warnings, ['stale-binding']);
      const free = fixture();
      delete free.section.blocks[0].binding;
      assert.equal(planInlineFieldCreation(free, 'web', 'selected', lyingLength(length, null)).reason,
        'binding-value');
    }
  } finally {
    if (primitive) Object.defineProperty(Object.prototype, Symbol.toPrimitive, primitive);
    else delete Object.prototype[Symbol.toPrimitive];
  }
  assert.equal(traps, 0);
});

test('a slot of a delegate\'s object or a thrown error is described once, never read through a prototype', () => {
  let reads = 0;
  const swapping = new Proxy({}, { getOwnPropertyDescriptor: () => reads++ % 2 === 0
    ? { value: 'first', writable: true, enumerable: true, configurable: true } : undefined });
  Object.defineProperty(Object.prototype, 'value', { get: () => 'planted', configurable: true });
  try {
    assert.equal(ownValue(swapping, 'code'), 'first');
    assert.equal(reads, 1);
    assert.equal(ownValue(swapping, 'code'), undefined);
    assert.equal(reads, 2);
  } finally {
    delete Object.prototype[/** @type {keyof Object} */ ('value')];
  }
});
