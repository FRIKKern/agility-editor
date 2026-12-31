// drag.js reads its ids, pointer, state, blocks and places as own data, with built-ins taken at load.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snapshot } from '../../geometry/snapshot.js';
import * as drag from './drag.js';

const UNREADABLE = 'The drag cannot read its blocks, places or state';
const OriginalTypeError = TypeError;
/** Untyped, as the hostile inputs here are. */
const { startDrag, updateDrag, dropDragOps } = /** @type {any} */ (drag);

/** @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {any} */ ({ __proto__: null, value, writable: true, configurable: true });

/** The error `read` throws, or undefined. */
function thrown(read) {
  try {
    read();
  } catch (error) {
    return error;
  }
}

/** Runs `read` with `key` of `owner` set to `value`, and always puts the original back. */
function replaced(owner, key, value, read) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, field(value));
  try {
    return read();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
  }
}

const grid = () => snapshot({ left: 0, cols: Array(8).fill(30), rows: Array(8).fill(30) });
const section = () => ({
  type: 'section', id: 's',
  blocks: [{ id: 'a', type: 'figure', alt: 'A', src: 'x.png' }, { id: 'b', type: 'paragraph', text: 'B' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: {
      a: { area: [1, 1, 3, 3], z: 2, focal: [0.5, 0.5] }, b: { area: [4, 1, 5, 3] } } } } },
});

/** A copy drag of `id` one column right, moved but not dropped. */
const moved = (sec, id) => updateDrag(startDrag(sec, 'wide', [id], { x: 0, y: 0, alt: true }, grid()), { x: 30, y: 0 });

/** @param {unknown} error */
function refusedOnly(error) {
  assert.ok(error instanceof OriginalTypeError, String(error));
  assert.equal(error.message, UNREADABLE);
}

test('a replaced Array, Math, Object, Map or structuredClone member changes no copy drop', () => {
  const sec = section(), state = moved(sec, 'a'), want = dropDragOps(sec, state);
  assert.deepEqual(want[1], { op: 'place', section: 's', frame: 'wide', id: 'a-copy', area: [1, 2, 3, 4], z: 3,
    focal: [0.5, 0.5] });
  const cases = [
    [Array.prototype, 'filter', () => []], [Array.prototype, 'push', () => 0], [Array.prototype, 'map', () => []],
    [Array.prototype, Symbol.iterator, function* none() {}], [Math, 'max', () => 99], [Object, 'values', () => []],
    [globalThis, 'structuredClone', () => ({})], [Map.prototype, 'get', () => undefined],
    [Map.prototype, 'set', function () { return this; }], [globalThis, 'Map', class Empty {}],
  ];
  for (const [owner, key, value] of cases) {
    let got;
    const error = replaced(owner, key, value, () => thrown(() => { got = dropDragOps(sec, state); }));
    assert.equal(error, undefined, String(key));
    assert.deepEqual(got, want, String(key));
  }
  assert.equal(typeof Array.prototype.filter, 'function');
});

test('a replaced sort keeps a group copy in paint order', () => {
  const sec = section();
  sec.layout.frames.wide.places.b.z = 5;
  const start = startDrag(sec, 'wide', ['a', 'b'], { x: 0, y: 0, alt: true }, grid());
  const state = updateDrag(start, { x: 30, y: 0 }), want = dropDragOps(sec, state);
  assert.deepEqual(want.filter((op) => op.op === 'place').map(({ id, z }) => [id, z]), [['a-copy', 6], ['b-copy', 7]]);
  const reverse = function () { return this.reverse(); };
  const got = replaced(Array.prototype, 'sort', reverse, () => dropDragOps(sec, state));
  assert.deepEqual(got, want);
});

