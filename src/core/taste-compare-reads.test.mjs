// A taste comparison reads its captures as own data, once per call, on built-ins taken at load: getters, planted
// prototype keys, proxies, throwing traps, shuffled key orders, cycles and swapped built-ins change no verdict.
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateTasteComparison } from './taste-compare.js';

/** @typedef {Parameters<typeof evaluateTasteComparison>[0]} Captures */
/** @param {unknown} web @param {unknown} projections */
const compare = (web, projections) => evaluateTasteComparison(/** @type {Captures} */ (web),
  /** @type {Captures} */ (projections));

const box = (/** @type {number} */ y) => ({ x: 10, y, w: 80, h: 20, content_w: 70, content_h: 18 });
/** Two blocks stacked in a 100 by 100 capture, the first bound to a field. */
function capture() {
  return { width: 100, height: 100, bindings: [{ field: 'page.title', value: { text: 'Hi', tags: ['a', 'b'] } }],
    blocks: [{ id: 'one', box: box(10), emphasis: 0.8, bindings: [{ field: 'one.text', value: 'One' }] },
      { id: 'two', box: box(40), emphasis: 0.2 }],
    flourishes: [{ id: 'spark', form: 'rule', box: { x: 0, y: 90, w: 10, h: 5 }, background: true }] };
}
const all = () => ({ sheet: capture(), wide: capture(), compact: capture() });
const WANT = compare(all(), all());

test('a fair capture keeps its verdict', () => {
  assert.equal(WANT.decision, 'use-stage-2');
  for (const pair of WANT.comparisons) assert.deepEqual(pair.issues, []);
});

test('getters on captures, blocks and bindings never run', () => {
  let ran = 0;
  const web = all(), target = all();
  const getter = (/** @type {unknown} */ value) => ({ enumerable: true, configurable: true,
    get() { ran += 1; return value; } });
  Object.defineProperty(target, 'wide', getter(capture()));
  Object.defineProperty(web.sheet.blocks[0], 'box', getter(box(10)));
  Object.defineProperty(target.compact.bindings[0], 'value', getter({ text: 'Hi', tags: ['a', 'b'] }));
  const result = compare(web, target);
  assert.equal(ran, 0);
  assert.equal(result.decision, 'rollback-to-stage-1');
  assert.deepEqual(result.comparisons[0].issues.map(({ code }) => code), ['invalid-content-box']);
  assert.deepEqual(result.comparisons[2].issues.map(({ code }) => code), ['changed-binding']);
});

test('a cycle in a bound value is cut, never followed', () => {
  const web = all(), target = all();
  /** @type {Record<string, unknown>} */ const a = { text: 'Hi' }, b = { text: 'Hi' };
  a.self = a;
  b.self = b;
  web.sheet.bindings[0].value = /** @type {never} */ (a);
  target.sheet.bindings[0].value = /** @type {never} */ (b);
  assert.deepEqual(compare(web, target).comparisons[0].issues, []);
});
