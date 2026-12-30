// The mail preview reads its section and context once per call, as own data: each object's traps fire once, a shared
// object is read once across both, a lying list is refused before an item is described, and a read past its step
// budget or depth cap stops with a finding of its own.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planMailPreview } from './mail-preview.js';
/** @param {string} text */
const body = (text) => ({ id: 'body', type: 'body', text });
/** @param {unknown[]} blocks @param {Record<string, unknown>} [data] */
const section = (blocks, data = {}) => ({ id: 'story', type: 'section', ...data, blocks });

test('the step budget is the call\'s own: two calls near it each pass', () => {
  const half = Object.fromEntries(Array.from({ length: 30000 }, (_, i) => [`k${i}`, 1]));
  const sectionOf = () => section([{ ...body('Half.'), half }]);
  assert.equal(planMailPreview(sectionOf()).checkpoint.preheader.text, 'Half.');
  assert.equal(planMailPreview(sectionOf()).checkpoint.preheader.text, 'Half.');
});
