import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { paneExpectation, validateTuiFrame } from './tui-frame-check.js';
import { renderTuiFrame } from './tui-render.js';

/** @typedef {import('./tui-frame-check.js').ExpectedSpec} ExpectedSpec */
/** @typedef {import('./tui-render.js').TuiNode} TuiNode */

/** The value as a spec, unchecked, as a caller may pass it. @param {unknown} value */
const asSpec = (value) => /** @type {ExpectedSpec} */ (value);
/** The value as a pane node, unchecked. @param {unknown} value */
const asNode = (value) => /** @type {TuiNode} */ (value);
const NODES = /** @type {TuiNode[]} */ (/** @type {unknown} */ ([
  { id: 'h', type: 'heading', text: 'Trail notes', block: { level: 2 } },
  { id: 'p', type: 'paragraph', text: 'Words of p' },
  { id: 'l', type: 'list', block: { type: 'list', items: [{ text: 'Arrive' }, { text: 'Leave' }] } },
]));
const FRAME = renderTuiFrame(NODES);
/** @returns {Record<string, unknown>[]} */
const blocks = () => [{ id: 'h', type: 'heading', level: 2, label: 'Trail notes' }, { id: 'p', label: 'Words of p' },
  { id: 'l', type: 'list', list: { items: [{ text: 'Arrive' }, { text: 'Leave' }] } }];
const spec = () => asSpec({ blocks: blocks() });
/** The findings for the baseline frame against `value`. @param {unknown} value */
const check = (value) => validateTuiFrame(FRAME, 80, asSpec(value));
/** @param {unknown} value */
const expect = (value) => paneExpectation(asNode(value));
const SPEC = [{ code: 'spec', path: 'blocks', message: 'expected blocks need ids and valid marker expectations' }];
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

/** Runs `body` with `keys` defined on `owner`, then puts back what they replaced and Array.prototype's length.
 * @param {object} owner @param {Record<PropertyKey, unknown>} keys @param {() => unknown} body */
function planted(owner, keys, body) {
  const names = Reflect.ownKeys(keys), before = [], length = Array.prototype.length;
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(owner, names[i]);
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(owner, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    return body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      Reflect.deleteProperty(owner, names[i]);
      if (before[i]) Object.defineProperty(owner, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
    Array.prototype.length = length;
  }
}

test('the baseline frame meets its spec', () => {
  deepEqual(check(spec()), []);
  ok(check({ blocks: blocks(), focusId: 'p' }).length);
});

test('Object.prototype supplies no label, detail, alt, focus, fields or pane block', () => {
  /** @type {unknown} */ let findings, pane;
  planted(Object.prototype, { label: 'Planted', detail: ['Planted part'], alt: 'Planted alt', focusId: 'p',
    fields: [{ name: 'x', title: 'X' }], block: { level: 9 } }, () => {
    findings = check(spec());
    pane = expect({ id: 'p', type: 'paragraph' });
  });
  deepEqual(findings, []);
  deepEqual(pane, { id: 'p', type: 'paragraph', level: undefined, fieldKey: undefined, destination: '',
    list: undefined });
});

test('Array.prototype fills no hole in the blocks or the detail', () => {
  const list = blocks(), sparse = [, list[1], list[2]];
  const found = planted(Array.prototype, { 0: list[0] }, () => [
    check({ blocks: sparse }),
    check({ blocks: [list[0], { ...list[1], detail: [, 'x'] }, list[2]] }),
  ]);
  deepEqual(found, [SPEC, SPEC]);
  equal(Array.prototype.length, 0);
});

test('no getter runs on the spec, its blocks, a list or a pane', () => {
  let ran = 0;
  const getter = (/** @type {unknown} */ value) => ({ get() { ran += 1; return value; }, enumerable: true });
  deepEqual(check(Object.defineProperty({}, 'blocks', getter(blocks()))), SPEC);
  const list = blocks();
  Object.defineProperty(list[1], 'label', getter('Words of p'));
  Object.defineProperty(list[0], 'focusId', getter('p'));
  const withFocus = Object.defineProperty({ blocks: list }, 'focusId', getter('p'));
  deepEqual(check(withFocus), []);
  // A list behind a getter is no list expectation, so the pane's rows read as its label.
  Object.defineProperty(list[2], 'list', getter({ items: [{ text: 'Planted' }] }));
  deepEqual(check({ blocks: list }), []);
  equal(expect(Object.defineProperty({}, 'id', getter('p'))).id, undefined);
  equal(ran, 0);
});

test('a hostile or revoked proxy anywhere in the spec is a spec finding and throws nothing', () => {
  for (const bad of [hostile(), revoked()]) {
    deepEqual(check(bad), SPEC);
    deepEqual(check({ blocks: bad }), SPEC);
    const list = /** @type {unknown[]} */ (blocks());
    list[1] = bad;
    deepEqual(check({ blocks: list }), SPEC);
    deepEqual(check({ blocks: [blocks()[0], { id: 'p', detail: bad }, blocks()[2]] }), SPEC);
    deepEqual(check({ blocks: blocks(), fields: bad }), []);
    equal(expect(bad).id, undefined);
    equal(expect({ id: 'p', block: bad }).level, undefined);
  }
});

test('a list whose length disagrees with its items is no list', () => {
  const lie = (/** @type {unknown[]} */ target, /** @type {number} */ length) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      return key === 'length' ? { value: length, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key);
    },
    get(t, key, r) { return key === 'length' ? length : Reflect.get(t, key, r); },
  });
  deepEqual(check({ blocks: lie(blocks(), 0) }), SPEC);
  deepEqual(check({ blocks: lie(blocks(), 2) }), SPEC);
});

test('every key of the spec and its blocks is described once and read by no get', () => {
  /** @type {Map<string, number>} */ const counts = new Map();
  const bump = (/** @type {string} */ where, /** @type {PropertyKey} */ key) =>
    counts.set(`${where}:${String(key)}`, (counts.get(`${where}:${String(key)}`) ?? 0) + 1);
  const counted = (/** @type {object} */ target, /** @type {string} */ where) => new Proxy(target, {
    get(t, key, r) { bump(`get ${where}`, key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { bump(where, key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
  const list = blocks();
  const watched = { blocks: counted(list.map((block, i) => counted(block, `block${i}`)), 'blocks') };
  deepEqual(check(counted(watched, 'spec')), []);
  ok(counts.size > 0);
  for (const [key, count] of counts) {
    ok(!key.startsWith('get '), `${key} was read by get`);
    equal(count, 1, `${key} was described ${count} times`);
  }
});

test('replaced Array, String, RegExp, Set and Math members change no finding', () => {
  const lie = () => { throw new Error('replaced'); };
  const stale = FRAME.replace('Words of p', 'Words of q');
  /** @typedef {import('../model/types.js').Finding} Finding */
  const found = /** @type {Finding[][]} */ (planted(Array.prototype, { map: lie, some: lie, every: lie,
    forEach: lie, flatMap: lie, find: lie, join: lie, push: lie, [Symbol.iterator]: lie }, () =>
    planted(String.prototype, { startsWith: lie, endsWith: lie, slice: lie, split: lie, trimEnd: lie,
      [Symbol.split]: lie }, () =>
      planted(RegExp.prototype, { test: lie }, () =>
        planted(Math, { max: lie }, () => planted(globalThis, { Set: lie }, () =>
          [check(spec()), validateTuiFrame(stale, 80, spec())]))))));
  deepEqual(found, [[], validateTuiFrame(stale, 80, spec())]);
  equal(found[1].length, 1);
});
