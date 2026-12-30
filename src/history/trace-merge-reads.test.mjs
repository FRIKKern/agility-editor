// A stamp and the names its op is merged by are read from their own data, never from Object.prototype, and a hostile
// or revoked proxy in the traces is a trace refusal, never another throw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import { mergeTraces, orderTraces } from './trace-merge.js';
const noStep = () => assert.fail('no op runs');
/** @param {() => unknown} run */
const refusesTrace = (run) => assert.throws(run, (/** @type {any} */ error) =>
  error instanceof OpRefused && error.code === 'trace');
/** @returns {any} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const trap = () => { throw new Error('trap'); };
/** @returns {any} */
const throwing = () => new Proxy([], { getPrototypeOf: trap, ownKeys: trap, getOwnPropertyDescriptor: trap });

test('a revoked or throwing proxy in the traces is a trace refusal, never another throw', () => {
  for (const bad of [revoked(), throwing()]) {
    for (const traces of [bad, [bad], [[bad]], [[{ clientId: 'a', seq: 1, lamport: 1, op: bad }]]]) {
      refusesTrace(() => orderTraces(traces));
      refusesTrace(() => mergeTraces({}, traces, noStep));
    }
  }
});
