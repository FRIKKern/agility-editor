// The Terminal flow reads options, plans, focus and routes as own data with built-ins taken at load: a polluted
// prototype, a getter, a hostile or revoked proxy, a list with an extra key, a replaced built-in or a planted index
// setter cannot steer a plan, a step or an audit. Every fixture is synthetic, and every change is undone in finally.
import assert from 'node:assert/strict';
import test from 'node:test';
import { auditTuiFocus, moveTuiFocus, planTuiFlow } from './tui-flow.js';

const OURS = /^terminal (options|plan|focus|links) must be own data$/;

/** @returns {any} a synthetic Web section */
function section() {
  return {
    type: 'section', id: 'harbour', blocks: [
      { id: 'top', type: 'heading', level: 1, heading: 'Harbour walk' },
      { id: 'go', type: 'button', label: 'Start the walk' },
      { id: 'body', type: 'paragraph', text: 'The path follows the quay.' },
      { id: 'next', type: 'heading', text: 'Along the quay' },
    ],
    layout: { mode: 'place', frames: { wide: { cols: 12, ref: true, places: {
      top: { area: [1, 1, 2, 13] }, go: { area: [2, 1, 3, 13] },
      body: { area: [3, 1, 4, 13] }, next: { area: [30, 1, 32, 13] },
    } } } },
  };
}

/** Defines `descriptor` at `key` on `target` for the length of `run`, then puts back what was there. */
function planted(target, key, descriptor, run) {
  const before = Object.getOwnPropertyDescriptor(target, key);
  const data = 'value' in descriptor ? { writable: true } : {};
  Object.defineProperty(target, key, { configurable: true, ...data, ...descriptor });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(target, key, before);
    else delete target[key];
  }
}

test('a polluted Object.prototype supplies no rows, level or disabled flag', () => {
  const clean = planTuiFlow(section());
  assert.equal(clean.viewport.rows, 24);
  assert.equal(clean.targets.go.interactive, true);
  const rows = planted(Object.prototype, 'rows', { value: 0, enumerable: true }, () => planTuiFlow(section()).viewport);
  assert.deepEqual(rows, { cols: 80, rows: 24 });
  const plan = planted(Object.prototype, 'disabled', { value: true }, () =>
    planted(Object.prototype, 'level', { value: 6 }, () => planTuiFlow(section())));
  assert.equal(plan.targets.go.interactive, true);
  assert.deepEqual(plan.headings.map(({ blockId, level }) => [blockId, level]), [['top', 1], ['next', 2]]);
  assert.deepEqual(plan.findings, clean.findings);
});

test('options with a getter, a throwing trap or a revoked proxy are refused with a fresh TypeError', () => {
  let runs = 0;
  const getter = { get rows() { runs++; return 3; } };
  assert.throws(() => planTuiFlow(section(), getter), { name: 'TypeError', message: OURS });
  assert.equal(runs, 0);
  const trap = new Error('trap ran');
  const hostile = new Proxy({}, { ownKeys() { throw trap; }, get() { throw trap; } });
  const fresh = (/** @type {any} */ error) => error !== trap && error instanceof TypeError && OURS.test(error.message);
  assert.throws(() => planTuiFlow(section(), hostile), fresh);
  const { proxy, revoke } = Proxy.revocable(/** @type {any} */ ({}), {});
  revoke();
  assert.throws(() => planTuiFlow(section(), proxy), { name: 'TypeError', message: OURS });
  assert.throws(() => moveTuiFocus(proxy, 'Tab'), { name: 'TypeError', message: OURS });
  assert.throws(() => auditTuiFocus(planTuiFlow(section()), proxy), { name: 'TypeError', message: OURS });
});

test('a plan whose focus order is a getter or carries an extra key is refused, and the getter never runs', () => {
  const plan = planTuiFlow(section());
  let runs = 0;
  const lazy = { ...plan };
  Object.defineProperty(lazy, 'focusOrder', { enumerable: true, get() { runs++; return plan.focusOrder; } });
  assert.throws(() => moveTuiFocus(lazy, 'Tab'), { name: 'TypeError', message: OURS });
  assert.throws(() => auditTuiFocus(lazy), { name: 'TypeError', message: OURS });
  assert.equal(runs, 0);
  for (const order of [Object.assign([...plan.focusOrder], { extra: 1 }), [...plan.focusOrder, , ]]) {
    assert.throws(() => moveTuiFocus({ ...plan, focusOrder: order }, 'Tab'), { name: 'TypeError', message: OURS });
  }
  const route = { get next() { runs++; return null; }, previous: null };
  const links = { ...structuredClone(plan.focusLinks), top: route };
  assert.throws(() => auditTuiFocus(plan, links), { name: 'TypeError', message: OURS });
  assert.equal(runs, 0);
});

