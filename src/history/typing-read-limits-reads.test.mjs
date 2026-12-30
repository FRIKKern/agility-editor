// The reader typing-batch.js reads through, on its own: it stops past STEPS or DEPTH before the read it would pay
// for, keeps a refusal so a value met again runs no trap, hands out records with no prototype, and keeps its stop
// token private to each call, so no marker a caller could forge is exported.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEPTH, STEPS, withReader } from './typing-read.js';

/** A proxy over `target` that counts each trap by name and key, in order. @param {object} target
 * @param {(keys: (string | symbol)[]) => (string | symbol)[]} [order] */
function counted(target, order = (keys) => keys) {
  /** @type {string[]} */ const log = [];
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      log.push(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { log.push('ownKeys'); return order(Reflect.ownKeys(t)); },
    get(t, key, r) { log.push(`get:${String(key)}`); return Reflect.get(t, key, r); },
    has(t, key) { log.push(`has:${String(key)}`); return Reflect.has(t, key); },
    getPrototypeOf(t) { log.push('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
  });
  return { proxy, log };
}

test('the reader stops past STEPS or DEPTH before the read, a primitive and a memo hit too', () => {
  const traps = counted({ a: 1 });
  const spent = Symbol('spent');
  assert.equal(withReader((read) => read.record(traps.proxy, DEPTH + 1), spent), spent);
  assert.equal(withReader((read) => read.own(traps.proxy, 'a', DEPTH + 1), spent), spent);
  assert.equal(withReader((read) => read.record(5, DEPTH + 1), spent), spent);
  assert.equal(withReader((read) => read.own(5, 'a', DEPTH + 1), spent), spent);
  assert.deepEqual(traps.log, []);
  assert.equal(withReader((read) => {
    read.record(traps.proxy, 0);
    for (let i = 0; i < STEPS; i++) read.record(traps.proxy, 0);
    return 'ran';
  }, spent), spent);
  assert.equal(traps.log.filter((entry) => entry === 'ownKeys').length, 1);
  assert.equal(withReader((read) => read.record(traps.proxy, DEPTH - 1)?.a, spent), 1);
});

