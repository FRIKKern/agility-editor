// Documents, frames, outlines and bounds handed to the outline are read as own data: no prototype, getter, replaced
// built-in or proxy trap decides an order, a heading, a finding or a jump, and a section inside itself ends.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeOutlineReadingOrder, detectHeadingSkips, extractOutline, resolveOutlineAnchor,
} from './outline.js';

/** @param {string} id @param {number} level @param {string} text @returns {any} */
const heading = (id, level, text) => ({ type: 'heading', id, level, heading: text });
/** @returns {any} */ const section = (/** @type {string} */ id, /** @type {any[]} */ ...blocks) =>
  ({ type: 'section', id, blocks });
/** @returns {any} */ const box = (/** @type {number} */ y) => ({ x: 0, y, w: 100, h: 20 });
/** @returns {any} */ const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
/** @returns {any} */ const throwing = () => new Proxy([], new Proxy({}, { get() { return () => { throw 1; }; } }));

/** Defines each [target, key, value] for the length of `run`, then restores what was there.
 * @param {[object, PropertyKey, PropertyDescriptor][]} changes @param {() => unknown} run */
function patched(changes, run) {
  const define = Object.defineProperty, saved = changes.map(([t, key]) => Object.getOwnPropertyDescriptor(t, key));
  let i = 0;
  try {
    for (; i < changes.length; i++) define(changes[i][0], changes[i][1], { configurable: true, ...changes[i][2] });
    return run();
  } finally {
      for (let j = i - (i === changes.length ? 1 : 0); j >= 0; j--) {
      const target = changes[j][0], key = changes[j][1], entry = saved[j];
      if (entry) define(target, key, entry);
      else delete (/** @type {any} */ (target))[key];
    }
  }
}

const doc = section('s', heading('top', 1, 'Straße Guide'), { type: 'paragraph', id: 'p', text: 'Body' },
  section('inner', heading('jump', 3, '  ')));
const framed = {
  ...section('f', heading('right', 2, 'Right'), heading('left', 1, 'Left'), heading('loose', 2, 'Loose')),
  layout: { mode: 'place', frames: { wide: { ref: true, places: {
    right: { area: [1, 5, 2, 9] }, left: { area: [1, 1, 2, 5] },
  } } } },
};
/** Every public call, raw; `summary` reads the results only once built-ins are back. */
function runAll() {
  const outline = extractOutline(doc), order = computeOutlineReadingOrder(framed, { order: 'visual', frame: 'wide' });
  const jump = resolveOutlineAnchor(outline, '#strasse-guide', { blocks: { p: box(40) } });
  return { outline, order, findings: detectHeadingSkips(outline), jump };
}
/** @param {any} raw */
const summary = ({ outline, order, findings, jump }) => ({
  order,
  slugs: outline.flat.map((/** @type {any} */ h) => `${h.slug}:${h.sectionId}:${h.level}`),
  tree: outline.tree.map((/** @type {any} */ n) => `${n.blockId}>${n.children.map((/** @type {any} */ c) => c.blockId)}`
  ),
  findings: findings.map((/** @type {any} */ f) => `${f.code}:${f.blockId}`),
  jump,
});
const expected = {
  order: ['left', 'right', 'loose'],
  slugs: ['strasse-guide:s:1', 'heading:inner:3'],
  tree: ['top>jump'],
  findings: ['skipped-heading-level:jump', 'empty-heading:jump'],
  jump: { slug: 'strasse-guide', blockId: 'top', targetId: 'p', x: 0, y: 40, bounds: box(40) },
};

test('the untouched calls give the expected outline', () => assert.deepEqual(summary(runAll()), expected));

test('replaced built-ins change no order, slug, finding or jump', () => {
  const boom = { value() { throw new Error('replaced built-in ran'); } };
  const A = Array.prototype, S = String.prototype, R = RegExp.prototype;
  /** @type {[object, PropertyKey, PropertyDescriptor][]} */ const changes = [
    ...['map', 'push', 'sort', 'find', 'every', 'indexOf', 'at', 'flatMap', 'pop', Symbol.iterator]
      .map((k) => /** @type {[object, PropertyKey, PropertyDescriptor]} */ ([A, k, boom])),
    ...['replace', 'normalize', 'toLowerCase', 'trim', 'codePointAt', 'slice']
      .map((k) => /** @type {[object, PropertyKey, PropertyDescriptor]} */ ([S, k, boom])),
    [R, 'exec', boom], [R, 'test', boom], [R, Symbol.replace, boom], [Map.prototype, 'set', boom],
    [Map.prototype, 'has', boom], [Set.prototype, 'has', boom], [Set.prototype, 'add', boom], [Object, 'values', boom],
    [Object, 'hasOwn', boom], [Object, 'getOwnPropertyDescriptor', boom], [Reflect, 'ownKeys', boom],
    [Reflect, 'defineProperty', boom], [Array, 'isArray', boom], [Math, 'max', boom], [Math, 'min', boom],
    [Math, 'round', boom], [Number, 'isFinite', boom], [Number, 'isInteger', boom],
  ];
  // model/binding.js's resolveBlockValue reads Map.prototype.get and Array.prototype.reduce live, so both stay.
  const got = patched(changes, () => {
    try {
      return runAll();
    } catch (error) {
      return { error };
    }
  });
  assert.equal(/** @type {any} */ (got).error, undefined);
  assert.deepEqual(summary(got), expected);
});

