// Frames, boxes and areas handed to the stress check are read as own data: no prototype, getter, replaced built-in
// or trap decides a finding.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkStressFrame, mirrorArea as mirror, runStressSuite } from './stress.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} frame */
const check = (frame) => checkStressFrame(/** @type {any} */ (frame));
/** @param {unknown} area @param {number} cols */
const mirrorArea = (area, cols) => mirror(/** @type {any} */ (area), cols);

/** @param {string} id @param {unknown} area @param {number} y @param {object} [extra] */
const box = (id, area, y, extra = {}) => ({ id, area, x: 0, y, w: 40, h: 40, content_w: 40, content_h: 40, ...extra });
/** @param {unknown} boxes */
const frame = (boxes) => ({ cols: 8, viewport_w: 320, scroll_w: 320, boxes });
const top = () => box('a', [1, 1, 2, 3], 0);
const below = () => box('b', [2, 1, 3, 3], 64);
const over = () => box('c', [1, 1, 2, 3], 0);
const HOLE = [{ code: 'incomplete-box', blocks: [undefined] }];
const OVERLAP = [{ code: 'unpinned-overlap', blocks: ['a', 'c'] }];

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
  has() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('a hole is no box and no line, whatever Array.prototype holds', () => {
  assert.deepEqual(check(frame([top(), , below()])), HOLE);
  polluted(Array.prototype, 1, over(), () => {
    assert.deepEqual(check(frame([top(), , below()])), HOLE, 'a hole is not a box from Array.prototype');
  });
  polluted(Array.prototype, 1, 1, () => {
    assert.deepEqual(check(frame([box('a', [1, , 2, 3], 0)])), [{ code: 'incomplete-box', blocks: ['a'] }],
      'a hole in an area is not a line from Array.prototype');
    const mirrored = mirrorArea([1, , 3, 6], 8);
    assert.deepEqual(mirrored.slice(0, 3), [1, 4, 3]);
    assert.ok(Number.isNaN(mirrored[3]), 'a mirrored hole stays a hole');
  });
});

test('a getter never runs and a prototype supplies no field', () => {
  let runs = 0;
  const lazy = { cols: 8, viewport_w: 320, scroll_w: 320 };
  Object.defineProperty(lazy, 'boxes', { get() { runs += 1; return [top()]; }, enumerable: true });
  assert.deepEqual(check(lazy), [{ code: 'incomplete-frame' }]);
  const field = top();
  Object.defineProperty(field, 'x', { get() { runs += 1; return 0; }, enumerable: true });
  assert.deepEqual(check(frame([field])), [{ code: 'incomplete-box', blocks: ['a'] }]);
  assert.equal(runs, 0);
  assert.deepEqual(check(frame([Object.create(top())])), HOLE, 'inherited fields are not the box’s own');
  assert.deepEqual(check(Object.create(frame([top()]))), [{ code: 'incomplete-frame' }]);
  polluted(Object.prototype, 'pinned', true, () => {
    assert.deepEqual(check(frame([top(), over()])), OVERLAP, 'Object.prototype.pinned pins nothing');
  });
  polluted(Object.prototype, 'get', () => 9, () => {
    assert.deepEqual(check(frame([top(), over()])), OVERLAP, 'Object.prototype.get makes no finding an accessor');
  });
});

test('built-ins replaced after load change no finding', () => {
  const clipped = () => frame([top(), box('b', [2, 1, 3, 3], 64, { content_h: 60 })]);
  const want = [{ code: 'clipped-box', blocks: ['b'] }];
  /** @type {[object, PropertyKey, unknown][]} */
  const swaps = [
    [Array.prototype, 'entries', function* entries() {}],
    [Array.prototype, 'every', () => true],
    [Array.prototype, 'push', () => 0],
    [Array.prototype, Symbol.iterator, function* values() {}],
    [Number, 'isFinite', () => true],
    [Number, 'isInteger', () => true],
    [Math, 'min', () => 0],
    [Math, 'max', () => 0],
  ];
  for (let i = 0; i < swaps.length; i++) {
    const [target, key, value] = swaps[i];
    const had = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(target, key));
    /** @type {unknown} */ let got;
    /** @type {unknown} */ let area;
    Object.defineProperty(target, key, { ...had, value });
    try {
      got = check(clipped());
      area = mirrorArea([1, 2, 3, 6], 8);
    } catch (error) {
      got = error;
    } finally {
      Object.defineProperty(target, key, had);
    }
    assert.deepEqual(got, want, `replacing ${String(key)}`);
    assert.deepEqual(area, [1, 4, 3, 8], `mirroring with ${String(key)} replaced`);
  }
});

test('a hostile or revoked proxy reads as no data instead of throwing', () => {
  for (const bad of [throwing({}), throwing([]), revoked()]) {
    assert.deepEqual(check(bad), [{ code: 'incomplete-frame' }]);
    assert.deepEqual(check(frame(bad)), [{ code: 'incomplete-frame' }]);
    assert.deepEqual(check(frame([bad])), HOLE);
    assert.deepEqual(check(frame([box('a', bad, 0)])), [{ code: 'incomplete-box', blocks: ['a'] }]);
    const mirrored = mirrorArea(bad, 8);
    assert.equal(mirrored.length, 4);
    assert.ok(Number.isNaN(mirrored[1]) && Number.isNaN(mirrored[3]));
  }
});

