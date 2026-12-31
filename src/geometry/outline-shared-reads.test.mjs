// Lists whose key list lies, bound fields behind a changing trap, and sections shared many times over: each read
// once per call, each list checked key by key, and a shared section repeated without being walked again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeOutlineReadingOrder, extractOutline } from './outline.js';

/** @param {string} id @param {number} level @param {string} text @returns {any} */
const heading = (id, level, text) => ({ type: 'heading', id, level, heading: text });
/** @param {string} id @param {any[]} blocks @returns {any} */
const section = (id, ...blocks) => ({ type: 'section', id, blocks });

test('a list whose own keys are not exactly its indices and length is no list', () => {
  const keyed = (/** @type {(string | symbol)[]} */ keys) => computeOutlineReadingOrder(
    /** @type {any} */ ({ blocks: new Proxy([heading('b', 1, 'B')], { ownKeys: () => keys }) }));
  assert.deepEqual(keyed(['0', 'length']), ['b']);
  for (const bad of ['01', '-0', '0.5', '-1', '1', '+0', ' 0', '0x0', Symbol('0')]) {
    assert.deepEqual(keyed([bad, 'length']), [], String(bad));
  }
});

test('a length that is no whole count from 0 to 2^32 - 1 makes no list', () => {
  for (const length of [-1, 1.5, NaN, Infinity, 2 ** 32, '1']) {
    const list = new Proxy([], {
      getOwnPropertyDescriptor: (t, key) => (key === 'length'
        ? { value: length, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key)),
      ownKeys: () => ['length'],
    });
    assert.deepEqual(computeOutlineReadingOrder(/** @type {any} */ ({ blocks: list })), [], String(length));
  }
});

test('two headings bound to one field read it once, so a changing trap cannot split them', () => {
  let asked = 0, got = 0;
  const hero = new Proxy({ title: 'One' }, {
    get: (t, key) => (key === 'title' ? (got++ === 0 ? 'One' : 'Two') : Reflect.get(t, key)),
    getOwnPropertyDescriptor(t, key) {
      const entry = Reflect.getOwnPropertyDescriptor(t, key);
      if (key === 'title' && entry) entry.value = asked++ === 0 ? 'One' : 'Two';
      return entry;
    },
  });
  const binding = { field: 'hero.title' };
  const blocks = [{ ...heading('a', 1, 'Local'), binding }, { ...heading('b', 2, 'Local'), binding }];
  for (const [doc, opts] of [[{ blocks }, { values: { hero } }], [{ hero, blocks }, undefined]]) {
    asked = 0;
    got = 0;
    const outline = extractOutline(/** @type {any} */ (doc), /** @type {any} */ (opts));
    assert.deepEqual(outline.flat.map((h) => h.text), ['One', 'One']);
    assert.ok(asked + got <= 1, `title read ${asked + got} times`);
  }
});

test('a bound field reads own data only: no prototype, getter or list supplies it', () => {
  const values = { hero: Object.create({ title: 'Inherited' }), list: Object.assign(['x'], { title: 'Listed' }),
    lazy: Object.defineProperty({}, 'title', { enumerable: true, get: () => 'Getter' }),
    hidden: Object.defineProperty({}, 'title', { value: 'Hidden', enumerable: false }) };
  const text = (/** @type {string} */ field) => extractOutline(/** @type {any} */ ({
    blocks: [{ ...heading('h', 1, 'Local'), binding: { field, fallback: 'Fallback' } }],
  }), { values }).flat[0].text;
  assert.equal(text('hero.title'), 'Fallback');
  assert.equal(text('list.title'), 'Fallback');
  assert.equal(text('lazy.title'), 'Fallback');
  assert.equal(text('hidden.title'), 'Hidden');
  assert.equal(text('__proto__.title'), 'Fallback');
  assert.equal(text('hero.missing'), 'Fallback');
});

test('a section shared at every level is walked once, its locations repeated as before', () => {
  let shared = section('leaf');
  for (let i = 1; i <= 40; i++) shared = section(`level-${i}`, shared, shared);
  assert.deepEqual(computeOutlineReadingOrder({ blocks: [shared] }), []);

  let small = section('leaf', heading('h', 2, 'Leaf'), { type: 'paragraph', id: 'p' });
  for (let i = 1; i <= 8; i++) small = section(`small-${i}`, small, small);
  const order = computeOutlineReadingOrder({ blocks: [small] });
  assert.equal(order.length, 2 * 2 ** 8);
  assert.ok(order.every((id, i) => id === (i % 2 === 0 ? 'h' : 'p')));
  const outline = extractOutline({ blocks: [small] });
  assert.equal(outline.flat.length, 2 ** 8);
  assert.ok(outline.flat.every((h) => h.sectionId === 'leaf'));
});
