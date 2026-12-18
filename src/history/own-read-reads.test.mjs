// own-read.js reads with the built-ins taken at load: a page that later replaces a Reflect, Object, Array, Number,
// RegExp or String member or the array iterator, or plants an index or a descriptor field on a prototype, changes
// nothing read, and no getter, setter or get trap runs. Every planted member is put back in a finally, and
// Array.prototype's length with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { UNREADABLE, ownEntries, ownList, ownRecord, ownSelection } from './own-read.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const { defineProperty: define, getOwnPropertyDescriptor: describe } = Object;
const ownKeys = Reflect.ownKeys, ARRAY_LENGTH = Array.prototype.length;

/** A descriptor with no prototype, so a planted Object.prototype.get or set cannot spoil it. @param {object} fields
 * @returns {PropertyDescriptor} */
const slot = (fields) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...fields });

/** Runs `read` with each [target, key, descriptor] planted, then puts every one back whatever happens.
 * Index loops only, so a planted member never runs the setup or the cleanup.
 * @template T @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => T} read @returns {T} */
function planted(plants, read) {
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = [];
  for (let i = 0; i < plants.length; i++) saved[i] = describe(plants[i][0], plants[i][1]);
  try {
    for (let i = 0; i < plants.length; i++) define(plants[i][0], plants[i][1], slot({ configurable: true,
      ...plants[i][2] }));
    return read();
  } finally {
    for (let i = 0; i < plants.length; i++) {
      const target = plants[i][0], key = plants[i][1], had = saved[i];
      delete /** @type {any} */ (target)[key];
      if (had) define(target, key, slot(had));
    }
    define(Array.prototype, 'length', slot({ value: ARRAY_LENGTH }));
  }
}

/** A replacement that counts its calls and throws. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @returns {[object, PropertyKey, PropertyDescriptor]} */
const spy = (target, key, seen) => [target, key, slot({ writable: true, value: () => {
  seen.calls++;
  throw new Error(`${String(key)} ran`);
} })];

/** An accessor that counts its runs and lends `lure`. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @param {unknown} lure @returns {[object, PropertyKey, PropertyDescriptor]} */
const trap = (target, key, seen, lure) => [target, key, slot({ get: () => { seen.calls++; return lure; },
  set: () => { seen.calls++; } })];

const SELECTION = { section: 's1', ids: ['a', 'b'] };
const ENTRY = { label: 'Moved', actor: 'person', text: false, before: SELECTION, after: null, ops: [{ op: 'move' }] };
// The values every planted check reads, with what each reads as on an untouched page.
const readAll = () => [ownList([1, 'two', null]), ownList([]), ownList([1, , 3]), ownRecord({ a: 1, b: [2] }),
  ownRecord(undefined), ownRecord([]), ownSelection(SELECTION), ownSelection({ section: 's', ids: [1] }),
  ownEntries([ENTRY, ENTRY]), ownEntries([{ ...ENTRY, actor: '' }])];
/** @param {unknown[]} answers */
const plain = (answers) => answers.map((answer) => answer !== null && typeof answer === 'object' &&
  !Array.isArray(answer) ? { ...answer } : answer);
const EXPECTED = plain(readAll());

test('an untouched page reads as it always has', () => {
  assert.deepEqual(EXPECTED, [[1, 'two', null], [], UNREADABLE, { a: 1, b: [2] }, {}, UNREADABLE,
    { section: 's1', ids: ['a', 'b'] }, UNREADABLE, [{ ...ENTRY, before: { ...SELECTION } },
      { ...ENTRY, before: { ...SELECTION } }], UNREADABLE]);
});

test('a page that replaces built-ins after load changes nothing read', () => {
  const seen = { calls: 0 };
  const answers = planted([
    spy(Reflect, 'ownKeys', seen), spy(Reflect, 'getOwnPropertyDescriptor', seen), spy(Reflect, 'defineProperty',
      seen), spy(Reflect, 'apply', seen), spy(Object, 'hasOwn', seen), spy(Object, 'create', seen),
    spy(Object, 'defineProperty', seen), spy(Object, 'getOwnPropertyDescriptor', seen), spy(Array, 'isArray', seen),
    spy(Number, 'isSafeInteger', seen), spy(globalThis, 'Number', seen), spy(RegExp.prototype, 'test', seen),
    spy(RegExp.prototype, 'exec', seen), spy(String.prototype, 'charCodeAt', seen),
    spy(Array.prototype, Symbol.iterator, seen), spy(Array.prototype, 'some', seen),
    spy(Array.prototype, 'push', seen),
  ], readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(plain(answers), EXPECTED);
});

test('an index planted on Array.prototype is never set, read or lent to a hole', () => {
  const seen = { calls: 0 };
  const answers = planted([trap(Array.prototype, '0', seen, 'lure'), trap(Array.prototype, '1', seen, 'lure')],
    readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(plain(answers), EXPECTED);
});

test('a descriptor field planted on Object.prototype spoils no read', () => {
  const seen = { calls: 0 }, accessor = Object.defineProperty([0], '0', { get: () => 1 });
  const answers = planted([
    [Object.prototype, 'get', slot({ writable: true, value: () => { seen.calls++; return 'lure'; } })],
    [Object.prototype, 'set', slot({ writable: true, value: () => { seen.calls++; } })],
    [Object.prototype, 'value', slot({ writable: true, value: 'lure' })],
    [Object.prototype, 'section', slot({ writable: true, value: 'lure' })],
    [Object.prototype, 'ids', slot({ writable: true, value: ['lure'] })],
  ], () => /** @type {const} */ ([readAll(), ownList(accessor)]));
  assert.equal(seen.calls, 0);
  assert.deepEqual([plain(answers[0]), answers[1]], [EXPECTED, UNREADABLE]);
});

test('a getter or a get trap never runs, and a proxy is read only through its descriptors', () => {
  const seen = { calls: 0 };
  const getter = { get a() { seen.calls++; return 1; } };
  /** @param {object} target */
  const watched = (target) => new Proxy(target, { get: () => { seen.calls++; return 'lure'; } });
  assert.equal(ownRecord(getter), UNREADABLE);
  assert.deepEqual({ .../** @type {object} */ (ownRecord(watched({ a: 1 }))) }, { a: 1 });
  assert.deepEqual(ownList(watched(['x', 'y'])), ['x', 'y']);
  assert.deepEqual(ownSelection(watched({ section: 's', ids: watched(['a']) })), { section: 's', ids: ['a'] });
  assert.equal(/** @type {unknown[]} */ (ownEntries(watched([watched({ ...ENTRY })]))).length, 1);
  assert.equal(seen.calls, 0);
});

test('only a canonical index below the length is an index', () => {
  /** @param {(string | symbol)[]} keys */
  const claims = (keys) => new Proxy(['x'], {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: (target, key) => key === 'length' ? describe(target, key)
      : { value: 'x', writable: true, enumerable: true, configurable: true },
  });
  for (const key of ['01', '+0', '1e0', ' 0', '0 ', '-0', '0.0', '1', '4294967295', '99999999999', ''])
    assert.equal(ownList(claims([key, 'length'])), UNREADABLE, key);
  assert.deepEqual(ownList(claims(['0', 'length'])), ['x']);
  const huge = new Proxy([], { ownKeys: () => ['length'], getOwnPropertyDescriptor: (target, key) => key === 'length'
    ? { value: 2 ** 53, writable: true, enumerable: false, configurable: false } : undefined });
  assert.equal(ownList(huge), UNREADABLE);
  assert.equal(ownKeys(/** @type {object} */ (ownRecord({ ['__proto__']: 1 }))).length, 1);
});
