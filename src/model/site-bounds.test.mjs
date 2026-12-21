// A site copy is bounded: nesting past MAX_DEPTH and more than MAX_STEPS values and keys are refused as site-data
// findings, never a stack overflow or an exponential walk of shared references, and keys sort in n log n.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSite } from './site.js';
import { MAX_DEPTH, MAX_STEPS } from './site-copy.js';

const site = () => ({ type: 'site', id: 'site', baseUrl: 'https://example.test',
  pages: [{ id: 'home', path: '/', title: 'Home' }], redirects: [] });

test('nesting past MAX_DEPTH is a site-data finding with its path, never a stack overflow', () => {
  /** @type {unknown} */ let deep = 1;
  for (let i = 0; i < 100000; i++) deep = { a: deep };
  const { site: copy, findings } = readSite({ ...site(), deep });
  assert.equal(copy, null);
  assert.deepEqual(findings, [{ code: 'site-data', path: `deep${'.a'.repeat(MAX_DEPTH - 1)}`,
    message: `a site is JSON data: expected at most ${MAX_DEPTH} levels of nesting` }]);
});

test('a shared-reference DAG is refused by the step budget, fast, not walked 2^40 times', () => {
  /** @type {unknown} */ let x = {};
  for (let i = 0; i < 40; i++) x = { a: x, b: x };
  const start = performance.now();
  const { site: copy, findings } = readSite({ ...site(), x });
  assert.ok(performance.now() - start < 5000);
  assert.equal(copy, null);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'site-data');
  assert.equal(findings[0].message, `a site is JSON data: expected at most ${MAX_STEPS} values and keys`);
});

test('many keys in reverse order come out in code-unit order, in n log n', () => {
  /** @type {Record<string, number>} */ const sides = {};
  const names = Array.from({ length: 20000 }, (_, i) => `s${String(i).padStart(5, '0')}`);
  for (let i = names.length - 1; i >= 0; i--) sides[names[i]] = 1;
  const start = performance.now();
  const { findings } = readSite({ ...site(), globalSections: sides });
  assert.ok(performance.now() - start < 5000);
  assert.deepEqual(findings.map(({ path }) => path), names.map((name) => `globalSections.${name}`));
});
