// A stamp and the names its op is merged by are read from their own data, never from Object.prototype, and a hostile
// or revoked proxy in the traces is a trace refusal, never another throw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from '../ops/place.js';
import { mergeTraces, orderTraces } from './trace-merge.js';

const put = { op: 'put', section: 's', id: 'x', value: 1 };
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

/** Runs `check` with `Object.prototype[key]` set to `value`, and always removes it again.
 * @param {string} key @param {unknown} value @param {() => void} check */
function polluted(key, value, check) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  try { check(); } finally { delete (/** @type {any} */ (Object.prototype))[key]; }
  assert.equal(Object.hasOwn(Object.prototype, key), false);
}

test('an inherited stamp never completes an entry that lacks it', () => {
  polluted('lamport', 1, () => refusesTrace(() => orderTraces([[{ clientId: 'a', seq: 1, op: put }]])));
  polluted('op', put, () => refusesTrace(() => orderTraces([[{ clientId: 'a', seq: 1, lamport: 1 }]])));
  polluted('clientId', 'a', () => refusesTrace(() => orderTraces([[{ seq: 1, lamport: 1, op: put }]])));
});

test('an inherited verb or section never names an op that lacks it', () => {
  const { section, ...noSection } = put;
  const { op, ...noVerb } = put;
  assert.deepEqual([section, op], ['s', 'put']);
  polluted('section', 's', () => {
    const merged = mergeTraces({}, [[{ clientId: 'a', seq: 1, lamport: 1, op: noSection }]], noStep);
    assert.deepEqual(merged.rejected.map(({ code }) => code), ['section']);
  });
  polluted('op', 'put', () => {
    const merged = mergeTraces({}, [[{ clientId: 'a', seq: 1, lamport: 1, op: noVerb }]], noStep);
    assert.deepEqual(merged.rejected.map(({ code }) => code), ['op']);
  });
});

test('a revoked or throwing proxy in the traces is a trace refusal, never another throw', () => {
  for (const bad of [revoked(), throwing()]) {
    for (const traces of [bad, [bad], [[bad]], [[{ clientId: 'a', seq: 1, lamport: 1, op: bad }]]]) {
      refusesTrace(() => orderTraces(traces));
      refusesTrace(() => mergeTraces({}, traces, noStep));
    }
  }
});
