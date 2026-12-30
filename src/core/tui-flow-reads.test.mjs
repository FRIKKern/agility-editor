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
