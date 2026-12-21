import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './import-fe.js';
import { OpRefused } from './place.js';

/** Each export, taking caller data of any shape, as page code may pass it.
 * @template {(...args: never[]) => unknown} F @param {F} fn */
const loose = (fn) => /** @type {(...args: unknown[]) => ReturnType<F>} */ (/** @type {unknown} */ (fn));
const importFluidSection = loose(typed.importFluidSection), auditFluidImport = loose(typed.auditFluidImport);

/** @param {number} a @param {number} b @param {number} c @param {number} d */
const grid = (a, b, c, d) => ({ rowStart: a, colStart: b, rowEnd: c, colEnd: d });
const source = () => ({ id: 's', variant: 'inset', blocks: [
  { id: 'a', type: 'figure', src: 'a.png', label: 'L', wide: { ...grid(1, 1, 3, 5), focal: [0.5, 0.5] } },
  { id: 'b', type: 'paragraph', wide: grid(2, 1, 4, 5), compact: grid(1, 1, 2, 9) },
] });
const expected = JSON.stringify(importFluidSection(source()));
/** @param {() => unknown} run */
const refusal = (run) => assert.throws(run, (/** @type {unknown} */ error) => error instanceof OpRefused &&
  Object.getPrototypeOf(error) === OpRefused.prototype && /** @type {OpRefused} */ (error).code === 'fluid-import');

/** A proxy over `target` that logs every trap and lets each through. @param {object} target @param {string[]} log */
function logged(target, log) {
  /** @type {ProxyHandler<object>} */ const handler = {};
  for (const trap of ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'apply', 'construct',
    'defineProperty', 'set', 'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf']) {
    handler[trap] = (/** @type {unknown[]} */ ...args) => {
      log.push(typeof args[1] === 'symbol' ? `${trap} symbol` : `${trap} ${String(args[1] ?? '')}`);
      return /** @type {Function} */ (Reflect[trap])(...args);
    };
  }
  return new Proxy(target, handler);
}

test('a proxied descriptor is read by descriptors alone: no get trap fires and each key is described once', () => {
  const log = [];
  const input = source();
  input.blocks = /** @type {typeof input.blocks} */ (logged(input.blocks, log));
  input.blocks[1].wide = /** @type {typeof input.blocks[1]['wide']} */ (logged(input.blocks[1].wide, log));
  log.length = 0;
  assert.equal(JSON.stringify(importFluidSection(input)), expected);
  assert.deepEqual(log.filter((entry) => entry.startsWith('get ')), []);
  const described = log.filter((entry) => entry.startsWith('getOwnPropertyDescriptor'));
  assert.equal(new Set(described).size, described.length);
  assert.ok(described.includes('getOwnPropertyDescriptor length'));
});

test('getters, setters and symbol or hidden accessors refuse without running', () => {
  let runs = 0;
  const accessor = { get() { runs++; return 1; }, set() { runs++; } };
  const planted = [
    (/** @type {object} */ o) => Object.defineProperty(o, 'label', { ...accessor, enumerable: true }),
    (/** @type {object} */ o) => Object.defineProperty(o, 'label', { ...accessor, enumerable: false }),
    (/** @type {object} */ o) => Object.defineProperty(o, Symbol('hidden'), { ...accessor, enumerable: false }),
    (/** @type {object} */ o) => Object.defineProperty(o, Symbol('shown'), { ...accessor, enumerable: true }),
    (/** @type {object} */ o) => Object.defineProperty(o, 'extra', { value: 1, enumerable: false }),
    (/** @type {object} */ o) => Object.defineProperty(o, Symbol.iterator, { value: 1, enumerable: false }),
  ];
  for (const plant of planted) {
    const input = source();
    plant(input.blocks[0]);
    refusal(() => importFluidSection(input));
    const options = {};
    plant(options);
    refusal(() => importFluidSection(source(), options));
    assert.equal(auditFluidImport(input).ok, false);
  }
  assert.equal(runs, 0);
});

test('revoked, throwing and callable proxies refuse as data, and a callable before any trap fires', () => {
  const log = [];
  const callable = logged(() => source(), log);
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const throwing = new Proxy({}, { ownKeys() { throw revoked.proxy; } });
  for (const value of [callable, revoked.proxy, throwing]) {
    refusal(() => importFluidSection(value));
    refusal(() => importFluidSection(source(), value));
    refusal(() => importFluidSection({ ...source(), blocks: [value] }));
    for (const audit of [auditFluidImport(value), auditFluidImport(source(), value)]) {
      assert.equal(audit.ok, false);
      assert.ok(audit.findings.length > 0);
    }
  }
  assert.deepEqual(log, []);
});

test('top-level lists, cyclic or callable lists and options lists refuse', () => {
  const cyclic = [];
  cyclic.push(cyclic);
  const callableList = new Proxy(() => [], {});
  for (const value of [[source()], cyclic, callableList, [], [[]]]) {
    refusal(() => importFluidSection(value));
    refusal(() => importFluidSection(source(), value));
    assert.equal(auditFluidImport(value).ok, false);
  }
});

