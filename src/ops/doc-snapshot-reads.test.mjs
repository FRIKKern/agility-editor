// What doc-snapshot.js reads from a caller's snapshot: each object once per call, as own data, through built-ins
// taken at load. A hostile proxy is refused as data, a lying list before any item is described, and a call that
// would read more than STEPS values and keys is refused, memo hits included.
import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateSnapshotVersion } from './doc-snapshot.js';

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
