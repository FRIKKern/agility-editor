// Documents, layouts, boxes and options handed to the reading outline are read as own data once per call: no
// prototype, getter, coercion, replaced built-in or proxy trap decides an order, a score or a blocker.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeReadingOutline as analyze } from './reading-outline.js';

/** Hands any value in, as a page could. @param {unknown} doc @param {unknown} layouts */
const analyzeReadingOutline = (doc, layouts) => analyze(/** @type {never} */ (doc), /** @type {never} */ (layouts));

const doc = () => ({ blocks: [
  { id: 'title', type: 'heading', level: 1, heading: 'Guide' },
  { id: 'body', type: 'paragraph' },
  { id: 'go', type: 'action', intent: { role: 'cta' } },
] });
/** @param {string} id @param {number} x @param {number} y */
const box = (id, x, y) => ({ id, x, y, width: 10, height: 10 });
/** Mail first, so results must be sorted; Web has the action beside the title, above the body.
 * @returns {{ surface: string, width: number, boxes: unknown[] }[]} */
const layouts = () => [
  { surface: 'email', width: 375, boxes: [box('title', 0, 0), box('body', 0, 10), box('go', 0, 20)] },
  { surface: 'web', width: 768, boxes: [box('title', 0, 0), box('go', 20, 0), box('body', 0, 10)] },
];
/** One plain answer, read only once built-ins are back. @param {unknown} result */
const summary = (result) => JSON.parse(JSON.stringify(result));
const expected = summary(analyzeReadingOutline(doc(), layouts()));

/** Defines each [target, key, value] for the length of `run`, then restores what was there.
 * @param {[object, PropertyKey, PropertyDescriptor][]} changes @param {() => unknown} run */
function patched(changes, run) {
  const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;
  const saved = changes.map(([target, key]) => describe(target, key));
  let done = 0;
  try {
    for (; done < changes.length; done++) {
      define(changes[done][0], changes[done][1], { configurable: true, ...changes[done][2] });
    }
    return run();
  } finally {
    for (let j = done - 1; j >= 0; j--) {
      const target = changes[j][0], key = changes[j][1], entry = saved[j];
      if (entry) define(target, key, entry);
      else Reflect.deleteProperty(target, key);
    }
  }
}
/** @param {() => unknown} run */
const attempt = (run) => {
  try {
    return { value: summary(run()) };
  } catch (error) {
    return { error: error instanceof TypeError || error instanceof RangeError ? error.message : 'foreign' };
  }
};

test('the plain answer: the action read ahead of the body on Web blocks it as a primary inversion', () => {
  assert.deepEqual(expected.layouts.map((l) => `${l.surface}:${l.width}`), ['web:768', 'mail:375']);
  assert.deepEqual(expected.layouts[0].visualOrder, ['title', 'go', 'body']);
  assert.deepEqual(expected.layouts[0].blockers.map((b) => b.code), ['reading-order-drift',
    'primary-order']);
  assert.equal(expected.safe, false);
});

test('no planted prototype key supplies a tolerance, a direction, a limit or a block list', () => {
  const proto = Object.prototype;
  const value = (/** @type {unknown} */ v) => ({ value: v, writable: true, enumerable: false });
  const run = () => attempt(() => patched([[proto, 'verticalTolerance', value(1e9)], [proto, 'direction', value('rtl')],
    [proto, 'maxInversionScore', value(1)], [proto, 'intent', value({ emphasis: 'primary' })]],
  () => analyzeReadingOutline(doc(), layouts())));
  assert.deepEqual(run(), { value: expected });
  assert.deepEqual(attempt(() => patched([[proto, 'blocks', value(doc().blocks)]],
    () => analyzeReadingOutline({}, layouts()))), { error: 'expected an authored block list' });
});

test('a getter is no data and never runs; an object coordinate is never coerced', () => {
  let ran = 0;
  const getter = box('title', 0, 0);
  Object.defineProperty(getter, 'x', { get: () => { ran++; return 0; }, enumerable: true });
  const coerced = { ...box('title', 0, 0), x: { valueOf: () => { ran++; return 0; } } };
  for (const first of [getter, coerced]) {
    const list = layouts();
    list[1].boxes[0] = first;
    assert.deepEqual(attempt(() => analyzeReadingOutline(doc(), list)),
      { error: 'expected finite box coordinates and positive extents' });
  }
  assert.equal(ran, 0);
});

