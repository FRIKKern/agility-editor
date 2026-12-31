// Each call reads its schemas, blocks, renames, ledger, options and plan once, as own JSON data, through one memo:
// no getter or `get` trap runs, no key Object.prototype holds is read, no built-in a page replaces is called, and a
// callable, revoked or lying value is refused with the code of where it sits, never with a trap's own error.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySchemaMigration, createFieldFromBlock, diffFieldSchemas, planSchemaMigration, validateFieldSchema,
} from './field-schema.js';
import { BAD, reader } from './field-schema-read.js';

/** @typedef {import('./field-schema.js').DynamicField} Field */
/** @param {string} name @param {Field['type']} [type] @returns {Field} */
const field = (name, type = 'string') => ({ name, type, title: name });
/** @param {...Field} fields */
const schema = (...fields) => ({ type: 'page', fields });
/** @param {unknown} value */
const codes = (value) => validateFieldSchema(value).map(({ code }) => code);

/** A fresh case: two schemas sharing a field, nested blocks, a rename, and a ledger that replaces a value. */
function scene() {
  const shared = { ...field('count', 'number'), constraints: { min: 0 } };
  const before = schema(field('hero.title'), shared, field('note'));
  const link = { ...field('link', 'url'), default: 'https://example.com/a' };
  const photo = { ...field('photo', 'image'), default: { src: '/a.png', alt: 'A' } };
  const after = schema(field('hero.heading', 'text'), shared, field('score', 'number'), link, photo);
  const blocks = [
    { id: 'a', type: 'heading', heading: 'Hi', binding: { field: 'hero.title', mode: 'text' } },
    { id: 's', type: 'section', layout: { frames: { wide: { area: [1, 1, 2, 2] } } }, blocks: [
      { id: 'b', type: 'counter', content: 2, binding: { field: 'count' } },
      { id: 'c', type: 'text', text: 'Note', binding: { field: 'note' } },
    ] },
  ];
  const opts = { renames: { 'hero.title': 'hero.heading' }, ledger: [{ blockId: 'c', from: 'note', to: null }] };
  return { before, after, blocks, opts };
}

/** @param {ReturnType<typeof scene>} input */
function run({ before, after, blocks, opts }) {
  const plan = planSchemaMigration(before, after, blocks, opts);
  const applied = applySchemaMigration(before, blocks, plan);
  const diff = diffFieldSchemas(before, after, blocks, opts.renames);
  return { plan, applied, diff, found: validateFieldSchema(after) };
}

/** Wraps every object below `value` in a proxy that counts its reads into `tally`, keeping shared objects shared.
 * @template T @param {T} value @param {{ reads: Map<object, Map<PropertyKey, number>>, other: number }} tally
 * @param {WeakMap<object, object>} [made] @returns {T} */
function watched(value, tally, made = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (made.has(value)) return /** @type {T} */ (made.get(value));
  const target = /** @type {Record<string, unknown>} */ (Array.isArray(value) ? [] : {});
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      const reads = tally.reads.get(t) ?? new Map();
      tally.reads.set(t, reads.set(key, (reads.get(key) ?? 0) + 1));
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    get(t, key, receiver) {
      tally.other += 1;
      return Reflect.get(t, key, receiver);
    },
    has(t, key) {
      tally.other += 1;
      return Reflect.has(t, key);
    },
  });
  made.set(value, proxy);
  for (const [key, item] of Object.entries(value)) target[key] = watched(item, tally, made);
  return /** @type {T} */ (proxy);
}

test('each own key is described once per call, shared objects included, and no get trap runs', () => {
  const plain = run(scene());
  for (const call of ['plan', 'diff']) {
    const tally = { reads: new Map(), other: 0 }, made = new WeakMap(), input = scene();
    const before = watched(input.before, tally, made), after = watched(input.after, tally, made);
    const blocks = watched(input.blocks, tally, made), opts = watched(input.opts, tally, made);
    const renames = watched(input.opts.renames, tally, made);
    const result = call === 'plan' ? planSchemaMigration(before, after, blocks, opts)
      : diffFieldSchemas(before, after, blocks, renames);
    assert.deepEqual(result, plain[call]);
    assert.equal(tally.other, 0);
    for (const reads of tally.reads.values()) for (const count of reads.values()) assert.equal(count, 1);
  }
});

/** Runs `check` with `key` on Object.prototype, and always removes it again. @param {string} key
 * @param {unknown} value @param {() => void} check */
function polluted(key, value, check) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  try { check(); } finally { Reflect.deleteProperty(Object.prototype, key); }
  assert.equal(Object.hasOwn(Object.prototype, key), false);
}

test('a bound or a child list Object.prototype holds never changes a diff or a migration', () => {
  const before = schema({ ...field('count', 'number'), constraints: { min: 0 } });
  const after = schema(field('count', 'number'));
  polluted('min', 5, () => assert.deepEqual(diffFieldSchemas(before, after, []).changes, []));
  const plain = run(scene());
  polluted('blocks', [], () => assert.deepEqual(run(scene()), plain));
  polluted('binding', { field: 'note' }, () => assert.deepEqual(run(scene()), plain));
});

