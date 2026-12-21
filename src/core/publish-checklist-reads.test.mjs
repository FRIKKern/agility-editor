import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPublishChecklist, evaluatePublishGate, summarizeBlockers } from './publish-checklist.js';

// One own-data read per object per call: no getter, planted prototype member, lying list, trap or swapped built-in
// decides a check. These inputs carry no document or store, so only the checklist's own reads run.

/** @type {Record<PropertyKey, unknown>} */ const objectProto = /** @type {object} */ (Object.prototype);
/** @param {string} surface @param {unknown[]} [issues] @param {boolean} [ok] */
const audit = (surface, issues = [], ok = true) => ({ surface, ok, issues });
/** @param {unknown} [parity] */
const reportsOf = (parity = audit('email', [{ code: 'reading-order', message: 'Fix the order', path: 'a' }], false)) =>
  ({ web: { checkpointId: 'cp', parity: audit('web') },
    email: { checkpointId: 'cp', parity, accessibility: audit('mail') },
    tui: { checkpointId: 'cp', parity: audit('tui'), accessibility: audit('tui') } });
/** @param {unknown} input */
const codes = (input) => evaluatePublishGate(buildPublishChecklist(input)).blockers
  .map(({ surface, code }) => `${surface ?? '-'}:${code}`);
const BASE = ['-:checkpoint-missing', 'web:source-data', 'web:source-data', 'email:reading-order'];
/** @param {unknown} parity */
const emailParity = (parity) => codes({ checkpointId: 'cp', reports: reportsOf(parity) })[3];

/** A proxy that counts every trap. @param {object} target @param {Record<string, number>} counts */
function counted(target, counts) {
  /** @type {ProxyHandler<object>} */ const handler = {};
  const names = ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'get', 'has', 'apply', 'construct'];
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    handler[name] = (/** @type {unknown[]} */ ...args) => {
      counts[name] = (counts[name] ?? 0) + 1;
      return Reflect.apply(/** @type {Function} */ (Reflect[name]), undefined, args);
    };
  }
  return new Proxy(target, handler);
}
/** @param {Record<string, number>} counts */
const total = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

test('the baseline blocks on what it lacks and keeps the reported finding', () => {
  assert.deepEqual(codes({ checkpointId: 'cp', reports: reportsOf() }), BASE);
});

test('planted Object.prototype members never run or supply a value', () => {
  const planted = ['doc', 'schema', 'values', 'docId', 'checkpointStore', 'reports', 'checkpointId', 'parity',
    'accessibility', 'surface', 'issues', 'ok', 'code', 'message', 'path', 'blockId', 'mail', 'value', 'get',
    'enumerable', 'length', '0'];
  let ran = 0;
  /** @type {unknown[]} */ let got = [];
  try {
    for (let i = 0; i < planted.length; i++) {
      Object.defineProperty(Object.prototype, planted[i], /** @type {PropertyDescriptor} */ ({ __proto__: null,
        configurable: true, get() { ran++; return 'planted'; } }));
    }
    got = [codes({ checkpointId: 'cp', reports: reportsOf() }), codes({ reports: { email: {} } })];
  } finally {
    for (let i = 0; i < planted.length; i++) delete objectProto[planted[i]];
  }
  assert.equal(ran, 0);
  assert.deepEqual(got[0], BASE);
});

