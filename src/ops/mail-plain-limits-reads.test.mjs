// The plain-text part charges every visit, own key and render of one call to one budget, a shared value its whole
// first read again at each meeting, and holds the depth cap, so a huge, deep or repeating input stops with a
// RangeError of the call's own instead of the stack's or after exponential work.
import { equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DEPTH, MAX_STEPS, charge, snapshot, steps } from './mail-plain-read.js';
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

test('one value shared at every level costs what walking it again would, so a doubling graph stops early', () => {
  /** @type {unknown} */ let node = { type: 'paragraph', text: 'x' };
  for (let i = 0; i < 40; i++) node = { type: 'section', blocks: [node, node] };
  const start = Date.now();
  throws(() => plainText({ blocks: [node] }, {}), TOO);
  ok(Date.now() - start < 5000);
  // A shallow shared value met only a few times still reads.
  const shared = { type: 'paragraph', text: 'Same' };
  equal(plainText({ blocks: [shared, shared, shared] }, {}), 'Same\n\nSame\n\nSame');
});

test('a memo hit holds the depth its first read reached, wherever it is met again', () => {
  /** @type {Record<string, unknown>} */ let deep = { v: 1 };
  for (let i = 0; i < MAX_DEPTH - 2; i++) deep = { n: deep };
  const own = snapshot(steps());
  ok(own(deep));
  throws(() => own({ a: { b: { c: deep } } }), TOO);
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

test('a trap\'s catch never swallows the refusal, and one call\'s refusal is its own', () => {
  const budget = steps();
  /** @type {unknown} */ let first;
  try { charge(budget, MAX_STEPS + 1, 0); } catch (error) { first = error; }
  ok(first instanceof RangeError);
  throws(() => charge(budget, 0, 0), (error) => error === first);
  /** @type {unknown} */ let other;
  try { plainText(nested(MAX_DEPTH), {}); } catch (error) { other = error; }
  ok(other instanceof RangeError && other !== first);
  // A getter that would catch everything below it is never run, so it cannot hide the refusal.
  const sneaky = { type: 'section', blocks: nested(MAX_DEPTH).blocks };
  Object.defineProperty(sneaky, 'text', { enumerable: true, get() { try { return 'x'; } catch { return ''; } } });
  throws(() => plainText({ blocks: [sneaky] }, {}), TOO);
});

/** Fields that double each hop for twelve hops, 4,096 paths to `leaf`, within the depth cap.
 * @param {unknown} leaf */
function doubling(leaf) {
  /** @type {Record<string, unknown>} */ const fields = {};
  for (let i = 0; i < 12; i++) {
    const next = { binding: { field: `f${i + 1}` } };
    fields[`f${i}`] = [next, next];
  }
  fields.f12 = [leaf];
  return fields;
}

test('a long or rich list, wide picture, long marks or many form options on each doubling path stop fast', () => {
  const wide = 60000, picture = /** @type {Record<string, string>} */ ({});
  for (let i = 0; i < wide; i++) picture[`k${i}`] = '';
  const leaves = [{ type: 'list', items: Array.from({ length: wide }, () => 'a') }, { type: 'card', media: picture },
    { type: 'paragraph', text: 'x', marks: Array.from({ length: wide }, () => 'm') },
    // A rich item's words and empty nested items, and a question's options, are walked past the renderer's charges.
    { type: 'list', items: [{ text: Array(wide).fill('a') }, { items: Array(wide).fill({}) }] },
    { type: 'form', questions: [{ prompt: 'Q', options: Array(wide).fill('') }] }];
  for (const leaf of leaves) {
    const start = Date.now();
    throws(() => plainText({ blocks: [{ type: 'paragraph', binding: { field: 'f0' } }] }, doubling(leaf)), TOO);
    ok(Date.now() - start < 5000);
  }
});
