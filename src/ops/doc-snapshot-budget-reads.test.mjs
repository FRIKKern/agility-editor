import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './doc-snapshot-read.js';
import { encodeDocSnapshot, migrateSnapshotVersion } from './doc-snapshot.js';

// Every visit, every own key and every memo hit is charged to the call's own budget, and a shared subtree's depth is
// checked each time it is met, so neither reuse nor traversal order slips past STEPS or DEPTH.

/** @param {string} pattern */
const refused = (pattern) => new RegExp(`^TypeError: Invalid document snapshot: ${pattern}`);

test('memo hits alone drive a call past its budget, while every read and primitive stays well under it', () => {
  /** @type {Record<string, number>} */ const shared = {};
  const keys = 100, refs = 6000;
  for (let i = 0; i < keys; i++) shared[`k${i}`] = i;
  // Once: root, doc, list and their keys, each item, the shared keys and values; each memo hit charges it again.
  const once = 2 + 2 + (refs + 1) + refs + keys + keys, again = (refs - 1) * (1 + keys + keys);
  assert.ok(once * 50 < STEPS && once + again > STEPS);
  const snapshot = { doc: { list: Array(refs).fill(shared) } };
  const over = refused(`snapshot\\.doc\\.list\\[\\d+\\]\\S* is over ${STEPS} reads`);
  assert.throws(() => encodeDocSnapshot(snapshot), over);
  assert.throws(() => migrateSnapshotVersion({ ...snapshot, version: 2 }), refused('\\S+ is over'));
  assert.equal(JSON.parse(encodeDocSnapshot({ doc: { list: Array(50).fill(shared) } })).snapshot.doc.list.length, 50);
});

test('primitives and listed keys are charged too', () => {
  const zeros = Array(Math.ceil(STEPS / 2) + 1).fill(0);
  assert.throws(() => encodeDocSnapshot({ doc: { zeros } }), refused(`\\S+ is over ${STEPS} reads`));
});

test('one call\'s budget stop never ends another, a call made inside a trap included', () => {
  const huge = { doc: { zeros: Array(STEPS + 1).fill(0) } };
  let inner = '';
  const host = new Proxy({ ok: true }, { getPrototypeOf(target) {
    try { encodeDocSnapshot(huge); } catch (error) { inner = error instanceof TypeError ? error.message : 'other'; }
    return Reflect.getPrototypeOf(target);
  } });
  assert.equal(JSON.parse(encodeDocSnapshot({ doc: host })).snapshot.doc.ok, true);
  assert.match(inner, /^Invalid document snapshot: snapshot\.doc\.zeros is over/);
});

test('a shared subtree met deeper the second time is refused at its deepest object', () => {
  /** @type {Record<string, unknown>} */ let chain = { end: 1 };
  for (let i = 1; i < DEPTH - 2; i++) chain = { n: chain };
  assert.ok(encodeDocSnapshot({ doc: { a: chain } }));
  let path = 'snapshot\\.doc\\.b\\.c\\.d';
  for (let i = 0; i < DEPTH - 4; i++) path += '\\.n';
  assert.throws(() => encodeDocSnapshot({ doc: { a: chain, b: { c: { d: chain } } } }),
    refused(`${path} is nested too deeply$`));
});
