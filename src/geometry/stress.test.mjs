import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mirrorArea, runStressSuite } from './stress.js';

/** @returns {import('../model/types.js').Section} */
function section() {
  return {
    id: 'hero', type: 'section',
    blocks: [
      { id: 'heading', type: 'heading', text: 'Bold type with more room to grow' },
      { id: 'body', type: 'text', text: 'A small note with words that fit on a narrow page and can wrap as needed' },
      { id: 'image', type: 'image', src: 'cover.png', caption: 'A cover' },
      { id: 'tail', type: 'text', text: 'The end' },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: {
        wide: { cols: 24, ref: true, places: { heading: { area: [1, 2, 2, 19] }, image: { area: [2, 5, 3, 23] } } },
        compact: { cols: 8 },
      },
    },
  };
}

const cases = ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image'];

/** @typedef {ReturnType<typeof runStressSuite>} Suite */
/** @typedef {Suite['cases'][number]['frames'][number]} Frame */
const frame = (/** @type {Suite} */ suite, /** @type {string} */ name, key = 'compact') =>
  suite.cases.find((c) => c.name === name).frames.find((f) => f.frame === key);
const box = (/** @type {Frame} */ frame, /** @type {string} */ id) => frame.boxes.find((b) => b.id === id);

test('all five 320 px cases hold in pinned and derived frames', () => {
  const input = section();
  const before = structuredClone(input);
  const result = runStressSuite(input);
  assert.equal(result.status, 'pass');
  assert.deepEqual(result.cases.map((c) => c.name), cases);
  for (const stress of result.cases) {
    assert.equal(stress.status, 'pass');
    assert.deepEqual(stress.frames.map((f) => f.frame), ['wide', 'compact']);
    for (const f of stress.frames) {
      assert.equal(f.viewport_w, 320);
      assert.equal(f.scroll_w, 320);
      assert.deepEqual(f.findings, []);
      assert.deepEqual(f.boxes.map((b) => b.id), input.blocks.map((b) => b.id));
    }
  }
  const wide = frame(result, 'text+40%', 'wide');
  assert.deepEqual(box(wide, 'body').area, [3, 1, 4, 25]);
  assert.deepEqual(box(wide, 'tail').area, [4, 1, 5, 25]);
  assert.equal(box(wide, 'heading').pinned, true);
  assert.equal(box(wide, 'body').pinned, false);
  assert.equal(box(frame(result, 'text+40%'), 'heading').pinned, false);
  assert.deepEqual(input, before);
  assert.deepEqual(runStressSuite(input), result);
});

test('RTL mirrors asymmetric column lines in each frame and preserves block order', () => {
  const input = section();
  input.layout.frames.compact.places = { heading: { area: [1, 2, 3, 6] } };
  const result = runStressSuite(input);
  const wide = box(frame(result, 'rtl', 'wide'), 'heading');
  const compact = box(frame(result, 'rtl'), 'heading');
  assert.deepEqual(wide.area, [1, 7, 2, 24]);
  assert.deepEqual(compact.area, [1, 4, 3, 8]);
  assert.deepEqual(mirrorArea(compact.area, 8), [1, 2, 3, 6]);
  assert.deepEqual(frame(result, 'rtl').boxes.map((b) => b.id), input.blocks.map((b) => b.id));
});

test('one out-of-grid place causes sideways scroll in every case, on either edge', () => {
  const input = section();
  input.layout.frames.compact.places = { heading: { area: [1, 1, 2, 10] } };
  const result = runStressSuite(input);
  assert.equal(result.status, 'fail');
  for (const name of cases) {
    const f = frame(result, name);
    assert.equal(f.scroll_w, 360);
    assert.deepEqual(f.findings, [
      { code: 'horizontal-scroll' }, { code: 'horizontal-overflow', blocks: ['heading'] },
    ]);
  }
  assert.equal(box(frame(result, 'rtl'), 'heading').x, -40);
});
