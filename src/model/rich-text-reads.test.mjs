// Rich values are read as own data: no prototype supplies a key, a words value or a stack entry, a list length is
// read once and must be one, no page-replaceable prototype member runs, and a hostile proxy reads as no words.
import assert from 'node:assert/strict';
import test from 'node:test';
import { richText } from './rich-text.js';

/** Runs `run` with `key` defined on `proto` as `desc` and takes it off again whatever happens. An index planted on
 * Array.prototype grows its length, so that is put back too. Returns what `run` returned, to assert once clean.
 * @template T @param {object} proto @param {PropertyKey} key @param {PropertyDescriptor} desc @param {() => T} run
 * @returns {T} */
function polluted(proto, key, desc, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ configurable: true, enumerable: false, ...desc }));
  try {
    return run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
const RUNS = () => [{ text: 'One ' }, { content: [{ type: 'text', value: 'two' }] }];

test('an accessor is no data, and its key never reads Object.prototype.value', () => {
  let runs = 0;
  const node = { get text() { runs += 1; return 'Getter'; } };
  const list = [{ text: 'A' }];
  Object.defineProperty(list, 1, { get: () => { runs += 1; return 'Getter'; }, enumerable: true });
  const got = polluted(Object.prototype, 'value', { value: 'Leaked', writable: true },
    () => [richText(node), richText({ heading: node }), richText(list), richText({ blocks: list })]);
  assert.deepEqual(got, ['', '', 'A', 'A '], 'an accessor index is no block, so it adds no space either');
  assert.equal(runs, 0);
});

test('no stack entry reads Object.prototype.leave or Object.prototype.blocks', () => {
  const keys = ['leave', 'blocks', 'node'];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const got = polluted(Object.prototype, key, { value: true, writable: true }, () => richText(RUNS()));
    assert.equal(got, 'One two', key);
  }
});

test('no index on Array.prototype supplies a stack entry, a hole or a list item', () => {
  for (let index = 0; index < 4; index += 1) {
    const got = polluted(Array.prototype, index, { get: () => ({ node: 'Planted', text: 'Planted' }), set() {} },
      () => [richText(RUNS()), richText({ blocks: [{ text: 'A' }, , { text: 'B' }] })]);
    assert.deepEqual(got, ['One two', 'A B '], `index ${index}`);
    const fixed = polluted(Array.prototype, index, { value: 'Planted', writable: false },
      () => [richText(RUNS()), richText([, 'B'])]);
    assert.deepEqual(fixed, ['One two', 'B'], `read-only index ${index}`);
  }
});

test('a list length is read once, as own data, and must be 0 to 2^32 - 1', () => {
  let gets = 0;
  const short = new Proxy(['a', 'b'], { get: (t, k) => { gets += 1; return k === 'length' ? 1 : Reflect.get(t, k); } });
  assert.equal(richText(short), 'ab', 'a get trap supplies no length');
  assert.equal(gets, 0, 'no get trap runs');
  const far = '4294967295';
  const huge = new Proxy([], {
    ownKeys: () => ['length', far],
    getOwnPropertyDescriptor: (t, k) => (k === 'length' ? { value: 2 ** 32 + 5, writable: true }
      : k === far ? { value: 'Far', enumerable: true, configurable: true, writable: true } : undefined),
    get: (t, k) => (k === 'length' ? 2 ** 32 + 5 : k === far ? 'Far' : undefined),
  });
  assert.equal(richText(huge), '', 'an over-long list has no words, not even past index 2^32 - 2');
  assert.equal(richText({ blocks: huge, text: 'Text' }), '', 'and it is still a list, never the text path');
});

test('a blocks list length is read once, so an invalid first length never turns valid', () => {
  let reads = 0;
  const blocks = new Proxy(['Leaked'], {
    getOwnPropertyDescriptor(target, key) {
      const prop = Reflect.getOwnPropertyDescriptor(target, key);
      if (key === 'length' && prop && (reads += 1) === 1) prop.value = 2 ** 32;
      return prop;
    },
  });
  assert.equal(richText({ blocks }), '');
  assert.equal(reads, 1);
});

test('each item of a list is read once, and a non-enumerable index is no item', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const list = new Proxy(['a', 'b', 'c'], {
    getOwnPropertyDescriptor: (t, k) => {
      reads[String(k)] = (reads[String(k)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  assert.equal(richText(list), 'abc');
  assert.deepEqual(reads, { length: 1, 0: 1, 1: 1, 2: 1 });
  const hidden = ['a', 'b'];
  Object.defineProperty(hidden, 0, { value: 'Hidden', enumerable: false });
  assert.equal(richText(hidden), 'b');
  assert.equal(richText({ blocks: hidden }), 'b ');
});

test('a sparse list is walked by its own keys, in index order, never index by index up to its length', () => {
  let reads = 0;
  const sparse = ['A'];
  sparse[9] = 'B';
  sparse.length = 2 ** 20;
  const list = new Proxy(sparse, {
    ownKeys: () => ['9', 'length', '0', 'x'],
    getOwnPropertyDescriptor: (t, k) => { reads += 1; return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  assert.equal(richText(list), 'AB');
  assert.ok(reads < 5, `${reads} reads`);
});

test('a hostile or revoked proxy anywhere reads as no words and never throws', () => {
  const values = [throwing({}), throwing([]), revoked(), { text: throwing({}) }, { content: throwing([]) },
    { blocks: throwing([]) }, [throwing({}), throwing([])], { type: 'text', value: throwing({}) },
    { content: [revoked(), { text: revoked() }] }];
  for (let i = 0; i < values.length; i += 1) assert.equal(richText(values[i]), '', `value ${i}`);
  assert.equal(richText([throwing({}), { text: 'Kept' }, revoked()]), 'Kept', 'the words around it remain');
  assert.equal(richText({ blocks: revoked(), text: 'Text' }), 'Text', 'a revoked proxy is no blocks list');
});

test('no Array, RegExp or Set prototype member a page can replace runs', () => {
  /** @type {[object, PropertyKey][]} */
  const members = [[Array.prototype, Symbol.iterator], [Array.prototype, 'push'], [Array.prototype, 'pop'],
    [Array.prototype, 'reverse'], [Array.prototype, 'join'], [Array.prototype, 'map'], [Array.prototype, 'filter'],
    [Array.prototype, 'sort'], [Array.prototype, 'includes'], [RegExp.prototype, 'exec'], [RegExp.prototype, 'test'],
    [Set.prototype, 'has'], [Set.prototype, 'add'], [Set.prototype, 'delete'], [String.prototype, 'trim']];
  const node = { type: 'text', value: 'Again' };
  const loop = { content: /** @type {unknown[]} */ ([node, { blocks: RUNS() }]) };
  loop.content[2] = loop;
  for (let i = 0; i < members.length; i += 1) {
    const proto = members[i][0], key = members[i][1];
    const original = /** @type {Function} */ (Reflect.get(proto, key));
    let calls = 0;
    const got = polluted(proto, key, { writable: true, value: function counted(/** @type {unknown[]} */ ...args) {
      calls += 1;
      return Reflect.apply(original, this, args);
    } }, () => richText(loop));
    assert.equal(got, 'AgainOne  two ', String(key));
    assert.equal(calls, 0, `${String(key)} ran ${calls} times`);
  }
});
