import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS, reader } from './binding-read.js';
import { applyBindingOp } from './binding.js';

/** @typedef {{ state: { section: { blocks: Record<string, unknown>[] }, doc: Record<string, Record<string, unknown>> },
 *   inverse: Record<PropertyKey, unknown> }} Done */
/** The op under test, typed for the hostile input these tests hand it. */
const run = /** @type {(state: unknown, op: unknown) => Done} */ (/** @type {unknown} */ (applyBindingOp));

function fixture() {
  return {
    section: { blocks: [
      { type: 'text', id: 'h', text: 'Old', binding: { field: 'body' } },
      { type: 'text', id: 'p', text: 'Standalone' },
    ] },
    doc: { body: { blocks: [] }, hero: { subtitle: 'Sub' } },
    schema: { type: 'page', fields: [
      { name: 'body', title: 'Body', type: 'portableDoc' }, { name: 'hero.subtitle', title: 'Sub', type: 'text' },
    ] },
  };
}

/** `leaf` inside `depth` records. @param {number} depth @param {unknown} leaf */
function nested(depth, leaf) {
  let value = leaf;
  for (let i = 0; i < depth; i++) value = { a: value };
  return value;
}

test('a value is held to DEPTH on its own visit: a string or empty record may sit at DEPTH, not past it', () => {
  /** @param {unknown} blocks */
  const write = (blocks) => run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks } });
  for (const leaf of ['x', {}, []]) {
    assert.doesNotThrow(() => write([nested(DEPTH - 2, leaf)]));
    assert.throws(() => write([nested(DEPTH - 1, leaf)]), { code: 'binding-value' });
  }
});

test('the budget is the call\'s own: an op over STEPS is refused, and the next op reads afresh', () => {
  const blocks = Array.from({ length: STEPS }, () => 0);
  assert.throws(() => run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks } }),
    { code: 'budget' });
  const done = run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks: [] } });
  assert.deepEqual(done.state.doc.body, { blocks: [] });
});

test('every visit is charged: nullish, undefined and primitive visits alone reach the stop', () => {
  for (const value of [undefined, null, 0, 'x']) {
    const r = reader();
    assert.throws(() => {
      for (let i = 0; i <= STEPS; i++) r.own('op', value, 'k');
    }, (error) => error === r.stop);
  }
});

test('memo hits are charged: rereading one object\'s keys and slots goes over with few fresh reads', () => {
  let keyReads = 0, slotReads = 0;
  const target = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, i]));
  const proxy = new Proxy(target, {
    ownKeys: (t) => (keyReads++, Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) => (slotReads++, Reflect.getOwnPropertyDescriptor(t, key)),
  });
  const keys = reader();
  assert.throws(() => {
    for (let i = 0; i < 200; i++) keys.keys('state', proxy);
  }, (error) => error === keys.stop);
  assert.equal(keyReads, 1);
  const slots = reader();
  assert.throws(() => {
    for (let i = 0; i <= STEPS; i++) slots.slot('state', proxy, 'k0');
  }, (error) => error === slots.stop);
  assert.equal(slotReads, 1);
});

test('a failed read is remembered: the same reader asks a throwing trap once', () => {
  for (const name of ['own', 'keys', 'proto']) {
    let asked = 0;
    const fail = () => {
      asked++;
      throw new Error('trap');
    };
    const proxy = new Proxy({}, { getOwnPropertyDescriptor: fail, ownKeys: fail, getPrototypeOf: fail });
    const r = reader();
    const read = name === 'own' ? () => r.own('state', proxy, 'blocks')
      : name === 'keys' ? () => r.keys('state', proxy) : () => r.proto('state', proxy);
    assert.throws(read, { code: 'state' });
    assert.throws(read, { code: 'state' });
    assert.equal(asked, 1, name);
  }
});

test('an op\'s own keys are charged before any of its descriptors is read', () => {
  let described = 0;
  const op = { op: 'unbind-field', id: 'h' };
  for (let i = 0; i < STEPS; i++) op[`k${i}`] = i;
  const proxy = new Proxy(op, {
    getOwnPropertyDescriptor: (t, key) => (described++, Reflect.getOwnPropertyDescriptor(t, key)),
  });
  assert.throws(() => run(fixture(), proxy), { code: 'budget' });
  assert.equal(described, 0);
});

