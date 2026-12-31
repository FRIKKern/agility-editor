// What doc-snapshot.js reads from a caller's snapshot: each object once per call, as own data, through built-ins
// taken at load. A hostile proxy is refused as data, a lying list before any item is described, and a call that
// would read more than STEPS values and keys is refused, memo hits included.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeDocSnapshot, encodeDocSnapshot, migrateSnapshotVersion } from './doc-snapshot.js';

const STEPS = 1000000;
const REFUSAL = /^Invalid document snapshot: /;

/** A proxy over `target` that counts each trap by name and key. @param {object} target @param {Record<string,
 * number>} counts @param {string} name */
function counted(target, counts, name) {
  const bump = (/** @type {string} */ key) => { counts[`${name}:${key}`] = (counts[`${name}:${key}`] ?? 0) + 1; };
  return new Proxy(target, {
    getPrototypeOf: (t) => { bump('proto'); return Reflect.getPrototypeOf(t); },
    ownKeys: (t) => { bump('keys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, key) => { bump(String(key)); return Reflect.getOwnPropertyDescriptor(t, key); },
    get: (t, key) => { bump(`get ${String(key)}`); return Reflect.get(t, key); },
  });
}

test('reads each object once per call, a subtree two members share included', () => {
  for (const run of [encodeDocSnapshot, migrateSnapshotVersion]) {
    /** @type {Record<string, number>} */ const counts = {};
    const shared = counted({ title: 'Shared', tags: counted(['a', 'b'], counts, 'tags') }, counts, 'shared');
    const doc = counted({ first: shared, second: shared, list: [shared] }, counts, 'doc');
    const out = run(counted({ doc, version: 2 }, counts, 'root'));
    assert.ok(out);
    for (const key in counts) assert.equal(counts[key], 1, `${run.name} ${key}`);
    assert.equal(Object.keys(counts).some((key) => key.includes(':get ')), false);
  }
});

test('refuses a throwing or revoked proxy as data, with an error of its own', () => {
  const thrown = new Error('trap');
  const traps = ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor'];
  for (let i = 0; i < traps.length; i++) {
    for (const target of [{ a: 1 }, ['a']]) {
      const hostile = new Proxy(target, { [traps[i]]: () => { throw thrown; } });
      for (const run of [encodeDocSnapshot, migrateSnapshotVersion]) {
        assert.throws(() => run({ doc: { hostile } }), (error) => error !== thrown && error instanceof TypeError
          && REFUSAL.test(error.message) && error.message.includes('snapshot.doc.hostile'));
      }
    }
  }
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => encodeDocSnapshot({ doc: { proxy } }), /snapshot\.doc\.proxy must be plain JSON data/);
  // A trap that throws a look-alike of anything internal is still only data.
  const sneaky = new Proxy({}, { ownKeys: () => { throw { __proto__: null }; } });
  assert.throws(() => encodeDocSnapshot({ doc: { sneaky } }), /snapshot\.doc\.sneaky must be plain JSON data/);
});

test('refuses a callable before any of its traps fires', () => {
  let fired = 0;
  const trap = () => { fired++; throw new Error('trap'); };
  const callable = new Proxy(() => {}, { getPrototypeOf: trap, ownKeys: trap, getOwnPropertyDescriptor: trap,
    get: trap, has: trap, apply: trap });
  for (const run of [encodeDocSnapshot, migrateSnapshotVersion]) {
    assert.throws(() => run({ doc: { callable } }), /snapshot\.doc\.callable must be plain JSON data/);
  }
  assert.equal(fired, 0);
});

test('refuses a list whose own keys lie before describing any item', () => {
  let described = 0;
  /** @param {unknown[]} target @param {(string | symbol)[]} keys */
  const lying = (target, keys) => new Proxy(target, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: (t, key) => {
      if (key !== 'length') described++;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const lists = [
    lying(['a'], ['length', '5']), // an index past the length, the count still length + 1
    lying(['a', 'b'], ['0', 'length', 'x']), // a stray key in place of index 1
    lying(['a', 'b'], ['0', 'length', Symbol.iterator]),
    lying(['a'], ['0', 'length', '01']), // not a canonical index
  ];
  for (let i = 0; i < lists.length; i++) {
    assert.throws(() => migrateSnapshotVersion({ doc: { list: lists[i] }, version: 2 }), /dense JSON array/);
  }
  assert.equal(described, 0);
  // A listed index with no descriptor refuses the list at that index.
  const missing = new Proxy(['a', 'b'], {
    getOwnPropertyDescriptor: (t, key) => (key === '1' ? undefined : Reflect.getOwnPropertyDescriptor(t, key)),
  });
  assert.throws(() => encodeDocSnapshot({ doc: { missing } }), /snapshot\.doc\.missing\[1\] needs enumerable data/);
});

/** What the reader charges for `value`, each object's cost counted once: a visit, its own keys, its members.
 * @param {unknown} value @param {Map<object, number>} [seen] @returns {number} */
function cost(value, seen = new Map()) {
  if (value === null || typeof value !== 'object') return 1;
  if (seen.has(value)) return /** @type {number} */ (seen.get(value));
  const keys = Reflect.ownKeys(value);
  let total = 1 + keys.length;
  for (const key of keys) if (key !== 'length' || !Array.isArray(value)) total += cost(value[key], seen);
  seen.set(value, total);
  return total;
}

/** Levels of objects, each naming the next twice: few own keys, and 2^levels memo hits at the bottom.
 * @param {number} levels */
function chain(levels) {
  /** @type {object} */ let node = {};
  for (let i = 0; i < levels; i++) node = { a: node, b: node };
  return node;
}

/** A snapshot the reader charges exactly `total` for. @param {number} total */
function charged(total) {
  /** @type {Record<string, unknown>} */ const doc = {};
  let left = total - 5; // the root's visit, its two keys, the doc's visit and the version's
  if (left % 2) { doc.odd = []; left -= 3; }
  for (let levels = 20; levels >= 0; levels--) {
    const each = 4 * 2 ** levels - 2; // the key, then the chain
    while (left >= each) { doc[`c${levels}-${left}`] = chain(levels); left -= each; }
  }
  const snapshot = { doc, version: 2 };
  assert.equal(cost(snapshot), total);
  return snapshot;
}

test('charges memo hits to one budget per call, and refuses one read past it', () => {
  const edge = charged(STEPS), over = charged(STEPS + 1);
  // Own keys, descriptors and primitives alone are far under the budget: the memo hits carry it.
  let unique = 0;
  const seen = new Set(), walk = (/** @type {unknown} */ value) => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    unique += 2 * Reflect.ownKeys(value).length + 1;
    for (const key of Reflect.ownKeys(value)) if (key !== 'length') walk(value[key]);
  };
  walk(edge);
  assert.ok(unique < STEPS / 100, `${unique} unique reads`);
  assert.doesNotThrow(() => migrateSnapshotVersion(edge, 2));
  assert.throws(() => migrateSnapshotVersion(over, 2), /snapshot is over 1000000 reads/);
  assert.throws(() => encodeDocSnapshot(over), /snapshot is over 1000000 reads/);
  // Each call has its own budget: the edge still passes after a refusal.
  assert.doesNotThrow(() => migrateSnapshotVersion(edge, 2));
});

test('names the same too-deep member when a subtree read shallow is reused deep', () => {
  /** @param {number} levels */
  const nest = (levels) => { let node = {}; for (let i = 0; i < levels; i++) node = { n: node }; return node; };
  const shared = nest(20);
  const deep = { deep: nest(120) };
  let tail = deep.deep;
  while (Object.keys(tail).length) tail = tail.n;
  tail.n = shared;
  const message = (/** @type {object} */ snapshot) => {
    try {
      migrateSnapshotVersion({ ...snapshot, version: 2 });
    } catch (error) {
      return /** @type {Error} */ (error).message;
    }
    return 'passed';
  };
  const reused = message({ doc: { a: shared, b: deep } });
  assert.match(reused, /is nested too deeply$/);
  assert.equal(reused, message({ doc: { a: nest(20), b: JSON.parse(JSON.stringify(deep)) } }));
  assert.equal(message({ doc: nest(126) }), 'passed');
  assert.match(message({ doc: nest(127) }), /nested too deeply/);
});

test('a reused subtree too tall for its place is refused for depth before the budget', () => {
  // Its first walk costs over half the budget, so a second walk to the deep member would run out of reads first.
  const nest = (/** @type {number} */ levels, /** @type {object} */ end) => {
    let node = end;
    for (let i = 0; i < levels; i++) node = { n: node };
    return node;
  };
  const shared = { a: chain(17), z: nest(40, {}) };
  assert.ok(cost(shared) > STEPS / 2);
  const snapshot = { doc: { a: shared, b: { deep: nest(101, shared) } }, version: 2 };
  const member = `snapshot.doc.b.deep${'.n'.repeat(101)}.z${'.n'.repeat(23)}`;
  assert.throws(() => migrateSnapshotVersion(snapshot), {
    message: `Invalid document snapshot: ${member} is nested too deeply`,
  });
});

test('keeps its result when page code replaces the built-ins it would use', () => {
  const snapshot = { doc: { id: 'draft', sections: [{ id: 's', blocks: [{ id: 'b', type: 'paragraph' }],
    layout: { frames: { wide: { places: { b: { area: [1, 1, 2, 2] } } } } } }], z: [3, 1, 2], 10: 'ten' },
  surfaces: { mail: { preheader: 'Hi' }, web: { frame: 'wide' } }, version: 1 };
  const encoded = encodeDocSnapshot(snapshot), migrated = JSON.stringify(migrateSnapshotVersion(snapshot));
  const typed = Object.getPrototypeOf(Uint8Array.prototype);
  const broken = () => { throw new Error('replaced'); };
  /** @type {[object, PropertyKey][]} */ const members = [
    [Array.prototype, 'sort'], [Array.prototype, 'map'], [Array.prototype, 'join'], [Array.prototype, 'forEach'],
    [Array.prototype, Symbol.iterator], [Array, 'isArray'], [Array, 'from'], [Set.prototype, 'has'],
    [Set.prototype, 'add'], [Map.prototype, 'set'], [Map.prototype, 'has'], [JSON, 'stringify'], [JSON, 'parse'],
    [Object, 'hasOwn'], [Object, 'entries'], [Object, 'fromEntries'], [Object, 'getPrototypeOf'],
    [Object, 'getOwnPropertyDescriptor'], [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'],
    [Number, 'isFinite'], [Number.prototype, 'toString'], [String.prototype, 'padStart'], [Math, 'ceil'],
    [TextEncoder.prototype, 'encode'], [Uint8Array.prototype, 'set'], [typed, 'set'], [typed, Symbol.iterator],
    [typed, 'buffer'], [typed, 'length'], [DataView.prototype, 'getUint32'], [DataView.prototype, 'setUint32'],
  ];
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = [];
  let after, again, decoded;
  try {
    for (let i = 0; i < members.length; i++) saved[i] = Reflect.getOwnPropertyDescriptor(members[i][0], members[i][1]);
    for (let i = 0; i < members.length; i++) {
      Reflect.defineProperty(members[i][0], members[i][1], { get: broken, configurable: true });
    }
    // A planted id would otherwise name every block without one, and let its __proto__ places key through.
    Reflect.defineProperty(Object.prototype, 'id', { value: '__proto__', configurable: true, writable: true });
    after = encodeDocSnapshot(snapshot);
    again = migrateSnapshotVersion(snapshot);
    decoded = decodeDocSnapshot(after);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'id');
    for (let i = 0; i < members.length; i++) {
      const slot = saved[i];
      if (slot) Reflect.defineProperty(members[i][0], members[i][1], slot);
      else Reflect.deleteProperty(members[i][0], members[i][1]);
    }
  }
  assert.equal(after, encoded);
  assert.equal(JSON.stringify(again), migrated);
  assert.equal(JSON.stringify(decoded), migrated);
});

test('refuses a __proto__ places key for a block with no own id, even when a prototype plants one', () => {
  const text = '{"doc":{"sections":[{"blocks":[{"type":"x"}],"layout":{"frames":{"sm":{"places":'
    + '{"__proto__":{"area":[1,1,2,2]}}}}}}]},"version":2}';
  try {
    Reflect.defineProperty(Object.prototype, 'id', { value: '__proto__', configurable: true, writable: true });
    assert.throws(() => migrateSnapshotVersion(JSON.parse(text)), /unsafe key/);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'id');
  }
});