test('each field is described once and never got, even for a box listed twice', () => {
  /** @type {Record<string, number>} */ const described = {};
  let gets = 0;
  /** @param {string} name @param {object} target */
  const counted = (name, target) => new Proxy(target, {
    get(t, key, receiver) {
      gets += 1;
      return Reflect.get(t, key, receiver);
    },
    getOwnPropertyDescriptor(t, key) {
      const at = `${name}.${String(key)}`;
      described[at] = (described[at] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const twice = counted('box', top());
  const list = counted('list', [twice, twice]);
  const findings = check(counted('frame', frame(list)));
  assert.deepEqual(findings, [{ code: 'unpinned-overlap', blocks: ['a', 'a'] }]);
  assert.equal(gets, 0);
  const keys = Object.keys(described);
  assert.ok(keys.includes('box.w') && keys.includes('list.length') && keys.includes('frame.boxes'));
  for (let i = 0; i < keys.length; i++) assert.equal(described[keys[i]], 1, `${keys[i]} is described once`);
});

test('an area shared by two boxes, or a list that is also an area, is described once', () => {
  /** @type {Record<string, number>} */ const described = {};
  /** @param {string} name @param {object} target */
  const counted = (name, target) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      const at = `${name}.${String(key)}`;
      described[at] = (described[at] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const area = counted('area', [1, 1, 2, 3]);
  assert.deepEqual(check(frame([box('a', area, 0), box('c', area, 0)])), OVERLAP);
  /** @type {unknown[]} */ const self = [];
  const list = counted('list', self);
  self.push(box('a', list, 0));
  assert.deepEqual(check(frame(list)), [{ code: 'incomplete-box', blocks: ['a'] }]);
  const keys = Object.keys(described);
  assert.ok(keys.includes('area.length') && keys.includes('area.3') && keys.includes('list.length'));
  for (let i = 0; i < keys.length; i++) assert.equal(described[keys[i]], 1, `${keys[i]} is described once`);
});

test('a symbol is no number: it is refused before any arithmetic, never thrown', () => {
  const mirrored = mirrorArea([1, 1, 2, Symbol('line')], 8);
  assert.deepEqual([mirrored[0], mirrored[2], mirrored[3]], [1, 2, 9]);
  assert.ok(Number.isNaN(mirrored[1]));
  assert.ok(Number.isNaN(mirrorArea([1, 1, 2, 3], /** @type {any} */ (Symbol('cols')))[1]));
  const odd = box('b', [2, 1, 3, 3], 64, { x: Symbol('x') });
  assert.deepEqual(check(frame([top(), odd])), [{ code: 'incomplete-box', blocks: ['b'] }]);
  assert.deepEqual(check(frame([top(), box('b', [2, 1, 3, Symbol('line')], 64)])),
    [{ code: 'incomplete-box', blocks: ['b'] }]);
  assert.deepEqual(check({ ...frame([top()]), scroll_w: Symbol('w') }), [{ code: 'incomplete-frame' }]);
});

test('column counts must be safe and at least one, so no column is lost to rounding', () => {
  const big = mirrorArea([1, 1, 2, 2], Number.MAX_SAFE_INTEGER);
  assert.ok(Number.isNaN(big[1]) && Number.isNaN(big[3]), 'cols + 2 past MAX_SAFE_INTEGER mirrors nothing');
  for (const cols of [0, -1, 1.5, NaN]) {
    const none = mirrorArea([1, 1, 2, 2], cols);
    assert.ok(Number.isNaN(none[1]) && Number.isNaN(none[3]), `cols ${cols} mirrors nothing`);
  }
  assert.deepEqual(mirrorArea([1, 2, 2, 3], 4), [1, 3, 2, 4]);
  assert.deepEqual(check({ ...frame([top()]), cols: 2 ** 53 }), [{ code: 'incomplete-frame' }]);
  assert.deepEqual(check({ ...frame([top()]), cols: Number.MAX_SAFE_INTEGER }), [{ code: 'incomplete-frame' }]);
});

test('a replaced Map changes no row track in the suite', () => {
  const section = () => ({
    id: 'hero', type: 'section',
    blocks: [
      { id: 'heading', type: 'heading', text: 'Bold type with more room to grow' },
      { id: 'body', type: 'text', text: 'A small note' },
      { id: 'image', type: 'image', src: 'cover.png', caption: 'A cover' },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: {
        wide: { cols: 24, ref: true, places: { heading: { area: [1, 2, 2, 19] }, image: { area: [2, 5, 3, 23] } } },
        compact: { cols: 8 },
      },
    },
  });
  const want = runStressSuite(/** @type {any} */ (section()));
  const saved = globalThis.Map;
  /** @type {unknown} */ let got;
  globalThis.Map = /** @type {any} */ (class extends saved { get() { return undefined; } });
  try {
    got = runStressSuite(/** @type {any} */ (section()));
  } catch (error) {
    got = error;
  } finally {
    globalThis.Map = saved;
  }
  assert.equal(globalThis.Map, saved);
  assert.deepEqual(got, want);
});