test('a polluted prototype supplies no section, block, place, heading or bounds', () => {
  const injected = [heading('ghost', 1, 'Ghost')];
  const got = patched([
    [Object.prototype, 'sections', { value: [section('x', ...injected)] }],
    [Object.prototype, 'blocks', { value: { real: box(5) } }],
    [Object.prototype, 'binding', { set() { throw new Error('setter ran'); } }],
    [Array.prototype, '1', { value: heading('hole', 1, 'Hole') }],
    [Array.prototype, '0', { get: () => heading('ghost', 1, 'Ghost'), set() { throw new Error('index setter'); } }],
  ], () => {
    const outline = extractOutline({ blocks: [{ ...heading('real', 1, 'Real'), binding: { field: 'f' } }] });
    return {
      ids: outline.flat.map((h) => h.blockId),
      bound: outline.flat.length === 1 && Object.hasOwn(outline.flat[0], 'binding'),
      holes: computeOutlineReadingOrder({ blocks: [, heading('b', 2, 'B')] }), // eslint-disable-line no-sparse-arrays
      jump: resolveOutlineAnchor(outline, 'real', {}),
    };
  });
  assert.deepEqual(got, { ids: ['real'], bound: true, holes: [], jump: null });
});

test('getters are never run and give no value', () => {
  let ran = 0;
  const getter = { enumerable: true, get() { ran += 1; return 'heading'; } };
  const block = /** @type {any} */ (Object.defineProperties({ id: 'g', heading: 'Plain' }, { type: getter }));
  const lazy = Object.defineProperties({ id: 'h', type: 'heading' }, { heading: getter, level: getter });
  const list = Object.defineProperty([heading('a', 1, 'A')], 0, getter);
  const bounds = /** @type {any} */ (Object.defineProperties({ x: 0, w: 10, h: 10 }, { y: getter }));
  const outline = extractOutline({ blocks: [block, lazy] });
  assert.deepEqual(outline.flat.map((h) => [h.blockId, h.level, h.text]), [['g', 2, 'Plain'], ['h', 2, '']]);
  assert.deepEqual(computeOutlineReadingOrder({ blocks: list }), []);
  assert.equal(resolveOutlineAnchor(outline, 'plain', { blocks: { g: bounds } }), null);
  assert.equal(ran, 0);
});

test('hostile and revoked proxies read as absent data, never a throw', () => {
  for (const hostile of [revoked(), throwing()]) {
    assert.deepEqual(extractOutline(hostile), { readingOrder: [], flat: [], tree: [] });
    assert.deepEqual(extractOutline({ blocks: [hostile, heading('k', 1, 'Kept')] }).flat.map((h) => h.slug), ['kept']);
    assert.deepEqual(computeOutlineReadingOrder({ blocks: hostile }), []);
    assert.deepEqual(computeOutlineReadingOrder(framed, hostile), ['right', 'left', 'loose']);
    assert.deepEqual(extractOutline(doc, { values: hostile }).flat.map((h) => h.slug), ['strasse-guide', 'heading']);
    assert.deepEqual(detectHeadingSkips(hostile), []);
    const skips = detectHeadingSkips(/** @type {any} */ ({ flat: [hostile] }));
    assert.deepEqual(skips, [{ code: 'empty-heading', blockId: undefined }]);
    assert.equal(resolveOutlineAnchor(hostile, 'x', hostile), null);
    assert.equal(resolveOutlineAnchor(extractOutline(doc), 'strasse-guide', hostile), null);
  }
});

test('a shared object is described once per key per call, so a changing trap cannot split an answer', () => {
  /** @type {Record<string, number>} */ const asked = {};
  let flips = 0;
  const target = heading('shared', 2, 'Shared');
  const shared = new Proxy(target, {
    get: (t, key) => (key === 'type' ? (flips++ === 0 ? 'heading' : 'paragraph') : Reflect.get(t, key)),
    getOwnPropertyDescriptor(t, key) {
      asked[String(key)] = (asked[String(key)] ?? 0) + 1;
      const entry = Reflect.getOwnPropertyDescriptor(t, key);
      if (key === 'type' && entry) entry.value = flips++ === 0 ? 'heading' : 'paragraph';
      return entry;
    },
  });
  const outline = extractOutline({ sections: [section('a', shared), section('b', shared)] });
  assert.deepEqual(outline.readingOrder, ['shared', 'shared']);
  assert.equal(outline.flat.length, 2);
  assert.equal(asked.type, 1);
  assert.ok(Object.values(asked).every((n) => n === 1), JSON.stringify(asked));
});

test('lists with extra keys, odd indices or a non-data length are no lists', () => {
  const extra = Object.assign([heading('e', 1, 'E')], { more: 1 });
  const odd = new Proxy([heading('o', 1, 'O')], { ownKeys: () => ['0', '01', 'length'] });
  const negative = Object.assign([heading('n', 1, 'N')], { '-0': 1 });
  for (const blocks of [extra, odd, negative]) assert.deepEqual(computeOutlineReadingOrder({ blocks }), []);
  const area = Object.assign([1, 1, 2, 5], { '0.5': 1 });
  const frames = { wide: { ref: true, places: { a: { area }, b: { area: [1, 1, 2, 5] } } } };
  const placed = { ...section('p', heading('a', 1, 'A'), heading('b', 1, 'B')), layout: { mode: 'place', frames } };
  assert.deepEqual(computeOutlineReadingOrder(placed, { order: 'visual' }), ['b', 'a']);
});

test('a section inside itself is walked once and deep nesting overflows nothing', () => {
  const loop = section('loop', heading('h', 1, 'Loop'));
  loop.blocks.push(loop);
  assert.deepEqual(extractOutline(loop).flat.map((h) => h.slug), ['loop']);
  let deep = section('deep-0', heading('bottom', 1, 'Bottom'));
  for (let i = 1; i < 30000; i++) deep = section(`deep-${i}`, deep);
  assert.deepEqual(computeOutlineReadingOrder({ blocks: [deep] }), ['bottom']);
});
