// own-read.js reads a list or a record once, by own enumerable data only, and fails closed: a stray key, a hole, an
// accessor, a claimed length past the own keys, or a trap that throws makes the value UNREADABLE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNREADABLE, ownList, ownRecord } from './own-read.js';

const throwing = () => new Proxy({}, new Proxy({}, { get: () => () => { throw undefined; } }));
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

test('ownList and ownRecord fail closed and cost what the own keys cost', () => {
  assert.deepEqual(ownList([1, 2]), [1, 2]);
  assert.deepEqual(ownList([]), []);
  const stray = Object.assign([1], { '-1': 0 });
  const past = new Proxy([1], { ownKeys: () => ['0', '1', 'length'] });
  const odd = new Proxy([1], { ownKeys: () => ['01', 'length'] });
  const symbolLength = new Proxy([1], { getOwnPropertyDescriptor: (t, k) => k === 'length'
    ? { value: { [Symbol.toPrimitive]: () => 1 }, writable: true, enumerable: false, configurable: false }
    : Reflect.getOwnPropertyDescriptor(t, k) });
  const accessor = Object.defineProperty([0], '0', { get: () => 1 });
  for (const bad of [stray, past, odd, symbolLength, accessor, throwing(), revoked(), {}, 'ab', undefined])
    assert.equal(ownList(bad), UNREADABLE);
  assert.deepEqual({ .../** @type {object} */ (ownRecord({ a: 1, __proto__: { b: 2 } })) }, { a: 1 });
  assert.equal(Object.getPrototypeOf(ownRecord({ ['__proto__']: 1 })), null);
  for (const bad of [null, 1, [], throwing(), revoked(), { get a() { return 1; } }])
    assert.equal(ownRecord(bad), UNREADABLE);
  const big = Array.from({ length: 100_000 }, (_, i) => i);
  assert.equal(/** @type {unknown[]} */ (ownList(big)).length, 100_000);
});
