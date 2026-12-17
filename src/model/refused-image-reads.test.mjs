// Blocks, their slots, problems and the lists that hold them are read as own enumerable data: no getter runs, no
// prototype answers, a proxy is described once per key and asked for nothing else, and no replaced Array or Map member
// is leaned on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageProblem, inPageOrder, refusedImagesIn } from './refused-image.js';

const REFUSED = 'has an address the web page can’t use. Readers won’t see the picture.';
const bare = (id) => ({ blockId: id, message: `An image ${REFUSED}`, fix: 'src' });

/** Runs `read` with `key` of `owner` set to `value` as plain data, then puts the member back as it was. */
function swapped(owner, key, value, read) {
  const saved = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { value, writable: true, enumerable: false, configurable: true });
  try {
    return read();
  } finally {
    if (saved) Object.defineProperty(owner, key, saved);
    else delete owner[key];
  }
}

/** A proxy over `target` that counts each trap by key. */
function counted(target) {
  const gets = [], described = new Map();
  const proxy = new Proxy(target, {
    get(t, key, receiver) { gets.push(key); return Reflect.get(t, key, receiver); },
    getOwnPropertyDescriptor(t, key) {
      described.set(key, (described.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  return { proxy, gets, described };
}

const thrower = new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap'); } }));

test('a getter on a block, its child or its content never runs and never names or makes an image', () => {
  let runs = 0;
  const getter = (value) => ({ get() { runs++; return value; }, enumerable: true, configurable: true });
  const named = Object.defineProperty({ type: 'figure', id: 'x', src: 'javascript:x' }, 'alt', getter('Leaked'));
  const typed = Object.defineProperty({ id: 'y', src: 'javascript:y' }, 'type', getter('figure'));
  const slot = { type: 'image', id: 'z', src: 'javascript:z', child: Object.defineProperty({}, 'alt', getter('C')),
    content: Object.defineProperty({}, 'caption', getter('D')) };
  assert.deepEqual(refusedImagesIn([named, typed, slot]), [bare('x'), bare('z')]);
  assert.deepEqual(imageProblem(typed, 'refused'), []);
  assert.equal(runs, 0);
});

test('Object.prototype members never make an image, name it or describe it', () => {
  const planted = swapped(Object.prototype, 'type', 'figure', () => imageProblem({ id: 'p' }, 'failed'));
  assert.deepEqual(planted, []);
  const alt = swapped(Object.prototype, 'alt', 'Leaked', () => imageProblem({ type: 'figure', id: 'x' }, 'failed'));
  assert.deepEqual(alt, [{ blockId: 'x', message: 'An image didn’t load. Readers will see an empty space.',
    fix: 'src' }]);
});

test('a why that is not one of its own gives none and throws nothing', () => {
  const block = { type: 'figure', id: 'x', alt: 'Harbour' };
  for (const why of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'nope']) {
    assert.deepEqual(imageProblem(block, /** @type {any} */ (why)), [], why);
  }
  assert.equal(imageProblem(block, 'failed').length, 1);
});

test('a proxy block or slot is described once per key and asked for nothing', () => {
  const block = counted({ type: 'figure', id: 'x', src: 'javascript:x' });
  const both = counted({ alt: 'Harbour' });
  const shared = { type: 'image', id: 'y', src: 'javascript:y', child: both.proxy, content: both.proxy };
  const found = refusedImagesIn([block.proxy, shared]);
  assert.deepEqual(found.map((problem) => problem.blockId), ['x', 'y']);
  assert.equal(found[1].message, `Image “Harbour” ${REFUSED}`);
  for (const seen of [block, both]) {
    assert.deepEqual(seen.gets, []);
    for (const [key, times] of seen.described) assert.equal(times, 1, String(key));
  }
});

test('a block whose slot is a proxy that throws is still named, and throws nothing', () => {
  const block = { type: 'figure', id: 'b', src: 'javascript:b', child: thrower, content: thrower };
  assert.deepEqual(refusedImagesIn([thrower, block]), [bare('b')]);
  assert.deepEqual(imageProblem(block, 'refused'), [bare('b')]);
});

test('Array.prototype never fills a hole in the blocks', () => {
  const ghost = { type: 'figure', id: 'ghost', src: 'javascript:g' };
  const found = swapped(Array.prototype, 0, ghost, () => refusedImagesIn(/** @type {any} */ ([, ])));
  assert.deepEqual(found, []);
});

test('replaced Array and Map members never change the problems or their order', () => {
  const blocks = [{ type: 'figure', id: 'a', src: 'javascript:a' }, { type: 'figure', id: 'b', src: '/b.png' }];
  const a = { blockId: 'a' }, b = { blockId: 'b' };
  const replaced = () => { throw new Error('a replaced member was called'); };
  const run = () => [refusedImagesIn(blocks), inPageOrder([b, a], blocks)];
  const keys = [[Array.prototype, 'flatMap'], [Array.prototype, 'map'], [Array.prototype, 'sort'],
    [Array.prototype, Symbol.iterator], [Map.prototype, 'get'], [Map.prototype, 'set']];
  for (const [owner, key] of keys) {
    let got;
    try {
      got = swapped(owner, key, replaced, run);
    } catch (error) {
      got = { threw: String(error) };
    }
    assert.deepEqual(got, [[bare('a')], [a, b]], String(key));
  }
});

test('a getter among the problems or on a blockId never runs', () => {
  let runs = 0;
  const a = { blockId: 'a' }, b = { blockId: 'b' };
  const blocks = [{ id: 'a' }, { id: 'b' }];
  const listed = Object.defineProperty([b, a], 1, { get() { runs++; return a; }, enumerable: true });
  assert.deepEqual(inPageOrder(listed, blocks), []);
  const late = /** @type {{ blockId: string }} */ (Object.defineProperty({}, 'blockId',
    { get() { runs++; return 'a'; }, enumerable: true }));
  assert.deepEqual(inPageOrder([late, b, a], blocks), [a, b, late]);
  const page = Object.defineProperty({}, 'id', { get() { runs++; return 'b'; }, enumerable: true });
  assert.deepEqual(inPageOrder([b, a], [page, { id: 'a' }]), [a, b]);
  assert.equal(runs, 0);
});

test('a list proxy is described once per key, its length too, and asked for nothing else', () => {
  const a = { blockId: 'a' }, b = { blockId: 'b' };
  const problems = counted([b, a]), pages = counted([{ id: 'a' }, { id: 'b' }]);
  assert.deepEqual(inPageOrder(/** @type {any} */ (problems.proxy), /** @type {any} */ (pages.proxy)), [a, b]);
  const blocks = counted([{ type: 'figure', id: 'x', src: 'javascript:x' }]);
  assert.deepEqual(refusedImagesIn(/** @type {any} */ (blocks.proxy)), [bare('x')]);
  for (const seen of [problems, pages, blocks]) {
    assert.deepEqual(seen.gets, []);
    assert.equal(seen.described.get('length'), 1);
    for (const [key, times] of seen.described) assert.equal(times, 1, String(key));
  }
  let reads = 0;
  const once = new Proxy([a], { getOwnPropertyDescriptor(target, key) {
    if (key === 'length' && ++reads > 1) throw new Error('length described twice');
    return Reflect.getOwnPropertyDescriptor(target, key);
  } });
  assert.deepEqual(inPageOrder(/** @type {any} */ (once), [{ id: 'a' }]), [a]);
});

test('a replaced Array.prototype.find never hides a refused image or its name', () => {
  const blocks = [{ type: 'figure', id: 'a', src: 'javascript:a' },
    { type: 'image', id: 'b', alt: 'Harbour', child: { src: 'javascript:b' } }];
  const replaced = () => { throw new Error('a replaced member was called'); };
  const got = swapped(Array.prototype, 'find', replaced,
    () => [refusedImagesIn(blocks), imageProblem(blocks[1], 'failed')]);
  assert.deepEqual(got, [[bare('a'), { blockId: 'b', message: `Image “Harbour” ${REFUSED}`, fix: 'src' }],
    [{ blockId: 'b', message: 'Image “Harbour” didn’t load. Readers will see a broken image with its description.',
      fix: 'src' }]]);
});
