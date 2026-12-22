// The measure that decides whether a photo needs more room.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { pictureLikeness } from '../src/model/picture-likeness.js';

/** @param {(x: number, y: number) => number} light */
const picture = (light, size = 32) => Uint8ClampedArray.from({ length: size * size * 4 }, (_, i) =>
  i % 4 === 3 ? 255 : light((i >> 2) % size, Math.floor((i >> 2) / size)));
const fine = picture((x, y) => 128 + ((x * 7 + y * 13) % 11 - 5) * 8);

test('the same picture is 1, and lost detail costs more than a small shift in brightness', () => {
  ok(Math.abs(pictureLikeness(fine, fine, 32, 32) - 1) < 1e-9);
  const flat = pictureLikeness(fine, picture(() => 128), 32, 32);
  const lighter = pictureLikeness(fine, fine.map((v, i) => i % 4 === 3 ? v : v + 6), 32, 32);
  ok(flat < 0.2, `no detail left: ${flat}`);
  ok(lighter > 0.95, `only lighter: ${lighter}`);
});

test('a flat picture that stays flat is alike, and one too small to compare counts as alike', () => {
  ok(pictureLikeness(picture(() => 200), picture(() => 201), 32, 32) > 0.999);
  equal(pictureLikeness(new Uint8ClampedArray(4), new Uint8ClampedArray(4), 1, 1), 1);
});
