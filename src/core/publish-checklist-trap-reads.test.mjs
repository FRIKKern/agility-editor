import assert from 'node:assert/strict';
import test from 'node:test';
import { reader } from './publish-checklist-read.js';
import { buildPublishChecklist, evaluatePublishGate } from './publish-checklist.js';

// A trap that throws is asked once per call, and its object stays unreadable for every later check of that call.
// A list the checklist reads back, as a planner or audit result, has its keys and length checked before an item.

/** @param {string} surface @param {unknown[]} [issues] @param {boolean} [ok] */
const audit = (surface, issues = [], ok = true) => ({ surface, ok, issues });
const reportsOf = () => ({ web: { checkpointId: 'cp', parity: audit('web') },
  email: { checkpointId: 'cp', parity: audit('email'), accessibility: audit('mail') },
  tui: { checkpointId: 'cp', parity: audit('tui'), accessibility: audit('tui') } });
/** The report checks' codes. @param {unknown} reports */
function reportCodes(reports) {
  const blockers = evaluatePublishGate(buildPublishChecklist({ checkpointId: 'cp', reports })).blockers;
  const codes = [];
  for (const { kind, surface, code } of blockers) {
    if (surface && (kind === 'parity' || surface !== 'web')) codes.push(code);
  }
  return codes;
}
const UNREADABLE = Array(5).fill('report-data');

test('a trap that throws once is never asked again in that call, so every report check stays refused', () => {
  for (const trap of ['getPrototypeOf', 'ownKeys']) {
    let calls = 0;
    const reports = new Proxy(reportsOf(), { [trap](/** @type {object} */ target) {
      calls++;
      if (calls === 1) throw new RangeError('first');
      return Reflect.apply(/** @type {Function} */ (Reflect[trap]), undefined, [target]);
    } });
    assert.deepEqual(reportCodes(reports), UNREADABLE, trap);
    assert.equal(calls, 1, trap);
    // A new call has a new reader, and the trap now answers.
    assert.deepEqual(reportCodes(reports), [], trap);
    assert.equal(calls, 2, trap);
  }
});

test('a descriptor trap that throws once leaves that key unreadable for the call', () => {
  let calls = 0;
  const reports = new Proxy(reportsOf(), { getOwnPropertyDescriptor(target, key) {
    if (key === 'email' && ++calls === 1) throw new RangeError('first');
    return Reflect.getOwnPropertyDescriptor(target, key);
  } });
  assert.deepEqual(reportCodes(reports), ['report-data', 'report-data']);
  assert.equal(calls, 1);
});

test('a read-back list has its keys and length checked before an item is described', () => {
  /** @type {Record<string, number>} */ const traps = {};
  /** @param {unknown[]} target @param {(key: PropertyKey, entry: PropertyDescriptor | undefined) =>
   * PropertyDescriptor | undefined} [lie] */
  const listOf = (target, lie = (_, entry) => entry) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      traps[String(key)] = (traps[String(key)] ?? 0) + 1;
      return lie(key, Reflect.getOwnPropertyDescriptor(t, key));
    },
  });
  let coerced = 0;
  const hooks = { valueOf() { coerced++; return 1; } };
  for (const length of [3, hooks, '1', -1, 1.5, 2 ** 32, NaN]) {
    for (const key of Object.keys(traps)) delete traps[key];
    const lying = listOf([1], (key, entry) => key === 'length' ? { ...entry, value: length } : entry);
    assert.throws(() => reader().items(lying), /dense list/);
    assert.deepEqual(traps, { length: 1 });
  }
  assert.equal(coerced, 0);
  const holed = [1, 2];
  delete holed[1];
  Object.defineProperty(holed, 'x', { value: 3, enumerable: true });
  for (const key of Object.keys(traps)) delete traps[key];
  assert.throws(() => reader().items(listOf(holed)), /dense list/);
  assert.deepEqual(traps, { length: 1 });
  assert.throws(() => reader().items(Object.assign([1], { [Symbol('s')]: 2 })), /dense list/);
  const ghost = new Proxy([], { ownKeys: () => ['0', 'length'], getOwnPropertyDescriptor: (t, key) =>
    key === 'length' ? { value: 1, writable: true, enumerable: false, configurable: false } : undefined });
  assert.throws(() => reader().items(ghost), /data items/);
  let ran = 0;
  const accessor = Object.defineProperty([0], '0', { get: () => ++ran, enumerable: true });
  assert.throws(() => reader().items(accessor), /data items/);
  assert.equal(ran, 0);
  assert.deepEqual(reader().items([1, 'two', null]), [1, 'two', null]);
  assert.equal(reader().items({ length: 0 }), null);
});
