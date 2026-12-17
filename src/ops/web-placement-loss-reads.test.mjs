// Sections, layouts, frames, places, blocks and areas are read as own data: no prototype supplies a key, a hole or a
// get trap supplies no line, no page-replaceable prototype member runs, and a hostile proxy reads as no data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { referenceFrame, webColumns, webPlacementLoss, webStackGroups } from './web-placement-loss.js';

const STACK = 'Web placement becomes a single-column stack.';
/** @param {string} blockId */
const loss = (blockId) => ({ path: 'layout', reason: STACK, blockId });
/** @param {unknown} places */
const layoutOf = (places) => ({ mode: 'place', frames: { wide: { ref: true, cols: 4, places } } });
const side = () => ({ left: { area: [1, 1, 2, 3] }, right: { area: [1, 3, 2, 5] } });
const blocks = () => [{ id: 'left' }, { id: 'right' }];
/** @param {unknown} [places] */
const section = (places = side()) => ({ layout: layoutOf(places), blocks: blocks() });

/** Runs `run` with `key` set on `proto` and takes it off again whatever happens. An index planted on Array.prototype
 * grows its length, so that is put back too. Returns what `run` returned, to assert once the prototype is clean.
 * @template T @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => T} run
 * @returns {T} */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    return run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('an accessor is no data, and its key never reads Object.prototype.value', () => {
  let runs = 0;
  const page = { blocks: blocks(), get layout() { runs += 1; return undefined; } };
  const got = polluted(Object.prototype, 'value', layoutOf(side()), () => [webPlacementLoss(page),
    referenceFrame(page), webStackGroups(page), webColumns(page).cols]);
  assert.deepEqual(got, [undefined, undefined, [], 0]);
  assert.equal(runs, 0);
});

test('a hole in an area is no line, whatever Array.prototype holds', () => {
  const holed = { left: { area: [1, 1, 2, 3] }, right: { area: [1, , 2, 5] } };
  const got = polluted(Array.prototype, 1, 3, () => [webPlacementLoss(section(holed)),
    webStackGroups(section(holed))]);
  assert.deepEqual(got, [undefined, []]);
  assert.deepEqual(webPlacementLoss(section()), loss('left'), 'a whole area still places');
});

test('a get trap never supplies an area line or a list length', () => {
  const three = new Proxy([1, 3, 2], { get: (t, k) => (k === 'length' ? 4 : k === '3' ? 5 : Reflect.get(t, k)) });
  assert.equal(webPlacementLoss(section({ left: { area: [1, 1, 2, 3] }, right: { area: three } })), undefined);
  const list = new Proxy(blocks(), { get: (t, k) => (k === 'length' ? 0 : Reflect.get(t, k)) });
  assert.deepEqual(webPlacementLoss({ layout: layoutOf(side()), blocks: list }), loss('left'));
});

test('a frame named "" is no reference frame', () => {
  for (const mode of ['place', 'flow']) {
    const page = { layout: { mode, frames: { '': { cols: 4, places: side() } } }, blocks: blocks() };
    assert.equal(referenceFrame(page), undefined);
    assert.equal(webPlacementLoss(page), undefined, mode);
    assert.deepEqual(webStackGroups(page), [], mode);
    assert.equal(webColumns(page).cols, 0, mode);
  }
});

test('a hostile or revoked proxy anywhere reads as no data and never throws', () => {
  const at = side();
  const pages = [throwing({}), { layout: throwing({}), blocks: blocks() },
    { layout: { mode: 'place', frames: throwing({}) }, blocks: blocks() },
    { layout: layoutOf(throwing({})), blocks: blocks() },
    { layout: layoutOf(at), blocks: throwing([]) }, { layout: layoutOf(at), blocks: revoked() },
    { layout: layoutOf(at), blocks: [throwing({}), throwing({})] },
    section({ left: { area: [1, 1, 2, 3] }, right: { area: throwing([]) } }),
    section({ left: { area: [1, 1, 2, 3] }, right: { area: revoked() } }),
    section({ left: { area: [1, 1, 2, 3] }, right: throwing({}) })];
  for (let i = 0; i < pages.length; i += 1) {
    assert.doesNotThrow(() => referenceFrame(pages[i]), `referenceFrame ${i}`);
    assert.equal(webPlacementLoss(pages[i]), undefined, `webPlacementLoss ${i}`);
    assert.deepEqual(webStackGroups(pages[i]), [], `webStackGroups ${i}`);
    assert.deepEqual(webColumns(pages[i]).bands, [], `webColumns ${i}`);
  }
  assert.equal(referenceFrame({ layout: layoutOf(at), blocks: throwing([]) }), 'wide', 'a bad list keeps the frame');
});

