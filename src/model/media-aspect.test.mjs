import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASPECT_LOCKS, aspectLock, figureShape, pictureSize } from './media-aspect.js';

const figure = { type: 'figure', id: 'img', src: '/ridge.png', alt: 'A ridge at dusk.' };

test('each supported lock gives its shape; auto, none or anything else keeps the picture’s own', () => {
  const locks = /** @type {const} */ ([['16:9', [16, 9]], ['4:3', [4, 3]], ['1:1', [1, 1]], ['3:4', [3, 4]]]);
  assert.deepEqual(Object.keys(ASPECT_LOCKS), locks.map(([name]) => name));
  for (const [aspect, ratio] of locks) assert.deepEqual(aspectLock({ ...figure, aspect }), ratio, aspect);
  for (const aspect of [undefined, null, 'auto', '', ' 16:9', '16:9 ', '16/9', '7:5', '16:9; width: 0', 16 / 9,
    1, NaN, Infinity, -1, 0, true, ['16:9'], { 0: 16, 1: 9 }, 'constructor', '__proto__', 'toString',
    'hasOwnProperty', 'valueOf']) {
    assert.equal(aspectLock({ ...figure, aspect }), null, String(aspect));
  }
});

test('a lock is never read from a prototype, a getter or a value other than a plain record', () => {
  assert.equal(aspectLock(Object.create({ aspect: '16:9' })), null, 'an inherited lock');
  let read = 0;
  const getter = Object.defineProperty({ ...figure }, 'aspect', { get: () => (read++, '16:9'), enumerable: true });
  assert.equal(aspectLock(getter), null);
  assert.equal(read, 0, 'the getter never runs');
  for (const block of [undefined, null, '16:9', 16, ['16:9'], Object.assign([], { aspect: '16:9' })]) {
    assert.equal(aspectLock(block), null, String(block));
  }
  // The lock table itself has no prototype: no name on Object.prototype can stand in for a lock.
  assert.equal(Object.getPrototypeOf(ASPECT_LOCKS), null);
  assert.ok(Object.isFrozen(ASPECT_LOCKS) && Object.values(ASPECT_LOCKS).every(Object.isFrozen));
});

test('a picture size is both width and height in whole pixels, or none', () => {
  assert.deepEqual(pictureSize({ ...figure, width: 1200, height: 675 }), { width: 1200, height: 675 });
  assert.deepEqual(pictureSize({ ...figure, width: 4000, height: 10 }), { width: 4000, height: 10 }, 'a strip');
  for (const bad of [0, -1, -0, NaN, Infinity, -Infinity, 1.5, 2 ** 53, '640', '640px', null, true, [640], {}]) {
    assert.equal(pictureSize({ ...figure, width: bad, height: 480 }), null, `width ${String(bad)}`);
    assert.equal(pictureSize({ ...figure, width: 640, height: bad }), null, `height ${String(bad)}`);
  }
  assert.equal(pictureSize({ ...figure, width: 640 }), null, 'a width alone');
  assert.equal(pictureSize({ ...figure, height: 480 }), null, 'a height alone');
  let read = 0;
  const getter = Object.defineProperty({ ...figure, height: 480 }, 'width', { get: () => (read++, 640) });
  assert.equal(pictureSize(getter), null);
  assert.equal(read, 0, 'the getter never runs');
  const inherited = Object.assign(Object.create({ width: 640, height: 480 }), figure);
  assert.equal(pictureSize(inherited), null, 'an inherited size');
});

test('the size comes from the slot whose picture is drawn, never another slot’s', () => {
  const size = { width: 800, height: 600 };
  assert.deepEqual(pictureSize({ ...figure, ...size, child: { src: '/other.png', width: 10, height: 10 } }), size);
  assert.deepEqual(pictureSize({ type: 'figure', id: 'f', child: { src: '/a.png', ...size } }), size);
  assert.deepEqual(pictureSize({ type: 'figure', id: 'f', src: ' ', child: { src: '/a.png', ...size } }), size);
  assert.deepEqual(pictureSize({ type: 'figure', id: 'f', content: { src: '/a.png', ...size } }), size);
  assert.deepEqual(pictureSize({ type: 'figure', id: 'f', content: '/a.png', ...size }), size, 'a bare source');
  // The drawn slot has no size: another slot's size is not the picture's.
  assert.equal(pictureSize({ ...figure, child: { src: '/a.png', ...size } }), null);
  assert.equal(pictureSize({ type: 'figure', id: 'f', child: { src: '/a.png' }, content: { src: '/b.png', ...size } }),
    null);
  // A child given by a getter or an array is no slot.
  const hidden = Object.defineProperty({ type: 'figure', id: 'f' }, 'child', { get: () => ({ src: '/a', ...size }) });
  assert.equal(pictureSize(hidden), null);
  assert.equal(pictureSize({ type: 'figure', id: 'f', child: Object.assign([], { src: '/a.png', ...size }) }), null);
});

test('figureShape never throws, reads frozen input without changing it and hands back the frozen lock', () => {
  const block = Object.freeze({ ...figure, aspect: '4:3', width: 640, height: 480 });
  const shape = figureShape(block);
  assert.deepEqual(shape, { lock: [4, 3], size: { width: 640, height: 480 } });
  assert.ok(Object.isFrozen(shape.lock));
  assert.deepEqual(block, { ...figure, aspect: '4:3', width: 640, height: 480 });
  const hostile = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('no'); } });
  assert.deepEqual(figureShape(hostile), { lock: null, size: null });
  for (const value of [undefined, null, 0, 'figure', [], Array(2)]) {
    assert.deepEqual(figureShape(value), { lock: null, size: null }, String(value));
  }
});
