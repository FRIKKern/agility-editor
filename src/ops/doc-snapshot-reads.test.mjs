// What doc-snapshot.js reads from a caller's snapshot: each object once per call, as own data, through built-ins
// taken at load. A hostile proxy is refused as data, a lying list before any item is described, and a call that
// would read more than STEPS values and keys is refused, memo hits included.
import assert from 'node:assert/strict';
import test from 'node:test';

const STEPS = 1000000;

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
import { encodeDocSnapshot, migrateSnapshotVersion } from './doc-snapshot.js';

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
