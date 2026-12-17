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

test('an inherited block id never names a block that lacks one', () => polluted('id', 'x', () => {
  const insert = { op: 'insert-after', section: 's', afterId: 'x', block: {} };
  const merged = mergeTraces({}, [[{ clientId: 'a', seq: 1, lamport: 1, op: insert }]], noStep);
  assert.deepEqual(merged.rejected.map(({ code }) => code), ['id']);
}));

test('an inherited frame or id never makes two places write the same box', () => {
  const placed = { op: 'place', section: 's', frame: 'f', id: 'x' };
  const bare = { op: 'place', section: 's' };
  const traces = [[{ clientId: 'a', seq: 1, lamport: 1, op: placed }],
    [{ clientId: 'b', seq: 1, lamport: 2, op: bare }]];
  const keep = (/** @type {unknown} */ doc) => doc;
  assert.equal(mergeTraces({}, traces, keep).restores.length, 0);
  polluted('frame', 'f', () => polluted('id', 'x', () => {
    const merged = mergeTraces({}, traces, keep);
    assert.deepEqual([merged.applied.length, merged.restores.length], [2, 0]);
  }));
});

test('a trap that throws undefined is a trace refusal, in a fresh module and after other refusals', async () => {
  // A fresh copy of the module has made no refusal yet, so nothing left over from an earlier call can match.
  // @ts-expect-error: the query gives a second instance of the module, which tsc does not resolve.
  /** @type {any} */ const fresh = await import('./trace-merge.js?throw-undefined');
  const quiet = () => new Proxy({}, { getPrototypeOf() { throw undefined; } });
  for (const order of [fresh.orderTraces, orderTraces, fresh.orderTraces]) {
    for (const traces of [quiet(), [[quiet()]]]) refusesTrace(() => order(traces));
    refusesTrace(() => order([[{ clientId: '' }]]));
  }
});