test('a sparse list is walked by its own keys, never index by index up to its length', () => {
  let reads = 0;
  const sparse = [{ id: 'left' }];
  sparse[9] = { id: 'right' };
  sparse.length = 2 ** 20;
  const list = new Proxy(sparse, {
    getOwnPropertyDescriptor: (t, k) => { reads += 1; return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  assert.deepEqual(webPlacementLoss({ layout: layoutOf(side()), blocks: list }), loss('left'));
  assert.ok(reads < 10, `${reads} reads`);
});

test('no Array, String or Set prototype member a page can replace runs', () => {
  /** @type {[object, PropertyKey][]} */
  const members = [[Array.prototype, Symbol.iterator], [Array.prototype, 'find'], [Array.prototype, 'flatMap'],
    [Array.prototype, 'toSorted'], [Array.prototype, 'some'], [Array.prototype, 'every'], [Array.prototype, 'map'],
    [Array.prototype, 'filter'], [Array.prototype, 'sort'], [Array.prototype, 'findIndex'], [Array.prototype, 'flat'],
    [Array.prototype, 'includes'], [String.prototype, 'trim'], [Set.prototype, 'has'],
    [Set.prototype, Symbol.iterator]];
  const page = { layout: layoutOf({ ...side(), low: { area: [3, 1, 4, 5] } }),
    blocks: [{ id: 'left' }, { id: 'right' }, { id: 'low' }] };
  const held = new Set(['right']);
  for (let i = 0; i < members.length; i += 1) {
    const proto = members[i][0], key = members[i][1];
    const original = /** @type {Function} */ (Reflect.get(proto, key));
    let calls = 0;
    const got = polluted(proto, key, function counted(/** @type {unknown[]} */ ...args) {
      calls += 1;
      return Reflect.apply(original, this, args);
    }, () => [webPlacementLoss(page, held), webStackGroups(page, held),
      referenceFrame(page), webColumns(page).cols]);
    assert.deepEqual(got, [loss('left'), [['left', 'right']], 'wide', 4], String(key));
    assert.equal(calls, 0, `${String(key)} ran ${calls} times`);
  }
});

test('stack groups keep reading order, join through shared rows and skip held groups', () => {
  const places = { a: { area: [1, 1, 3, 2] }, b: { area: [1, 2, 2, 3] }, c: { area: [2, 2, 3, 3] },
    d: { area: [4, 1, 5, 2] }, e: { area: [4, 2, 5, 3] }, f: { area: [6, 1, 7, 3] } };
  const page = { layout: { mode: 'place', frames: { wide: { ref: true, cols: 2, places } } },
    blocks: [{ id: 'e' }, { id: 'f' }, { id: 'c' }, { id: 'd' }, { id: 'b' }, { id: 'a' }] };
  assert.deepEqual(webStackGroups(page), [['a', 'b', 'c'], ['d', 'e']]);
  assert.deepEqual(webStackGroups(page, new Set(['d', 'e'])), [['a', 'b', 'c']]);
  assert.deepEqual(webPlacementLoss(page, new Set(['a', 'b'])), loss('c'));
  const own = Object.fromEntries([['__proto__', { area: [1, 1, 2, 3] }], ['x', { area: [1, 3, 2, 5] }]]);
  const named = { layout: layoutOf(own),
    blocks: [{ id: '__proto__' }, { id: 'x' }] };
  assert.deepEqual(webStackGroups(named), [['__proto__', 'x']]);
});
