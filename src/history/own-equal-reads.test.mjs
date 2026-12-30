// sameOwnData reads own data only, with built-ins taken at load: a replaced built-in or a polluted prototype never
// changes an answer, a getter never runs, each object is described once per call however often it is met, a hostile
// or revoked proxy equals nothing, and a value inside itself or nested past any real point is unequal, never a throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sameOwnData } from './own-equal.js';

test('a hostile or revoked proxy, as root, item or list, equals nothing and throws nothing', () => {
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const fail = () => assert.fail('trap ran past a refusal');
  const throwing = new Proxy({}, { getPrototypeOf() { throw new Error('trap'); }, ownKeys: fail });
  const dead = revoked();
  assert.equal(sameOwnData(dead, dead), false);
  assert.equal(sameOwnData(throwing, throwing), false);
  assert.equal(sameOwnData({ a: dead }, { a: dead }), false);
  assert.equal(sameOwnData([dead], [dead]), false);
  // A list whose length is spoofed past any real one, or no number at all, equals nothing, even itself.
  const length = (/** @type {unknown} */ value) => new Proxy([], {
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, key),
  });
  for (const value of [2 ** 32 - 1, 65536, Infinity, -1, 1.5]) {
    const spoofed = length(value);
    assert.equal(sameOwnData(spoofed, spoofed), false, String(value));
    assert.equal(sameOwnData(spoofed, length(value)), false, String(value));
  }
  assert.equal(sameOwnData(length(0), []), true);
});

test('a value inside itself or nested past any real point is unequal, never a throw', () => {
  const loop = /** @type {Record<string, unknown>} */ ({ a: 1 });
  loop.self = loop;
  const other = /** @type {Record<string, unknown>} */ ({ a: 1 });
  other.self = other;
  assert.equal(sameOwnData(loop, loop), false);
  assert.equal(sameOwnData(loop, other), false);
  const ring = /** @type {unknown[]} */ ([]);
  ring.push(ring, ring);
  assert.equal(sameOwnData(ring, ring), false);
  /** @param {number} depth */
  const nested = (depth) => {
    let value = /** @type {unknown} */ ({ end: true });
    for (let i = 0; i < depth; i += 1) value = i % 2 ? { in: value } : [value];
    return value;
  };
  assert.equal(sameOwnData(nested(200), nested(200)), true);
  assert.equal(sameOwnData(nested(300), nested(300)), false);
  assert.equal(sameOwnData(nested(100_000), nested(100_000)), false);
  // A tree that shares one node at every level is compared once per pair and depth, not once per path.
  let shared = /** @type {unknown} */ ({ leaf: 1 });
  for (let i = 0; i < 200; i += 1) shared = { l: shared, r: shared };
  assert.equal(sameOwnData(shared, shared), true);
});
