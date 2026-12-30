// The VML options reader's limits: every visit and every key is charged to a per-call budget, depth is checked
// before a value is looked at, a list is checked whole before any item is described, and a failure is remembered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './mail-vml.js';

// The API under hostile input: every argument is whatever a caller may pass.
/** @type {(options?: unknown) => string} */
const buildMsoButton = /** @type {never} */ (typed.buildMsoButton);
/** @type {(text: unknown, options?: unknown) => string} */
const wrapMsoContainer = /** @type {never} */ (typed.wrapMsoContainer);
import { MAX_VISITS, vmlReader } from './mail-vml-read.js';

const button = { href: 'https://example.test/start', label: 'Get started' };
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError &&
  /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'vml-unreadable';

test('every visit is charged: primitives, undefined and nullish items push a call past its budget', () => {
  const size = (MAX_VISITS >> 1) + 1000;
  for (const item of [0, undefined]) {
    assert.throws(() => wrapMsoContainer('Body', { extra: new Array(size).fill(item) }), unreadable);
  }
  // Under half the budget's keys and visits, the same list reads.
  assert.ok(wrapMsoContainer('Body', { extra: new Array((MAX_VISITS >> 1) - 1000).fill(0) }));
});

test('the budget is per call: a large read in one call leaves the next call its whole budget', () => {
  const list = new Array((MAX_VISITS >> 1) - 1000).fill(0);
  for (let i = 0; i < 2; i++) assert.ok(buildMsoButton({ ...button, extra: list }));
  const reader = vmlReader();
  reader.copy(list);
  assert.throws(() => reader.copy(list.slice()), (error) => error === reader.stop);
  assert.ok(vmlReader().copy(list.slice()));
});
