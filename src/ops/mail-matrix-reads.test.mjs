// The client matrix reads a checkpoint once per call as own data, with built-ins taken at load: hostile proxies and
// lying lists are refused as data, and a huge input, memo hits included, stops on the call's own budget.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STEPS } from './mail-matrix-read.js';
import { evaluateMailMatrix } from './mail-matrix.js';

const keysOf = (result) => result.blockers.map(({ client, code, path }) => `${client} ${code} ${path}`);
const codes = (input) => keysOf(evaluateMailMatrix(input));
const refusedInput = ['all mail-matrix-input input'];
const checkpoint = () => ({
  surface: 'email', features: ['custom-fonts', 'custom-fonts', 'bogus'],
  blocks: [{ id: 'hero', features: ['svg-images'] }, { id: ' ' }, { id: 'hero' }, { id: 'tail', features: [] }],
});

/** A proxy over `target` that tallies every trap it runs, by trap and key. */
function counted(target, counts) {
  const tally = (name) => { counts.set(name, (counts.get(name) ?? 0) + 1); };
  return new Proxy(target, {
    ownKeys: (t) => { tally('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => {
      tally(`describe:${String(k)}`);
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
    get: (t, k, r) => { tally(`get:${String(k)}`); return Reflect.get(t, k, r); },
    has: (t, k) => { tally(`has:${String(k)}`); return Reflect.has(t, k); },
    getPrototypeOf: (t) => { tally('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
  });
}

test('every object, shared or not, is read once per call, and no get or has trap runs', () => {
  const counts = new Map();
  const shared = counted(['rounded-borders', 'svg-images'], counts);
  const one = counted({ id: 'one', features: shared }, counts), two = counted({ id: 'two', features: shared }, counts);
  const input = counted({ surface: 'mail', features: shared, blocks: counted([one, two, one], counts) }, counts);
  const plainShared = ['rounded-borders', 'svg-images'];
  const plain = { surface: 'mail', features: plainShared,
    blocks: [{ id: 'one', features: plainShared }, { id: 'two', features: plainShared }, { id: 'one' }] };
  assert.deepEqual(evaluateMailMatrix(input), evaluateMailMatrix(plain));
  for (const [name, count] of counts) {
    assert.ok(!name.startsWith('get:') && !name.startsWith('has:'), `${name} ran`);
    const times = { ownKeys: 2, getPrototypeOf: 3, 'describe:length': 2, 'describe:0': 2, 'describe:1': 2,
      'describe:id': 2, 'describe:features': 3 };
    assert.equal(count, times[name] ?? 1, name);
  }
  assert.equal(counts.get('describe:html'), 1);
});

test('a planted prototype member supplies nothing, and an accessor is never called', () => {
  const fail = { configurable: true, get() { assert.fail('prototype getter ran'); } };
  const names = ['surface', 'features', 'blocks', 'html', 'id'];
  const expected = evaluateMailMatrix(checkpoint());
  try {
    for (let i = 0; i < names.length; i++) Object.defineProperty(Object.prototype, names[i], fail);
    assert.deepEqual(evaluateMailMatrix(checkpoint()), expected);
    assert.deepEqual(codes({ __proto__: { surface: 'web' } }), refusedInput);
  } finally {
    for (let i = 0; i < names.length; i++) delete Object.prototype[names[i]];
  }
  const getter = { enumerable: true, get() { assert.fail('getter ran'); } };
  assert.deepEqual(codes(Object.defineProperty({}, 'surface', getter)), ['all mail-surface surface']);
  assert.deepEqual(codes({ features: Object.defineProperty(['x'], 0, getter) }).slice(0, 1),
    ['all mail-feature features[0]']);
});

test('a throwing or revoked proxy is refused as data, with the code of where it sits', () => {
  const boom = () => { throw new Error('trap ran'); };
  const hostile = new Proxy({}, { getPrototypeOf: boom, ownKeys: boom, getOwnPropertyDescriptor: boom });
  const hostileList = new Proxy([], { ownKeys: boom, getOwnPropertyDescriptor: boom });
  const { proxy: revoked, revoke } = Proxy.revocable([], {});
  revoke();
  const thrown = new Proxy({ surface: 'email' }, { getOwnPropertyDescriptor: (t, k) =>
    k === 'features' ? boom() : Reflect.getOwnPropertyDescriptor(t, k) });
  for (const value of [hostile, revoked, thrown]) assert.deepEqual(codes(value), refusedInput);
  for (const value of [hostileList, revoked]) {
    assert.deepEqual(codes({ features: value }).slice(0, 1), ['all mail-feature-list features']);
    assert.deepEqual(codes({ blocks: value }).slice(0, 1), ['all mail-block-list blocks']);
    assert.deepEqual(codes({ blocks: [{ id: 'a', features: value }] }).slice(0, 1),
      ['all mail-feature-list blocks[0].features']);
    assert.deepEqual(codes({ blocks: [value] }).slice(0, 1), ['all mail-block-id blocks[0]']);
  }
  assert.deepEqual(codes({ blocks: [hostile] }).slice(0, 1), ['all mail-block-id blocks[0]']);
  const badId = new Proxy({ id: 'a' }, { getOwnPropertyDescriptor: boom });
  assert.deepEqual(codes({ blocks: [badId] }).slice(0, 1), ['all mail-block-id blocks[0]']);
});

test('a callable proxy is refused before one of its traps runs', () => {
  const ran = { traps: 0 }, traps = {};
  for (const name of ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'get', 'has', 'apply']) {
    traps[name] = () => { ran.traps++; return undefined; };
  }
  const callable = new Proxy(function checkpoint() {}, traps);
  assert.deepEqual(codes(callable), refusedInput);
  assert.deepEqual(codes({ features: callable }).slice(0, 1), ['all mail-feature-list features']);
  assert.deepEqual(codes({ blocks: callable }).slice(0, 1), ['all mail-block-list blocks']);
  assert.deepEqual(codes({ blocks: [callable] }).slice(0, 1), ['all mail-block-id blocks[0]']);
  assert.deepEqual(codes({ features: [callable] }).slice(0, 1), ['all mail-feature features[0]']);
  assert.equal(ran.traps, 0);
});

test('a list is checked key by key against its own length before an item is described', () => {
  const run = (target, keys, at = 'features') => {
    const described = [];
    const list = new Proxy(target, { ownKeys: () => keys,
      getOwnPropertyDescriptor: (t, k) => {
        described.push(String(k));
        return Reflect.getOwnPropertyDescriptor(t, k);
      } });
    return { found: codes(at === 'features' ? { features: list } : { blocks: list }).slice(0, 1), described };
  };
  const list = 'all mail-feature-list features';
  assert.deepEqual(run(['custom-fonts', 'svg-images'], ['0', '1', '5', 'length']), { found: [list],
    described: ['length'] });
  assert.deepEqual(run(['custom-fonts'], ['0', 'length', 'entries']), { found: [list], described: [] });
  assert.deepEqual(run(['custom-fonts'], ['0', 'length', Symbol('x')]), { found: [list], described: [] });
  assert.deepEqual(run(['custom-fonts'], ['00', 'length']), { found: [list], described: [] });
  assert.deepEqual(run(['custom-fonts', 'svg-images'], ['1', 'length']),
    { found: ['all mail-feature features[0]'], described: ['length'] });
  assert.deepEqual(run([{ id: 'a' }, { id: 'b' }], ['1', 'length'], 'blocks'),
    { found: ['all mail-block-id blocks[0]'], described: ['length'] });
  const huge = [];
  huge.length = 0xffffffff;
  assert.deepEqual(run(huge, ['length']), { found: ['all mail-feature features[0]'], described: ['length'] });
  // A listed key with no descriptor refuses the list.
  const missing = new Proxy(['custom-fonts', 'svg-images'], { getOwnPropertyDescriptor: (t, k) =>
    k === '1' ? undefined : Reflect.getOwnPropertyDescriptor(t, k) });
  assert.deepEqual(codes({ features: missing }).slice(0, 1), [list]);
  // Items sit at their own index, whatever the key order.
  const reordered = new Proxy(['rounded-borders', 'svg-images'], { ownKeys: () => ['1', 'length', '0'] });
  assert.deepEqual(evaluateMailMatrix({ features: reordered }),
    evaluateMailMatrix({ features: ['rounded-borders', 'svg-images'] }));
});

test('a huge input stops on the call budget, and a trap cannot end the call with its own throw', () => {
  const many = { features: Array.from({ length: STEPS }, () => 'custom-fonts') };
  const result = evaluateMailMatrix(many);
  assert.deepEqual(keysOf(result), refusedInput);
  assert.match(result.blockers[0].message, new RegExp(`over ${STEPS} reads`));
  assert.deepEqual(result.clients, []);
  for (const thrown of [result.blockers[0], new RangeError('stop'), { message: 'stop' }]) {
    const replay = new Proxy({}, { getPrototypeOf() { throw thrown; } });
    assert.deepEqual(codes(replay), refusedInput);
    const list = new Proxy([], { ownKeys() { throw thrown; } });
    assert.deepEqual(codes({ features: list }).slice(0, 1), ['all mail-feature-list features']);
  }
});

test('memo hits are charged: a shared feature list costs its whole read each time a block meets it', () => {
  const counts = new Map(), items = 1000;
  const shared = counted(Array.from({ length: items }, () => 'rounded-borders'), counts);
  const input = (blocks) => ({ blocks: Array.from({ length: blocks }, (_, i) => ({ id: `b${i}`, features: shared })) });
  // The checkpoint and its four keys, the block list's keys and items, and per block its id, its features and the
  // shared list's keys and items. Read once, all of it stays far under the budget.
  const cost = (blocks) => 6 + 2 * blocks + blocks * (2 + 2 * items + 1);
  let edge = 1;
  while (cost(edge + 1) <= STEPS) edge++;
  const unique = 6 + 2 * edge + 2 * edge + (2 * items + 1);
  assert.ok(unique * 20 < STEPS, `${unique} unique reads`);
  const fits = evaluateMailMatrix(input(edge));
  assert.equal(fits.surface, 'email');
  assert.equal(fits.warnings.length, edge);
  assert.equal(counts.get('ownKeys'), 1);
  // Each call has its own budget: a second call at the edge fits as well.
  assert.equal(evaluateMailMatrix(input(edge)).surface, 'email');
  const over = evaluateMailMatrix(input(edge + 1));
  assert.deepEqual(keysOf(over), refusedInput);
  assert.match(over.blockers[0].message, /reads/);
  assert.equal(counts.get('ownKeys'), 3);
});

test('one list met as the message features, a block list and a block\'s features is read once', () => {
  const counts = new Map();
  const list = counted([], counts);
  const result = evaluateMailMatrix({ features: list, blocks: list, html: undefined });
  assert.deepEqual(result, evaluateMailMatrix({ features: [], blocks: [] }));
  assert.equal(counts.get('ownKeys'), 1);
  assert.equal(counts.get('describe:length'), 1);
});

test('built-ins replaced after load change nothing', () => {
  const expected = evaluateMailMatrix(checkpoint());
  const broken = () => { throw new Error('a replaced built-in ran'); };
  /** @type {[object, PropertyKey][]} */ const plants = [
    [Array.prototype, Symbol.iterator], [Array.prototype, 'entries'], [Array.prototype, 'map'],
    [Array.prototype, 'some'], [Array.prototype, 'flatMap'], [Array, 'isArray'], [Object, 'keys'],
    [Object, 'fromEntries'], [Object, 'hasOwn'], [Object, 'getOwnPropertyDescriptor'], [Object, 'create'],
    [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'getPrototypeOf'],
    [Reflect, 'defineProperty'], [String.prototype, 'trim'], [String.prototype, 'includes'],
    [Set.prototype, 'has'], [Set.prototype, 'add'], [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set'],
    [WeakMap.prototype, 'has'], [Number, 'isInteger'],
  ];
  const saved = [];
  for (let i = 0; i < plants.length; i++) saved[i] = Object.getOwnPropertyDescriptor(plants[i][0], plants[i][1]);
  const define = Object.defineProperty;
  let result;
  try {
    for (let i = 0; i < plants.length; i++) {
      define(plants[i][0], plants[i][1], { configurable: true, writable: true, value: broken });
    }
    result = evaluateMailMatrix(checkpoint());
  } catch (error) {
    result = error;
  } finally {
    for (let i = 0; i < plants.length; i++) define(plants[i][0], plants[i][1], saved[i]);
  }
  assert.deepEqual(result, expected);
  assert.deepEqual(keysOf(expected), [
    'all mail-feature features[2]', 'all mail-block-id blocks[1]', 'all mail-block-id blocks[2]', 'all mail-html html',
    'gmail-web mail-feature-unsupported blocks[0].features[0]',
    'gmail-mobile mail-feature-unsupported blocks[0].features[0]',
    'outlook-desktop mail-feature-unsupported blocks[0].features[0]',
  ]);
});