test('an inherited z, focal, members, copy or index is none', () => {
  const sec = section();
  const z = replaced(Object.prototype, 'z', 50, () => dropDragOps(sec, moved(sec, 'a')));
  assert.equal(z[1].z, 3);
  const focal = replaced(Object.prototype, 'focal', [0, 0], () => dropDragOps(sec, moved(sec, 'b')));
  assert.equal(Object.hasOwn(focal[1], 'focal'), false);
  const state = moved(sec, 'a');
  const update = replaced(Object.prototype, 'members', [], () => thrown(() => updateDrag(state, { x: 60, y: 0 })));
  assert.equal(update, undefined);
  const plain = { ...state };
  delete plain.copy;
  const copied = replaced(Object.prototype, 'copy', true, () => dropDragOps(sec, plain));
  assert.deepEqual(copied, [{ op: 'place', section: 's', frame: 'wide', id: 'a', area: [1, 2, 3, 4] }]);
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  let hole;
  try {
    Object.defineProperty(Array.prototype, 0, field('a'));
    hole = thrown(() => startDrag(sec, 'wide', Array(1), { x: 0, y: 0 }, grid()));
  } finally {
    delete Array.prototype[0];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
  refusedOnly(hole);
});

test('a getter on an id, alt, copy, blocks, a block or a place never runs and refuses the drag', () => {
  let runs = 0;
  const getter = (value) => ({ get: () => (runs++, value), enumerable: true, configurable: true });
  const sec = section(), state = moved(sec, 'a');
  const errors = [
    thrown(() => startDrag(sec, 'wide', Object.defineProperty([], 0, getter('a')), { x: 0, y: 0 }, grid())),
    thrown(() => startDrag(sec, 'wide', ['a'], Object.defineProperty({ x: 0, y: 0 }, 'alt', getter(true)), grid())),
    thrown(() => dropDragOps(sec, Object.defineProperty({ ...state }, 'copy', getter(true)))),
    thrown(() => dropDragOps(Object.defineProperty(section(), 'blocks', getter([])), state)),
  ];
  const block = section();
  Object.defineProperty(block.blocks[0], 'alt', getter('A'));
  errors.push(thrown(() => dropDragOps(block, moved(block, 'a'))));
  const place = section();
  Object.defineProperty(place.layout.frames.wide.places.b, 'z', getter(9));
  errors.push(thrown(() => dropDragOps(place, moved(place, 'a'))));
  for (const error of errors) refusedOnly(error);
  assert.equal(runs, 0);
});

test('a hostile proxy, a revoked one or a false length throws a fresh TypeError, never its own', () => {
  class Planted extends Error {}
  const trap = () => { throw new Planted('trap'); };
  const sec = section(), state = moved(sec, 'a');
  const loud = new Proxy({ x: 0, y: 0 }, { get: trap, getOwnPropertyDescriptor: trap, has: trap, ownKeys: trap });
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  const half = { value: 2.5, writable: true, enumerable: false, configurable: false };
  const lying = new Proxy([], {
    getOwnPropertyDescriptor: (t, key) => (key === 'length' ? half : Reflect.getOwnPropertyDescriptor(t, key)),
  });
  const proxied = section();
  proxied.blocks[0] = new Proxy(proxied.blocks[0], { ownKeys: trap });
  const errors = [
    thrown(() => startDrag(sec, 'wide', ['a'], loud, grid())),
    thrown(() => startDrag(sec, 'wide', proxy, { x: 0, y: 0 }, grid())),
    thrown(() => startDrag(sec, 'wide', lying, { x: 0, y: 0 }, grid())),
    thrown(() => updateDrag(proxy, { x: 0, y: 0 })),
    thrown(() => dropDragOps(proxied, moved(proxied, 'a'))),
  ];
  for (const error of errors) {
    assert.ok(!(error instanceof Planted));
    refusedOnly(error);
  }
  // A block that holds itself is copied with its cycle, as structuredClone kept it.
  const cyclic = section();
  cyclic.blocks[0].self = cyclic.blocks[0];
  const [insert] = dropDragOps(cyclic, moved(cyclic, 'a'));
  assert.equal(insert.block.self.self, insert.block.self);
  assert.equal(state.copy, true);
});

test('a drop past an Array.prototype index setter and a replaced TypeError keeps its ops and its refusals', () => {
  const sec = section(), state = moved(sec, 'a'), want = dropDragOps(sec, state);
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  let fired = 0, got;
  try {
    for (let i = 0; i < 4; i++) {
      Object.defineProperty(Array.prototype, i, { set() { fired++; }, get() {}, configurable: true });
    }
    got = dropDragOps(sec, state);
  } finally {
    for (let i = 0; i < 4; i++) delete Array.prototype[i];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(fired, 0);
  assert.deepEqual(got, want);
  class Planted extends Error {}
  const error = replaced(globalThis, 'TypeError', Planted, () => thrown(() => startDrag(sec, 'wide', [, 'b'],
    { x: 0, y: 0 }, grid())));
  assert.equal(globalThis.TypeError, OriginalTypeError);
  refusedOnly(error);
  assert.equal(startDrag(sec, 'wide', [], { x: 0, y: 0 }, grid()), null);
});

test('a group drag hands group-move.js own-data copies and builds its drop past a replaced map', () => {
  let runs = 0;
  const getter = (value) => ({ get: () => (runs++, value), enumerable: true, configurable: true });
  const sec = section(), ids = ['a', 'b'], point = { x: 0, y: 0, alt: true };
  const errors = [
    thrown(() => startDrag(Object.defineProperty(section(), 'blocks', getter([])), 'wide', ids, point, grid())),
    thrown(() => startDrag(sec, 'wide', ids, Object.defineProperty({ y: 0 }, 'x', getter(0)), grid())),
  ];
  const start = startDrag(sec, 'wide', ids, point, grid());
  errors.push(thrown(() => updateDrag(Object.defineProperty({ ...start }, 'copy', getter(true)), { x: 30, y: 0 })));
  for (const error of errors) refusedOnly(error);
  assert.equal(runs, 0);
  const plain = { ...updateDrag(start, { x: 30, y: 0 }), copy: false }, want = dropDragOps(sec, plain);
  assert.deepEqual(want.map(({ id, area }) => [id, area]), [['a', [1, 2, 3, 4]], ['b', [4, 2, 5, 4]]]);
  for (const [key, value] of [['map', () => []], [Symbol.iterator, function* none() {}]]) {
    let got;
    const error = replaced(Array.prototype, key, value, () => thrown(() => { got = dropDragOps(sec, plain); }));
    assert.equal(error, undefined, String(key));
    assert.deepEqual(got, want, String(key));
  }
});
