import assert from 'node:assert/strict';
import test from 'node:test';
import { bridgeReader } from './portable-bridge-read.js';
import { fromPortableDoc, toPortableDoc } from './portable-bridge.js';

/** @typedef {Record<string, unknown>} Rec */

/** @param {unknown} [extra] @returns {Rec} */
function fixture(extra) {
  const source = {
    title: 'Trail guide',
    sections: [{ id: 'start', type: 'section', blocks: [
      { id: 'title', type: 'heading', heading: 'Trail guide', text: 'Older copy',
        binding: { field: 'story.title', mode: 'text', fallback: 'Trail notes' } },
      { id: 'map', type: 'figure', src: '/trail.png', alt: 'A trail', caption: 'Route', width: 640, height: 480 },
      { id: 'guide', type: 'button', text: 'Details', url: './details#route' },
      { id: 'route', type: 'rich-text', content: { title: 'Route', blocks: [
        { id: 'steps', type: 'text', text: 'Follow the ridge.' },
        { id: 'turn', type: 'paragraph', content: [{ type: 'link', href: '../turn', text: 'Turn here' }] },
      ] } },
    ] }],
    schema: { type: 'page', fields: [
      { name: 'story.title', type: 'string', title: 'Title' },
      { name: 'story.link', type: 'url', title: 'Link', default: '/details' },
      { name: 'story.body', type: 'portableDoc', title: 'Body' },
    ] },
    doc: { story: { title: 'Creek trail', link: '/guide', body: { blocks: [{ id: 'copy', type: 'paragraph' }] } } },
    surfaces: { web: { frame: 'wide' } },
  };
  if (extra !== undefined) /** @type {Rec} */ (source).extra = extra;
  return source;
}

/** A refusal at `path` whose message matches `pattern`. @param {string} path @param {RegExp} [pattern] */
const json = (path, pattern = /./) => (/** @type {unknown} */ error) => error instanceof TypeError
  && /** @type {Rec} */ (/** @type {unknown} */ (error)).path === path && pattern.test(error.message);
const KEYS = ['type', 'blocks', 'child', 'content', 'href', 'url', 'label', 'text', 'heading', 'caption', 'binding',
  'agilityBridge', 'fields', 'schema', 'doc', 'src', 'alt', 'id', 'default', 'path', '0', 'length', 'entry'];

/** Plants a getter and a setter for every key on Object.prototype and Array.prototype while `run` runs. */
function planted(run) {
  const fired = [];
  /** @type {{ proto: object, key: string, slot: PropertyDescriptor | undefined }[]} */
  const saved = [];
  for (const proto of [Object.prototype, Array.prototype])
    for (const key of KEYS) saved.push({ proto, key, slot: Object.getOwnPropertyDescriptor(proto, key) });
  for (const proto of [Object.prototype, Array.prototype]) {
    for (const key of KEYS) {
      if (proto === Array.prototype && key === 'length') continue;
      Object.defineProperty(proto, key, { configurable: true,
        get() { fired.push(`get ${key}`); return 'planted'; }, set() { fired.push(`set ${key}`); } });
    }
  }
  try { return { value: run(), fired }; } catch (error) { return { error, fired }; } finally {
    for (const { proto, key, slot } of saved) {
      if (proto === Array.prototype && key === 'length') continue;
      if (slot) Object.defineProperty(proto, key, slot);
      else Reflect.deleteProperty(proto, key);
    }
  }
}

test('no planted prototype member answers a missing slot, or sees a written one', () => {
  const expected = toPortableDoc(fixture());
  const back = fromPortableDoc(expected);
  const there = planted(() => toPortableDoc(fixture()));
  const home = planted(() => fromPortableDoc(structuredClone(expected)));
  assert.deepEqual(there.fired, []);
  assert.deepEqual(home.fired, []);
  assert.deepEqual(there.value, expected);
  assert.deepEqual(home.value, back);
});

test('a refusal is a TypeError with an own path, so a planted path setter never runs', () => {
  let ran = 0;
  Object.defineProperty(TypeError.prototype, 'path', { configurable: true, set() { ran++; } });
  try {
    assert.throws(() => fromPortableDoc({ blocks: [null] }), json('blocks[0]'));
    assert.throws(() => toPortableDoc({ ...fixture(), fields: {} }), json('fields'));
  } finally {
    Reflect.deleteProperty(TypeError.prototype, 'path');
  }
  assert.equal(ran, 0);
});