/** @type {[object, string][]} */
const PLACES = [
  [Array.prototype, 'map'], [Array.prototype, 'entries'], [Array.prototype, 'sort'], [Array.prototype, 'some'],
  [Array.prototype, 'slice'], [Array.prototype, 'pop'], [Array.prototype, 'find'], [Array.prototype, 'reduceRight'],
  [Object, 'entries'], [Object, 'assign'], [Object, 'getPrototypeOf'], [Object, 'keys'], [Reflect, 'ownKeys'],
  [Reflect, 'getOwnPropertyDescriptor'], [Set.prototype, 'has'], [Set.prototype, 'add'], [Map.prototype, 'set'],
  [Map.prototype, 'has'], [Map.prototype, 'delete'], [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set'],
  [JSON, 'stringify'], [globalThis, 'structuredClone'], [Number, 'isFinite'], [Number, 'isSafeInteger'],
  [String.prototype, 'trim'], [RegExp.prototype, 'test'], [URL, 'canParse'],
];

test('a page that replaces Array, Object, Reflect, Set, Map, WeakMap, JSON or Number members changes nothing', () => {
  const plain = run(scene());
  const saved = PLACES.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  let calls = 0, result;
  try {
    for (let i = 0; i < PLACES.length; i++) {
      Object.defineProperty(PLACES[i][0], PLACES[i][1], { configurable: true, writable: true,
        value() { calls += 1; throw new Error('a replaced built-in ran'); } });
    }
    result = run(scene());
  } finally {
    for (let i = 0; i < PLACES.length; i++) Object.defineProperty(PLACES[i][0], PLACES[i][1], saved[i]);
  }
  assert.equal(calls, 0);
  assert.deepEqual(result, plain);
});

test('a callable proxy is refused with its code before any of its traps fires', () => {
  let traps = 0;
  const count = () => { traps += 1; };
  const handler = Object.fromEntries(['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf',
    'apply', 'construct', 'isExtensible', 'defineProperty', 'set', 'deleteProperty', 'preventExtensions']
    .map((trap) => [trap, (/** @type {unknown[]} */ ...args) => {
      count();
      return Reflect.apply(Reflect[trap], Reflect, args);
    }]));
  /** @returns {never} */
  const callable = () => /** @type {never} */ (/** @type {unknown} */ (new Proxy(function hostile() {}, handler)));
  const s = schema(field('a'));
  const block = [{ id: 'x', type: 'heading', heading: 'Hi' }];
  assert.deepEqual(codes(callable()), ['schema-data']);
  assert.deepEqual(codes(schema({ ...field('a'), default: callable() })), ['schema-data']);
  assert.throws(() => diffFieldSchemas(s, s, callable()), { code: 'data' });
  assert.throws(() => diffFieldSchemas(s, s, [], callable()), { code: 'rename' });
  assert.throws(() => planSchemaMigration(s, s, [], callable()), { code: 'data' });
  assert.throws(() => applySchemaMigration(s, [], callable()), { code: 'stale-plan' });
  assert.throws(() => createFieldFromBlock(s, block, 'x', callable()), { code: 'data' });
  assert.equal(traps, 0);
});

/** @returns {never} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return /** @type {never} */ (proxy);
};
/** @returns {never} */
const throwing = () => /** @type {never} */ (new Proxy({}, { getPrototypeOf() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); } }));

test('a failure is kept in the memo: a value that cannot be read is read once per call', () => {
  let traps = 0;
  const failing = new Proxy({}, { getPrototypeOf() { traps += 1; throw new Error('trap'); } });
  const read = reader();
  assert.equal(read.json(failing, 0), BAD);
  assert.equal(traps, 1);
  assert.equal(read.json(failing, 0), BAD);
  assert.equal(traps, 1);
  assert.equal(reader().json(failing, 0), BAD);
  assert.equal(traps, 2);
});

test('a revoked or throwing value is refused with its code, never with the trap\'s error', () => {
  const s = schema(field('a'));
  for (const bad of [revoked(), throwing()]) {
    assert.deepEqual(codes(bad), ['schema-data']);
    assert.throws(() => diffFieldSchemas(s, s, [], bad), { code: 'rename' });
    assert.throws(() => diffFieldSchemas(s, s, [bad]), { code: 'data' });
    assert.throws(() => planSchemaMigration(s, s, [], { ledger: [bad] }), { code: 'data' });
  }
});

test('a list is refused on its own keys before any item is described, and no prototype fills an index', () => {
  let described = 0;
  const lying = new Proxy([], { ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor(t, key) {
      if (key !== 'length') described += 1;
      return Reflect.getOwnPropertyDescriptor(t, key);
    } });
  assert.deepEqual(codes({ type: 'page', fields: lying }), ['schema-data']);
  assert.throws(() => diffFieldSchemas(schema(), schema(), lying), { code: 'data' });
  assert.equal(described, 0);
  const plain = run(scene());
  const empty = () => planSchemaMigration(schema(), schema(), [], { renames: {}, ledger: [] });
  const quiet = empty();
  let getters = 0;
  /** @type {[object, string][]} */
  const planted = [[Array.prototype, '0'], [Array.prototype, '1'], [Array.prototype, '2'], [Object.prototype, '0']];
  let result, none;
  try {
    for (let i = 0; i < planted.length; i++) {
      Object.defineProperty(planted[i][0], planted[i][1], { configurable: true,
        get() { getters += 1; return field('x'); } });
    }
    result = run(scene());
    none = empty();
  } finally {
    for (let i = 0; i < planted.length; i++) Reflect.deleteProperty(planted[i][0], planted[i][1]);
  }
  for (let i = 0; i < planted.length; i++) assert.equal(Object.hasOwn(planted[i][0], planted[i][1]), false);
  assert.equal(getters, 0);
  assert.deepEqual(result, plain);
  assert.deepEqual(none, quiet);
});

test('a key listed with no descriptor is no property, but an own undefined is no JSON', () => {
  const ghost = new Proxy(field('a'), { ownKeys: (t) => [...Reflect.ownKeys(t), 'ghost'] });
  assert.deepEqual(codes(schema(ghost)), []);
  assert.deepEqual(codes(schema({ ...field('a'), default: undefined })), ['schema-data']);
});
