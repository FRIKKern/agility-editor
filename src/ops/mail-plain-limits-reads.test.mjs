// The plain-text part charges every visit, own key and render of one call to one budget, a shared value its whole
// first read again at each meeting, and holds the depth cap, so a huge, deep or repeating input stops with a
// RangeError of the call's own instead of the stack's or after exponential work.
import { equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DEPTH, MAX_STEPS } from './mail-plain-read.js';
import { plainText } from './mail-plain-text.js';

const TOO = /too large or too deep/;

/** `levels` sections, each holding the next, the last holding one paragraph. @param {number} levels */
function nested(levels) {
  /** @type {Record<string, unknown>} */ let node = { type: 'paragraph', text: 'Deep down' };
  for (let i = 0; i < levels; i++) node = { type: 'section', blocks: [node] };
  return { blocks: [node] };
}

test('a document nested within the cap reads, one past it stops with the call\'s own RangeError', () => {
  // Each section is a record and its blocks list: two copy levels, one render level.
  equal(plainText(nested(MAX_DEPTH / 2 - 2), {}), 'Deep down');
  throws(() => plainText(nested(MAX_DEPTH), {}), TOO);
  throws(() => plainText(nested(100000), {}), TOO);
});

test('a long flat list and a field graph that doubles each hop stop at the step budget', () => {
  const many = Array.from({ length: MAX_STEPS }, () => ({ type: 'paragraph', text: '' }));
  throws(() => plainText({ blocks: many }, {}), TOO);
  /** @type {Record<string, unknown>} */ const fields = {};
  // Twenty hops, each naming the next field twice: a million renders, far past the budget, within the depth cap.
  for (let i = 0; i < 20; i++) {
    const next = { binding: { field: `f${i + 1}` } };
    fields[`f${i}`] = [next, next];
  }
  fields.f20 = 'leaf';
  const start = Date.now();
  throws(() => plainText({ blocks: [{ type: 'paragraph', binding: { field: 'f0' } }] }, fields), TOO);
  ok(Date.now() - start < 5000);
});
