// The plan reads its document and options once per call as own data: no getter, setter, planted prototype key, lying
// list or proxy trap decides a report, a failing proxy is asked once per call, and built-ins replaced after load
// change nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planSurfaceBuild } from './surface-plan.js';

/** @typedef {Parameters<typeof planSurfaceBuild>[1]} Options */
/** @param {unknown} value */
const asOptions = (value) => /** @type {Options} */ (value);

const doc = () => ({ blocks: [{ type: 'heading', id: 'title', binding: { field: 'hero', mode: 'text' } },
  { type: 'action', id: 'next', label: 'Continue', href: '/next' }] });

test('options that are no record read as none, and defaults are fresh for every call', () => {
  const plain = planSurfaceBuild(doc(), undefined);
  for (const given of [null, 5, 'web', [], () => {}]) {
    assert.deepEqual(planSurfaceBuild(doc(), asOptions(given)), plain);
  }
  plain.builds[0].steps.length = 0;
  plain.diagnostics.push(plain.diagnostics[0]);
  assert.deepEqual(planSurfaceBuild(doc(), undefined).builds[0].steps.length, 3);
  assert.equal(planSurfaceBuild(doc(), undefined).diagnostics.length, plain.diagnostics.length - 1);
});