test('built-ins replaced after load are never called', () => {
  const expected = toPortableDoc(fixture());
  const back = fromPortableDoc(expected);
  // The ones the bridge itself used; binding.js and field-schema.js keep their own.
  const swaps = /** @type {[Rec, string][]} */ ([[Array.prototype, 'map'], [Array.prototype, 'forEach'],
    [Array.prototype, 'filter'],
    [Array.prototype, 'flatMap'], [Array.prototype, 'find'], [Array.prototype, 'reduce'], [Array.prototype, 'push'],
    [Object, 'entries'], [Object, 'keys'], [Object, 'fromEntries'], [Object, 'assign'], [Object, 'create'],
    [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'defineProperty'], [Reflect, 'deleteProperty'],
    [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set'], [WeakMap.prototype, 'has']]);
  const saved = swaps.map(([owner, key]) => owner[key]);
  let called = 0;
  const replaced = () => { called++; throw new Error('replaced built-in ran'); };
  for (let i = 0; i < swaps.length; i++) swaps[i][0][swaps[i][1]] = replaced;
  let there, home;
  try {
    there = toPortableDoc(fixture());
    home = fromPortableDoc(expected);
  } finally {
    for (let i = 0; i < swaps.length; i++) swaps[i][0][swaps[i][1]] = saved[i];
  }
  assert.equal(called, 0);
  assert.deepEqual(there, expected);
  assert.deepEqual(home, back);
});

/** A proxy over `target` that counts each trap. @param {object} target */
function counted(target) {
  const calls = {};
  const handler = new Proxy({}, { get: (_, trap) => (...args) => {
    calls[trap] = (calls[trap] ?? 0) + 1;
    return Reflect[trap](...args);
  } });
  return { proxy: new Proxy(target, handler), calls };
}

test('one object met on two paths is described once, by one read per trap', () => {
  const { proxy, calls } = counted({ note: 'shared', tags: ['a'] });
  const out = toPortableDoc(fixture([proxy, proxy]));
  assert.deepEqual(out.extra, [{ note: 'shared', tags: ['a'] }, { note: 'shared', tags: ['a'] }]);
  assert.equal(calls.ownKeys, 1);
  assert.equal(calls.getPrototypeOf, 1);
  assert.equal(calls.getOwnPropertyDescriptor, 2);
  assert.equal(calls.get, undefined);
});

test('a proxy revoked after its first read is answered from the memo', () => {
  const { proxy, revoke } = Proxy.revocable({ note: 'once' }, {
    getOwnPropertyDescriptor(target, key) {
      const slot = Reflect.getOwnPropertyDescriptor(target, key);
      revoke();
      return slot;
    },
  });
  assert.deepEqual(toPortableDoc(fixture([proxy, { inner: proxy }])).extra,
    [{ note: 'once' }, { inner: { note: 'once' } }]);
  const reader = bridgeReader();
  assert.throws(() => reader.read(proxy, 'x'), /cannot be read as JSON data/);
  assert.throws(() => reader.read(proxy, 'x'), /cannot be read as JSON data/);
});

test('a read that failed is remembered: the same reader never runs the trap again', () => {
  let traps = 0;
  const failing = new Proxy({}, { ownKeys() { traps++; throw new Error('trap'); } });
  const reader = bridgeReader();
  for (let i = 0; i < 2; i++) {
    assert.throws(() => reader.read(failing, 'x'),
      (error) => error instanceof TypeError && error.message === 'cannot be read as JSON data');
  }
  assert.equal(traps, 1);
  assert.throws(() => toPortableDoc(fixture([failing, failing])), /cannot be read as JSON data/);
  assert.equal(traps, 2);
});

test('functions and callable proxies are refused before any trap runs', () => {
  let traps = 0;
  const handler = new Proxy({}, { get: () => () => { traps++; throw new Error('trap'); } });
  const callable = new Proxy(function () {}, handler);
  assert.throws(() => toPortableDoc(fixture(callable)), json('agility.extra'));
  assert.throws(() => toPortableDoc(callable), json('agility'));
  assert.throws(() => fromPortableDoc(() => ({ blocks: [] })), json('portable'));
  assert.equal(traps, 0);
});

test('symbol keys are refused, an accessor behind one never runs, and a symbol cycle never loops', () => {
  let ran = 0;
  const accessor = { [Symbol('a')]: 1 };
  Object.defineProperty(accessor, Symbol('b'), { enumerable: true, get() { ran++; return 1; } });
  const loop = /** @type {Record<PropertyKey, unknown>} */ ({});
  loop[Symbol('self')] = loop;
  for (const extra of [{ [Symbol('a')]: 'x' }, accessor, loop])
    assert.throws(() => toPortableDoc(fixture(extra)), json('agility.extra', /string keys/));
  assert.equal(ran, 0);
});

test('a list must be dense, exact and honest about its length', () => {
  const extraKey = Object.assign(['a'], { more: 1 });
  const lying = new Proxy(['a'], { getOwnPropertyDescriptor: (target, key) => key === 'length'
    ? { value: 2 ** 40, writable: true, enumerable: false, configurable: false }
    : Reflect.getOwnPropertyDescriptor(target, key) });
  for (const extra of [[1, , 3], extraKey, lying, new Array(3)])
    assert.throws(() => toPortableDoc(fixture(extra)), json('agility.extra', /dense list/));
});

test('getters, cycles and other prototypes are refused at their path without running', () => {
  let ran = 0;
  const getter = Object.defineProperty({}, 'x', { enumerable: true, get() { ran++; return 1; } });
  assert.throws(() => toPortableDoc(fixture(getter)), json('agility.extra'));
  const loop = /** @type {Rec} */ ({});
  loop.self = loop;
  assert.throws(() => toPortableDoc(fixture(loop)), json('agility.extra.self'));
  assert.throws(() => toPortableDoc(fixture(new Map())), json('agility.extra'));
  const top = /** @type {unknown[]} */ ([]);
  top.push(top);
  assert.throws(() => toPortableDoc(top), json('agility.0'));
  assert.equal(ran, 0);
});
