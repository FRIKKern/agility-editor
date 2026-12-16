import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampFocal, computeCoverCrop, focalInsideCrop, focalObjectPosition, nudgeFocalByDelta } from './focal.js';

/** @typedef {import('./focal.js').Focal} Focal */
/** @typedef {import('./focal.js').Crop} Crop */

test('focal coordinates default to center and clamp independently', () => {
  assert.deepEqual(clampFocal(), [0.5, 0.5]);
  assert.deepEqual(clampFocal([NaN, 0.25]), [0.5, 0.25]);
  assert.deepEqual(clampFocal([-0.2, 1.4]), [0, 1]);
});

test('object-position keeps fractional percentages', () => {
  assert.equal(focalObjectPosition([0.12345, 0.98765]), '12.345% 98.765%');
  assert.equal(focalObjectPosition([1.5, -1]), '100% 0%');
  assert.equal(focalObjectPosition(), '50% 50%');
});

test('object-position writes percentages without binary noise', () => {
  assert.equal(0.57 * 100, 56.99999999999999);
  assert.equal(focalObjectPosition([0.57, 0.07]), '57% 7%');
  assert.equal(focalObjectPosition([0.29, 0.333]), '29% 33.3%');
  assert.equal(focalObjectPosition([0.015, 0.4]), '1.5% 40%');
});

/** @type {{ name: string, box: [number, number], focal: Focal, crop: Crop }[]} */
const frames = [
  { name: 'wide', box: [1200, 300], focal: [0.875, 0.125], crop: [0, 0.0625, 1, 0.5625] },
  { name: 'compact', box: [320, 640], focal: [0.125, 0.875], crop: [0.09375, 0, 0.34375, 1] },
];

for (const { name, box, focal, crop } of frames) {
  test(`${name} holds its own focal point and rejects the planted centered crop`, () => {
    const visible = computeCoverCrop(1600, 800, ...box, focal);
    assert.deepEqual(visible, crop);
    assert.ok(focalInsideCrop(focal, visible));

    const planted = computeCoverCrop(1600, 800, ...box, [0.5, 0.5]);
    assert.equal(focalInsideCrop(focal, planted), false);
  });
}

test('equal aspect ratios expose the full image, and missing focal coordinates use the center', () => {
  assert.deepEqual(computeCoverCrop(1600, 800, 400, 200, [1, 0]), [0, 0, 1, 1]);
  assert.deepEqual(computeCoverCrop(800, 800, 100, 50), [0, 0.25, 1, 0.75]);
});

test('extremely wide and tall crops hold interior and edge focal points', () => {
  const long = 2 ** 60;
  /** @type {Focal[]} */
  const points = [[0, 1], [1, 0], [0.5, 0.5], [0.23456789, 0.87654321]];
  for (const focal of points) {
    const horizontal = computeCoverCrop(1, long, long, 1, focal);
    const vertical = computeCoverCrop(long, 1, 1, long, focal);
    assert.ok(focalInsideCrop(focal, horizontal));
    assert.ok(focalInsideCrop(focal, vertical));
    assert.deepEqual([horizontal[0], horizontal[2]], [0, 1]);
    assert.deepEqual([vertical[1], vertical[3]], [0, 1]);
  }
});

test('at the image edge a representable sliver survives an overflowing aspect ratio', () => {
  const long = 2 ** 525;
  const visible = 2 ** -1050;
  assert.deepEqual(computeCoverCrop(1, long, long, 1, [0, 0]), [0, 0, 1, visible]);
  assert.deepEqual(computeCoverCrop(long, 1, 1, long, [0, 0]), [0, 0, visible, 1]);
});

test('rescaling dimensions preserves the crop when the products overflow or underflow', () => {
  for (const scale of [2 ** -600, 2 ** 600]) {
    const crop = computeCoverCrop(8 * scale, 4 * scale, 8 * scale, 2 * scale, [0.25, 0.75]);
    assert.deepEqual(crop, [0, 0.375, 1, 0.875]);
  }
});

test('unmeasurable sizes have no crop', () => {
  assert.equal(computeCoverCrop(0, 800, 400, 100), null);
  assert.equal(computeCoverCrop(1600, -800, 400, 100), null);
  assert.equal(computeCoverCrop(1600, 800, Infinity, 100), null);
  assert.equal(computeCoverCrop(1600, 800, 400, NaN), null);
  assert.equal(focalInsideCrop([0.5, 0.5], null), false);
});

test('hold includes the crop edge and rejects outside points and invalid bounds', () => {
  /** @type {Crop} */
  const crop = [0.25, 0.25, 0.75, 0.75];
  assert.ok(focalInsideCrop([0.25, 0.75], crop));
  assert.equal(focalInsideCrop([0.249, 0.5], crop), false);
  assert.equal(focalInsideCrop([0.5, 0.751], crop), false);
  assert.equal(focalInsideCrop([-1, 0.5], [0, 0, 1, 1]), false);
  assert.equal(focalInsideCrop([0.5, 0.5], [0.75, 0, 0.25, 1]), false);
  assert.equal(focalInsideCrop([0.5, 0.5], [0, 0, 1.25, 1]), false);
});

test('nudging uses each frame axis, clamps at the edges, and leaves the input intact', () => {
  /** @type {Focal} */
  const focal = [0.5, 0.5];
  assert.deepEqual(nudgeFocalByDelta(focal, 50, -50, 400, 200), [0.625, 0.25]);
  assert.deepEqual(nudgeFocalByDelta(focal, 50, -50, 200, 400), [0.75, 0.375]);
  assert.deepEqual(nudgeFocalByDelta(focal, -500, 500, 400, 200), [0, 1]);
  assert.deepEqual(nudgeFocalByDelta(focal, 50, -50, 0, 200), [0.5, 0.25]);
  assert.deepEqual(nudgeFocalByDelta(focal, 50, NaN, 400, 200), [0.625, 0.5]);
  assert.deepEqual(focal, [0.5, 0.5]);
});