test('a field path deeper than DEPTH is refused before the doc is walked, in an op and an inverse', () => {
  const name = Array.from({ length: DEPTH + 1 }, () => 'a').join('.');
  assert.throws(() => run(fixture(), { op: 'add-doc-field', field: { name, title: 'Deep', type: 'text' } }),
    { code: 'binding-path' });
  assert.throws(() => run(fixture(), { op: 'remove-doc-field', field: name }), { code: 'binding-path' });
  const done = run(fixture(), { op: 'set-bound-value', id: 'h', value: { blocks: [] } });
  const [token] = Object.getOwnPropertySymbols(done.inverse);
  const deep = { update: { value: { path: name.split('.') } }, reverse: 'set-bound-value' };
  assert.throws(() => run(done.state, { op: 'set-bound-value', [token]: deep }), { code: 'op' });
});

// Built-ins model/binding.js still calls live (an iterator, getOwnPropertyDescriptor, isArray) are its own reads.
test('planted prototype members and built-ins this module used to call take no part in any op', () => {
  let fired = 0;
  const trip = { __proto__: null, configurable: true, get: () => (fired++, undefined), set: () => fired++ };
  /** @type {[object, PropertyKey][]} */
  const planted = [[Object.prototype, 'binding'], [Object.prototype, 'id'], [Object.prototype, 'field'],
    [Object.prototype, '0'], [Array.prototype, '0'], [Array.prototype, '1'], [Object.prototype, 'value'],
    [Object.prototype, 'get'], [String.prototype, 'field'], [Object.prototype, 'entry'], [Object.prototype, 'back'],
    [Object.prototype, 'doc'], [Object.prototype, 'path'], [Object.prototype, 'blocks'], [Object.prototype, 'type'],
    [Object.prototype, 'update'], [Object.prototype, 'mode'], [Object.prototype, 'fallback']];
  /** @type {[object, PropertyKey][]} */
  const replaced = [[Array.prototype, 'map'], [Array.prototype, 'find'], [Array.prototype, 'findIndex'],
    [Array.prototype, 'some'], [Array.prototype, 'filter'], [Array.prototype, 'splice'], [Array.prototype, 'push'],
    [String.prototype, 'startsWith'], [Object, 'getOwnPropertyDescriptors'],
    [Object, 'getPrototypeOf'], [Object, 'create'], [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'],
    [globalThis, 'structuredClone'], [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set']];
  const saved = replaced.map(([host, key]) => Object.getOwnPropertyDescriptor(host, key));
  let state = /** @type {Done['state']} */ (/** @type {unknown} */ (fixture()));
  try {
    const fake = { __proto__: null, configurable: true, writable: true, value: () => fired++ };
    for (let i = 0; i < replaced.length; i++) Object.defineProperty(replaced[i][0], replaced[i][1], fake);
    for (let i = 0; i < planted.length; i++) Object.defineProperty(planted[i][0], planted[i][1], trip);
    const ops = [{ op: 'set-bound-value', id: 'h', value: { blocks: [{ type: 'text', text: 'T' }] } },
      { op: 'bind-field', id: 'p', field: 'hero.subtitle' },
      { op: 'add-doc-field', field: { name: 'hero.note', title: 'Note', type: 'text' }, initialValue: 'N' },
      { op: 'unbind-field', id: 'p' }, { op: 'remove-doc-field', field: 'hero.note' }];
    for (let i = 0; i < ops.length; i++) {
      const done = run(state, ops[i]);
      run(done.state, done.inverse);
      state = done.state;
    }
  } finally {
    for (let i = 0; i < planted.length; i++) Reflect.deleteProperty(planted[i][0], planted[i][1]);
    for (let i = 0; i < replaced.length; i++) Object.defineProperty(replaced[i][0], replaced[i][1], saved[i]);
  }
  assert.equal(fired, 0);
  assert.deepEqual(state.doc.body, { blocks: [{ type: 'text', text: 'T' }] });
  assert.equal(Object.hasOwn(state.doc.hero, 'note'), false);
  assert.equal(state.section.blocks[1].text, 'Sub');
});
