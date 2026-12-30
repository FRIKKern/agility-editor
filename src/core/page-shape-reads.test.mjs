// readPageShape reads a caller's page once per call as own data: each object's prototype, own keys and descriptors
// once however often it appears, a step budget and a depth cap that end as one finding, and the checks run on
// built-ins taken at load. Synthetic pages only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageShapeFindings } from './page-shape.js';
import { DEPTH } from './page-shape-read.js';
import { createM1Page } from '../model/m1-page.js';

const STAMP = '2026-12-01T10:00:00.000Z';
const forEach = Array.prototype.forEach, trim = String.prototype.trim, iterator = Array.prototype[Symbol.iterator];
const JSON_DATA = ': a page is JSON data';

/** A valid synthetic page in the documented shape, with `extra` keys beside it. @param {object} [extra] */
const page = (extra = {}) => ({ id: 'home', draft: false, rev: 'rev-home', updatedAt: STAMP,
  sections: [createM1Page()], fields: [], readingOrder: ['h1', 'p1', 'img', 'a1'], ...extra });

test('a shared branch doubled past the step budget is one data finding, not a walk of every copy', () => {
  /** @type {unknown} */ let branch = ['leaf'];
  for (let i = 0; i < 21; i++) branch = [branch, branch];
  const findings = pageShapeFindings(page({ extra: branch }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'data');
  assert.equal(findings[0].path, '');
  assert.match(findings[0].message, /over \d+ reads/);
});

test('a page nested past the depth cap is one data finding at the place it went too deep', () => {
  /** @type {unknown} */ let deep = 'bottom';
  for (let i = 0; i < DEPTH + 40; i++) deep = [deep];
  const findings = pageShapeFindings(page({ extra: deep }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'data');
  assert.match(findings[0].path, /^extra(\.0)+$/);
  assert.match(findings[0].message, new RegExp(`nests over ${DEPTH} deep`));
  // Just inside the cap still reads.
  /** @type {unknown} */ let fits = 'bottom';
  for (let i = 0; i < DEPTH - 2; i++) fits = [fits];
  assert.deepEqual(pageShapeFindings(page({ extra: fits })), []);
});

test('paths and messages are the ones copyData gives: an empty key, a hole beside a named key, a later trap', () => {
  assert.deepEqual(pageShapeFindings({ '': { x: undefined } }),
    [{ code: 'data', path: '.x', message: `expected acyclic JSON data${JSON_DATA}` }]);
  const holey = [1, , 3];
  Object.defineProperty(holey, 'note', { value: 1, enumerable: true });
  assert.deepEqual(pageShapeFindings(page({ extra: holey })),
    [{ code: 'data', path: 'extra', message: `expected enumerable data properties${JSON_DATA}` }]);
  // The earlier key is judged before the later key's descriptor is asked for.
  const later = new Proxy({ a: undefined, b: 1 }, {
    getOwnPropertyDescriptor(t, key) {
      if (key === 'b') throw new Error('caller');
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.deepEqual(pageShapeFindings(page({ extra: later })),
    [{ code: 'data', path: 'extra.a', message: `expected acyclic JSON data${JSON_DATA}` }]);
});