test('each (object, key) is asked once per call, so a shifting proxy cannot answer twice', () => {
  /** @type {Map<PropertyKey, number>} */ const asks = new Map();
  const count = (/** @type {PropertyKey} */ key) => asks.set(key, (asks.get(key) ?? 0) + 1);
  const page = doc();
  page.blocks[0] = new Proxy(page.blocks[0], {
    get: (t, key, r) => (count(key), Reflect.get(t, key, r)),
    getOwnPropertyDescriptor: (t, key) => (count(key), Reflect.getOwnPropertyDescriptor(t, key)),
  });
  assert.deepEqual(attempt(() => analyzeReadingOutline(page, layouts())), { value: expected });
  for (const [key, n] of asks) assert.equal(n, 1, `${String(key)} asked ${n} times`);
});

test('a throwing or revoked proxy reads as no data, and a lying length gives no list', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy([], new Proxy({}, { get: () => () => { throw 1; } }));
  assert.deepEqual(attempt(() => analyzeReadingOutline(proxy, layouts())),
    { error: 'expected an authored block list' });
  assert.deepEqual(attempt(() => analyzeReadingOutline(doc(), throwing)),
    { error: 'expected at least one measured layout' });
  const lying = layouts();
  const zero = { value: 0, writable: true, enumerable: false, configurable: false };
  lying[0].boxes = new Proxy(lying[0].boxes, {
    getOwnPropertyDescriptor: (t, key) => key === 'length' ? zero : Reflect.getOwnPropertyDescriptor(t, key),
  });
  assert.deepEqual(attempt(() => analyzeReadingOutline(doc(), lying)), { error: 'expected a list of measured boxes' });
  const page = doc();
  page.blocks[2].intent = new Proxy({ role: 'cta' }, { getPrototypeOf() { throw 1; } });
  const result = attempt(() => analyzeReadingOutline(page, layouts()));
  assert.deepEqual(result.value?.layouts[0].blockers.map((b) => b.code), ['reading-order-drift',
    'primary-order']);
});

test('built-ins replaced after load change nothing, and thrown errors stay this realm\'s', () => {
  const fail = () => { throw new Error('replaced'); };
  const swap = (/** @type {object} */ target, /** @type {PropertyKey} */ key, /** @type {unknown} */ v = fail) =>
    /** @type {[object, PropertyKey, PropertyDescriptor]} */ ([target, key, { value: v, writable: true }]);
  const all = [swap(Array, 'from'), swap(Array, 'isArray'), swap(Array.prototype, 'map'),
    swap(Array.prototype, 'filter'), swap(Array.prototype, 'flatMap'), swap(Array.prototype, 'sort'),
    swap(Array.prototype, 'push'), swap(Array.prototype, 'every'), swap(Array.prototype, 'entries'),
    swap(Array.prototype, 'includes'), swap(Array.prototype, Symbol.iterator), swap(Map.prototype, 'has'),
    swap(Map.prototype, 'get'), swap(Map.prototype, 'set'), swap(Map.prototype, 'keys'),
    swap(Map.prototype, 'forEach'), swap(Set.prototype, 'has'), swap(Set.prototype, 'add'),
    swap(Number, 'isFinite'), swap(Number, 'isSafeInteger'), swap(Object, 'keys'), swap(Reflect, 'apply'),
    swap(String.prototype, 'trim'), swap(globalThis, 'Number'), swap(globalThis, 'Map'), swap(globalThis, 'Set'),
    swap(globalThis, 'Boolean'), swap(globalThis, 'String'), swap(globalThis, 'Object'), swap(globalThis, 'Array'),
    swap(globalThis, 'Reflect'), swap(globalThis, 'TypeError', class extends Error {}),
    swap(globalThis, 'RangeError', class extends Error {})];
  const list = layouts(), boxes = list.map((l) => l.boxes);
  assert.deepEqual(attempt(() => patched(all, () => analyzeReadingOutline(doc(), list))), { value: expected });
  list[0].boxes = boxes[0];
  list[1].width = -1;
  assert.deepEqual(attempt(() => patched(all, () => analyzeReadingOutline(doc(), list))),
    { error: 'expected a positive viewport width in pixels or whole terminal columns' });
});
