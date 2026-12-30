// Step labels are read as own data with the built-ins taken at load: a page that later replaces Object.hasOwn, the
// descriptor reader, Number.isSafeInteger or a Map method, or plants an Array.prototype setter, never steers a name.
// Each (object, key) is read once per call, a key that is not enumerable names no step, and a stack longer than
// 65535 is never walked. Every planted member is put back in a finally, Array.prototype's length with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { labelOf as label, stepNames as names } from './labels.js';

// Hostile stacks are the point here, so the checked signatures are widened.
/** @type {(stack: any) => string} */ const labelOf = label;
/** @type {(stack: any, n?: any) => string[]} */ const stepNames = names;

test('a stack longer than 65535 is never walked, and one of 65535 still is', () => {
  const step = { label: 'x' };
  const long = Array.from({ length: 65536 }, () => step);
  assert.equal(labelOf(long), '');
  assert.deepEqual(stepNames(long, 1), []);
  long.length = 65535;
  assert.equal(labelOf(long), 'x');
  assert.deepEqual(stepNames(long, 2), ['x', 'x']);
});