test('swapped built-ins change no check, finding or summary', () => {
  const iterator = Object.getPrototypeOf([].values());
  /** @type {[object, PropertyKey][]} */ const swaps = [
    [Array.prototype, 'map'], [Array.prototype, 'every'], [Array.prototype, 'flatMap'], [Array.prototype, 'some'],
    [Array.prototype, 'push'], [Array.prototype, 'find'], [Array.prototype, 'sort'], [Array.prototype, 'reduce'],
    [Array.prototype, Symbol.iterator], [iterator, 'next'], [Array, 'isArray'], [Set.prototype, 'add'],
    [Set.prototype, 'has'], [WeakSet.prototype, 'add'], [WeakSet.prototype, 'has'], [WeakMap.prototype, 'get'],
    [WeakMap.prototype, 'set'], [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'],
    [Reflect, 'getPrototypeOf'], [Reflect, 'defineProperty'], [Object, 'getOwnPropertyDescriptor'],
    [Object, 'hasOwn'], [Object, 'freeze'], [Object, 'create'], [JSON, 'stringify'], [String.prototype, 'trim'],
    [String.prototype, 'split'], [Number, 'isFinite'], [Number, 'isInteger'],
  ];
  const input = { checkpointId: 'cp', reports: reportsOf() };
  const summary = summarizeBlockers(buildPublishChecklist(input));
  /** @type {PropertyDescriptor[]} */ const saved = [];
  /** @type {unknown[]} */ const got = [];
  let ran = 0;
  for (let i = 0; i < swaps.length; i++) saved[i] = Object.getOwnPropertyDescriptor(swaps[i][0], swaps[i][1]);
  try {
    for (let i = 0; i < swaps.length; i++) {
      Object.defineProperty(swaps[i][0], swaps[i][1], { ...saved[i], value() { ran++; throw new Error('swapped'); } });
    }
    const checklist = buildPublishChecklist(input);
    got[0] = checklist.ready;
    got[1] = evaluatePublishGate(checklist).blockers.length;
    got[2] = summarizeBlockers(checklist);
  } finally {
    for (let i = 0; i < swaps.length; i++) Object.defineProperty(swaps[i][0], swaps[i][1], saved[i]);
  }
  assert.equal(ran, 0);
  assert.deepEqual(got, [false, 4, summary]);
});

test('each object is listed and each key described once per call, across all five report checks', () => {
  /** @type {Record<string, number>[]} */ const [root, map, evidence, report, list] = [{}, {}, {}, {}, {}];
  const issues = counted([], list), parity = counted(audit('email', /** @type {never} */ (issues)), report);
  const reports = reportsOf(parity);
  const input = counted({ checkpointId: 'cp', reports: counted({ ...reports,
    email: counted(reports.email, evidence) }, map) }, root);
  for (let call = 0; call < 2; call++) {
    for (const counts of [root, map, evidence, report, list]) for (const key of Object.keys(counts)) delete counts[key];
    assert.deepEqual(codes(input), BASE.slice(0, 3));
    assert.deepEqual(root, { getPrototypeOf: 1, getOwnPropertyDescriptor: 4 });
    assert.deepEqual(map, { getPrototypeOf: 1, ownKeys: 1, getOwnPropertyDescriptor: 4 });
    assert.deepEqual(evidence, { getPrototypeOf: 1, getOwnPropertyDescriptor: 3 });
    assert.deepEqual(report, { getPrototypeOf: 1, getOwnPropertyDescriptor: 3 });
    assert.deepEqual(list, { getPrototypeOf: 1, ownKeys: 1, getOwnPropertyDescriptor: 1 });
  }
});

test('a callable proxy is never read: no trap runs', () => {
  /** @type {Record<string, number>} */ const traps = {};
  const callable = counted(() => 0, traps);
  assert.deepEqual(codes(callable), ['-:checkpoint-missing', 'web:source-data', 'web:source-data',
    'web:report-data', 'email:report-data', 'email:report-data', 'tui:report-data', 'tui:report-data']);
  assert.equal(emailParity(callable), 'email:report-missing');
  assert.equal(emailParity(audit('email', /** @type {never} */ (callable))), 'email:report-issues');
  assert.equal(total(traps), 0);
});

test('a trap that throws or a revoked proxy is a finding, never the trap\'s error', () => {
  const thrower = (/** @type {string} */ trap) => new Proxy({ k: 1 }, { [trap]: () => { throw new RangeError(); } });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const bads = [thrower('getPrototypeOf'), thrower('getOwnPropertyDescriptor'), thrower('ownKeys'), proxy];
  for (let i = 0; i < bads.length; i++) {
    const bad = bads[i];
    // A report's own keys are never listed, so a throwing ownKeys trap there is only a report without a surface.
    assert.equal(emailParity(bad), i === 2 ? 'email:report-surface' : 'email:report-data');
    assert.equal(codes({ checkpointId: 'cp', reports: bad })[3], 'web:report-data');
    assert.equal(emailParity(audit('email', /** @type {never} */ ([{ code: 'x', message: 'm', at: bad }]))),
      'email:report-data');
  }
});

test('a listed key with no descriptor differs from an own undefined value', () => {
  const ghost = new Proxy({}, { ownKeys: () => ['gone'], getOwnPropertyDescriptor: () => undefined });
  const issue = { code: 'x', message: 'm' };
  assert.equal(emailParity(audit('email', [{ ...issue, extra: ghost }])), 'email:report-data');
  assert.equal(emailParity(audit('email', [{ ...issue, extra: undefined }])), 'email:report-data');
  assert.equal(emailParity(audit('email', [{ ...issue, extra: null }])), 'email:x');
  const reports = reportsOf();
  const alias = new Proxy({ ...reports }, { ownKeys: () => ['web', 'email', 'tui', 'mail'],
    getOwnPropertyDescriptor: (target, key) => key === 'mail' ? undefined : Reflect.getOwnPropertyDescriptor(target,
      key) });
  assert.equal(codes({ checkpointId: 'cp', reports: alias })[3], 'email:reading-order');
});

test('a lying list length or a stray key is refused before an item is described', () => {
  let coerced = 0;
  const hooks = { valueOf() { coerced++; return 1; }, toString() { coerced++; return '1'; } };
  const issue = { code: 'x', message: 'm' };
  for (const length of [hooks, '1', -1, 1.5, 2 ** 32, NaN]) {
    /** @type {Record<string, number>} */ const traps = {};
    const lying = new Proxy([issue], { getOwnPropertyDescriptor(target, key) {
      traps[String(key)] = (traps[String(key)] ?? 0) + 1;
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      return key === 'length' ? { ...entry, value: length } : entry;
    } });
    assert.equal(emailParity(audit('email', /** @type {never} */ (lying))), 'email:report-data');
    assert.deepEqual(traps, { length: 1 });
  }
  assert.equal(coerced, 0);
  /** @type {Record<string, number>} */ const stray = {};
  const holed = [issue, issue];
  delete holed[1];
  Object.defineProperty(holed, 'x', { value: 3, enumerable: true });
  assert.equal(emailParity(audit('email', /** @type {never} */ (counted(holed, stray)))), 'email:report-data');
  assert.equal(stray.getOwnPropertyDescriptor, 1);
});

test('a refusal stops the walk, and escapes survive into the summary', () => {
  /** @type {Record<string, number>} */ const later = {};
  const getter = Object.defineProperty({ code: 'x' }, 'message', { get: () => 'm', enumerable: true });
  assert.equal(emailParity(audit('email', [getter, counted({ code: 'y', message: 'n' }, later)])),
    'email:report-data');
  assert.equal(total(later), 0);
  const message = 'Line two \ud800 \u0000 end';
  const summary = summarizeBlockers(buildPublishChecklist({ checkpointId: 'cp',
    reports: reportsOf(audit('email', [{ code: 'x', message, path: 'p' }], false)) }));
  assert.equal(summary.at(-1), `email · p — ${message}`);
});