test('lying lengths, holes, extra list keys and cycles refuse before the items are described', () => {
  const described = [];
  const keys = new Proxy([], { ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor: (target, key) => {
      described.push(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get: (target, key) => { described.push(`get ${String(key)}`); return Reflect.get(target, key); } });
  const extra = Object.assign([source().blocks[0]], { note: 'x' });
  const holes = [source().blocks[0], , source().blocks[1]];
  const cycle = source();
  Object.assign(cycle.blocks[0].wide, { focal: [0.5, cycle] });
  for (const blocks of [keys, extra, holes]) refusal(() => importFluidSection({ ...source(), blocks }));
  refusal(() => importFluidSection(cycle));
  const length = { [Symbol.toPrimitive]() { throw new Error('coerced'); } };
  const coerce = new Proxy([], { get: (target, key) => key === 'length' ? length : Reflect.get(target, key) });
  refusal(() => importFluidSection({ ...source(), blocks: coerce }));
  assert.deepEqual(described, ['length']);
});

test('planted prototype getters and setters never run, and a refusal is defined, never assigned', () => {
  const fired = [];
  const names = ['compact', 'focal', 'z', 'bgWidth', 'variant', 'preserveOrder', 'allowEmpty', 'wideCols', 'label',
    'href', 'items', 'rowToken', 'name', 'code', 'findings'];
  for (const name of names) {
    Object.defineProperty(Object.prototype, name, { configurable: true, get() { fired.push(`get ${name}`); },
      set(value) { fired.push(`set ${name}`); Object.defineProperty(this, name, { value, writable: true }); } });
  }
  Object.defineProperty(Array.prototype, '2', { configurable: true, set() { fired.push('set 2'); } });
  try {
    assert.equal(JSON.stringify(importFluidSection(source())), expected);
    assert.throws(() => importFluidSection({ id: 's', blocks: [] }), (/** @type {OpRefused} */ error) =>
      Object.hasOwn(error, 'code') && Object.hasOwn(error, 'findings') && Object.hasOwn(error, 'name'));
  } finally {
    for (const name of names) delete Object.prototype[name];
    delete Array.prototype['2'];
  }
  assert.deepEqual(fired, []);
});

test('replaced Array, Object and String members decide nothing', () => {
  /** @type {[object, string[]][]} */
  const members = [[Array.prototype, ['sort', 'splice', 'findIndex', 'find', 'flatMap', 'reduce', 'includes', 'some',
    'push']], [Object, ['fromEntries', 'values']], [String.prototype, ['trim', 'startsWith', 'replace']]];
  const saved = members.map(([owner, keys]) => keys.map((key) => owner[key]));
  for (const [owner, keys] of members) {
    for (const key of keys) owner[key] = () => { throw new Error(`replaced ${key}`); };
  }
  try {
    assert.equal(JSON.stringify(importFluidSection(source())), expected);
  } finally {
    members.forEach(([owner, keys], i) => keys.forEach((key, j) => { owner[key] = saved[i][j]; }));
  }
});

test('explicit undefined fields refuse, and a negative zero reads as zero', () => {
  refusal(() => importFluidSection({ ...source(), variant: undefined }));
  refusal(() => importFluidSection(source(), { preserveOrder: undefined }));
  const input = source();
  Object.assign(input.blocks[0].wide, { z: -0 });
  assert.ok(Object.is(importFluidSection(input).layout.frames.wide.places.a.z, 0));
});

test('a block with no focal and no compact box reads no planted Object.prototype focal', () => {
  const input = { id: 's', blocks: [{ id: 'a', type: 'paragraph', wide: grid(1, 1, 3, 5) }] };
  const plain = JSON.stringify(importFluidSection(input));
  let reads = 0;
  Object.defineProperty(Object.prototype, 'focal', { configurable: true, get() { reads++; return [0.25, 0.75]; } });
  try {
    assert.equal(JSON.stringify(importFluidSection(input)), plain);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'focal');
  }
  Object.defineProperty(Object.prototype, 'focal', { configurable: true, writable: true, value: [0.25, 0.75] });
  try {
    assert.equal(JSON.stringify(importFluidSection(input)), plain);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'focal');
  }
  assert.equal(reads, 0);
  assert.ok(!plain.includes('focal'));
});

test('a planted Array.prototype index never supplies or drops the refusal an audit finding gives', () => {
  const input = { id: 's', rowToken: 'bad', blocks: [{ id: 'a', type: 'paragraph', wide: grid(1, 1, 3, 5) }] };
  let genuine = '';
  assert.throws(() => importFluidSection(input), (/** @type {OpRefused} */ error) => {
    genuine = error.message;
    return error.code === 'fluid-import' && genuine.length > 0;
  });
  for (const get of [undefined, () => ({ message: 'inherited' })]) {
    Object.defineProperty(Array.prototype, '0', { configurable: true, get, set() {} });
    /** @type {unknown} */ let thrown;
    try {
      importFluidSection(input);
    } catch (error) {
      thrown = error;
    } finally {
      Reflect.deleteProperty(Array.prototype, '0');
    }
    assert.ok(thrown instanceof OpRefused);
    assert.equal(thrown.code, 'fluid-import');
    assert.ok(thrown.message === genuine || thrown.message === 'expected a valid placement section', thrown.message);
  }
});
