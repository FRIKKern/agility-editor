import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aspectLock, figureShape, pictureSize } from './media-aspect.js';

const figure = { type: 'figure', id: 'img', src: '/ridge.png', alt: 'A ridge at dusk.' };
const size = { width: 800, height: 600 };

/** A record whose `key` is an enumerable getter, counting its runs. The descriptor has no prototype, so a planted
 * Object.prototype.value cannot make it mixed. */
function withGetter(record, key, value, runs) {
  const entry = { __proto__: null, get: () => (runs.count++, value), enumerable: true };
  return Object.defineProperty(record, key, /** @type {PropertyDescriptor} */ (entry));
}

/** Runs `read` with `value` planted as Object.prototype.value, and always takes it away again. */
function planted(value, read) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  Object.defineProperty(Object.prototype, 'value', /** @type {PropertyDescriptor} */ (entry));
  try {
    return read();
  } finally {
    delete (/** @type {any} */ (Object.prototype)).value;
  }
}

test('a value planted on Object.prototype never stands in for a getter’s', () => {
  const runs = { count: 0 };
  const lock = withGetter({ ...figure }, 'aspect', '4:3', runs);
  assert.equal(planted('16:9', () => aspectLock(lock)), null, 'an accessor lock');
  const sized = withGetter(withGetter({ ...figure }, 'width', 10, runs), 'height', 10, runs);
  assert.equal(planted(640, () => pictureSize(sized)), null, 'an accessor size');
  assert.deepEqual(planted(640, () => figureShape(sized)), { lock: null, size: null });
  const source = withGetter({ type: 'figure', id: 'f', child: { src: '/a.png', ...size } }, 'src', '/b.png', runs);
  assert.deepEqual(planted('/planted.png', () => pictureSize(source)), size,
    'an accessor source does not make the block the drawn slot');
  assert.equal(runs.count, 0, 'no getter runs');
  assert.equal(Object.hasOwn(Object.prototype, 'value'), false);
});

test('a hidden own property is no field', () => {
  const hide = (record, key, value) => Object.defineProperty({ ...record }, key, { value, enumerable: false });
  assert.equal(aspectLock(hide(figure, 'aspect', '16:9')), null, 'a hidden lock');
  assert.equal(pictureSize(hide({ ...figure, height: 480 }, 'width', 640)), null, 'a hidden width');
  assert.equal(pictureSize(hide({ ...figure, width: 640 }, 'height', 480)), null, 'a hidden height');
  const hiddenSource = hide({ type: 'figure', id: 'f', child: { src: '/a.png', ...size } }, 'src', '/b.png');
  assert.deepEqual(pictureSize(hiddenSource), size, 'a hidden source does not pick the block');
  assert.equal(pictureSize(hide({ type: 'figure', id: 'f' }, 'child', { src: '/a.png', ...size })), null,
    'a hidden child is no slot');
});

test('a replaced String.prototype.trim never picks the drawn slot', () => {
  const trim = String.prototype.trim;
  const blank = { type: 'figure', id: 'f', src: ' ', child: { src: '/a.png', ...size } };
  try {
    String.prototype.trim = () => 'filled';
    assert.deepEqual(pictureSize(blank), size, 'a blank source stays blank');
    String.prototype.trim = () => '';
    assert.deepEqual(pictureSize({ ...figure, ...size }), size, 'a source stays filled');
    String.prototype.trim = () => { throw new Error('trim'); };
    assert.deepEqual(figureShape({ ...figure, ...size, aspect: '1:1' }), { lock: [1, 1], size });
  } finally {
    String.prototype.trim = trim;
  }
  assert.equal(String.prototype.trim, trim);
});

test('a slot a proxy trap makes unreadable holds nothing, throws nothing and costs only its own field', () => {
  const throwing = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  assert.equal(aspectLock(throwing), null);
  assert.equal(pictureSize(throwing), null);
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.equal(aspectLock(revoked), null);
  assert.equal(pictureSize(revoked), null);
  // Only width is unreadable: the lock still stands.
  const reads = Object.create(null);
  const block = new Proxy({ ...figure, aspect: '16:9', width: 640, height: 480 }, {
    getOwnPropertyDescriptor(target, key) {
      reads[key] = (reads[key] ?? 0) + 1;
      if (key === 'width') throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.deepEqual(figureShape(block), { lock: [16, 9], size: null });
  assert.deepEqual({ ...reads }, { aspect: 1, src: 1, width: 1, height: 1 }, 'each field is read once');
  // An unreadable child is no slot: the content's picture is the drawn one.
  const content = { src: '/c.png', ...size };
  assert.deepEqual(pictureSize({ type: 'figure', id: 'f', child: throwing, content }), size);
  assert.deepEqual(pictureSize({ type: 'figure', id: 'f', child: revoked, content }), size);
  assert.deepEqual(pictureSize({ type: 'figure', id: 'f', ...size, content: throwing }), size,
    'no readable slot has a source, so the block holds the size');
});