test('an empty plan takes no first stop from Array.prototype', () => {
  const web = section();
  web.blocks = [];
  const empty = planTuiFlow(web);
  const focus = planted(Array.prototype, '0', { value: 'ghost' }, () => moveTuiFocus(empty, 'Tab'));
  assert.deepEqual(focus, { blockId: null, bindingPath: null, scrollTop: 0 });
});

test('replaced built-ins change no step and no audit', () => {
  const plan = planTuiFlow(section(), { rows: 2 });
  const links = structuredClone(plan.focusLinks);
  links.body.next = 'go';
  /** @type {[string, any][]} */
  const steps = [['Tab', undefined], ['End', { blockId: 'top', scrollTop: 1 }], ['ArrowUp', { blockId: 'go' }]];
  const want = steps.map(([key, focus]) => moveTuiFocus(plan, key, focus));
  const audit = auditTuiFocus(plan, links);
  assert.ok(audit.length > 0);
  const saved = { max: Math.max, min: Math.min, safe: Number.isSafeInteger, own: Object.hasOwn,
    reversed: Array.prototype.toReversed, iterator: Array.prototype[Symbol.iterator], has: Set.prototype.has,
    get: Map.prototype.get, json: JSON.stringify };
  let got, findings;
  try {
    Math.max = Math.min = () => 99;
    Number.isSafeInteger = () => false;
    Object.hasOwn = () => true;
    Array.prototype.toReversed = function () { return []; };
    Set.prototype.has = () => true;
    Map.prototype.get = () => null;
    JSON.stringify = () => 'tampered';
    Array.prototype[Symbol.iterator] = function* () {};
    got = [];
    for (let i = 0; i < steps.length; i++) got[i] = moveTuiFocus(plan, steps[i][0], steps[i][1]);
    findings = auditTuiFocus(plan, links);
  } finally {
    Array.prototype[Symbol.iterator] = saved.iterator;
    Object.assign(Math, { max: saved.max, min: saved.min });
    Number.isSafeInteger = saved.safe;
    Object.hasOwn = saved.own;
    Array.prototype.toReversed = saved.reversed;
    Set.prototype.has = saved.has;
    Map.prototype.get = saved.get;
    JSON.stringify = saved.json;
  }
  assert.deepEqual(got, want);
  assert.deepEqual(findings, audit);
});

test('an index setter planted on Array.prototype sees no finding', () => {
  const plan = planTuiFlow(section());
  const links = structuredClone(plan.focusLinks);
  links.top.next = 'unknown';
  const want = auditTuiFocus(plan, links);
  let seen = 0;
  const findings = planted(Array.prototype, '0', { get: undefined, set() { seen++; } }, () =>
    auditTuiFocus(plan, links));
  assert.equal(seen, 0);
  assert.equal(findings.length, want.length);
  assert.deepEqual(findings[0], want[0]);
  assert.equal(findings[0].code, 'focus-target');
});

test('a list key that only looks like an index is refused, even when the key count matches', () => {
  const plan = planTuiFlow(section());
  for (const key of ['01', '-0', '0.5', '-1']) {
    /** @type {any[]} */ const order = [];
    order.length = 1;
    Object.defineProperty(order, key, { value: 'top', enumerable: true, writable: true, configurable: true });
    assert.deepEqual(Reflect.ownKeys(order).length, 2);
    assert.throws(() => moveTuiFocus({ ...plan, focusOrder: order }, 'Tab'), { name: 'TypeError', message: OURS });
    assert.throws(() => auditTuiFocus({ ...plan, focusOrder: order }), { name: 'TypeError', message: OURS });
    const extra = Object.assign([...plan.focusOrder], { [key]: 'top' });
    assert.throws(() => moveTuiFocus({ ...plan, focusOrder: extra }, 'Tab'), { name: 'TypeError', message: OURS });
  }
});
