import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { listOf } from '../model/list-items.js';
import { listRows, paneList } from './tui-list.js';

const LIST = { type: 'list', ordered: true, start: 9, items: [{ text: 'Arrive' }, { text: 'Leave' }] };
const ROWS = ['9.  Arrive', '10. Leave'];
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

/** Runs `body` with `keys` planted on `proto`, then puts back what they replaced. @param {any} proto
 * @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const names = Reflect.ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
  }
}

/** A proxy over `target` that counts every get and descriptor read per key. @param {any} target
 * @param {Map<PropertyKey, number>} counts */
function counted(target, counts) {
  const bump = (/** @type {PropertyKey} */ key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { bump(key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { bump(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('Object.prototype supplies no items, words, nested lists or pane block', () => {
  /** @type {unknown} */ let rows, pane;
  planted(Object.prototype, { items: [{ text: 'Planted' }], lists: [{ items: [{ text: 'Planted child' }] }],
    text: 'Planted words', block: { type: 'list', items: ['Planted block'] } }, () => {
    rows = [listRows(/** @type {any} */ ({}), 40), listRows(/** @type {any} */ ({ items: [{}, { text: 'B' }] }), 40)];
    pane = paneList({});
  });
  deepEqual(rows, [[], ['•', '• B']]);
  equal(pane, undefined);
});

test('no getter runs on a list, its items, an item or a pane', () => {
  let ran = 0;
  const getter = { get() { ran += 1; return 'Getter'; }, enumerable: true };
  const list = Object.defineProperty({ ordered: true }, 'items',
    { get() { ran += 1; return [{ text: 'Getter' }]; }, enumerable: true });
  const item = Object.defineProperties({}, { text: getter, lists: { get() { ran += 1; return []; } } });
  const pane = Object.defineProperty({}, 'block', { get() { ran += 1; return LIST; }, enumerable: true });
  deepEqual(listRows(/** @type {any} */ (list), 40), []);
  deepEqual(listRows(/** @type {any} */ ({ items: [item, { text: 'A' }] }), 40), ['•', '• A']);
  equal(paneList(pane), undefined);
  equal(ran, 0);
});

test('a hostile or revoked proxy is no data and throws nothing', () => {
  for (const bad of [hostile(), revoked()]) {
    deepEqual(listRows(/** @type {any} */ (bad), 40), []);
    deepEqual(listRows(/** @type {any} */ ({ items: bad }), 40), []);
    deepEqual(listRows(/** @type {any} */ ({ items: [bad, { text: 'A', lists: bad }] }), 40), ['• A']);
    equal(paneList(/** @type {any} */ (bad)), undefined);
    equal(paneList({ block: bad }), undefined);
  }
});

test('replaced Array, String and Map members change no row', () => {
  const list = /** @type {any} */ (listOf(LIST));
  /** @type {unknown} */ let rows, pane;
  const lie = () => { throw new Error('replaced'); };
  planted(Array.prototype, { map: () => [], flatMap: () => [], reduce: () => 99, [Symbol.iterator]: lie }, () => {
    planted(String.prototype, { padEnd: () => 'X', repeat: () => 'Y', trimEnd: () => 'Z' }, () => {
      planted(Map.prototype, { get: lie, set: lie, has: lie, delete: lie }, () => {
        rows = listRows(list, 40);
        pane = paneList({ block: LIST });
      });
    });
  });
  deepEqual(rows, ROWS);
  deepEqual(listRows(/** @type {any} */ (pane), 40), ROWS);
});

test('a shared item, a shared list and every length are described once per call', () => {
  const counts = new Map(), item = counted({ text: 'Same', lists: [] }, counts);
  const nested = counted({ items: [{ text: 'Inner' }] }, counts);
  const items = counted([{ text: 'A', lists: [nested, nested] }, item, item], counts);
  deepEqual(listRows(/** @type {any} */ ({ items }), 40), ['• A', '  ◦ Inner', '  ◦ Inner', '• Same', '• Same']);
  ok([...counts.values()].every((n) => n === 1), JSON.stringify([...counts].map(([k, n]) => [String(k), n])));
});

test('a pane that is its own block is described once, and the list is read from that one read', () => {
  const counts = new Map(), target = { type: 'list', items: ['One', 'Two'] };
  const pane = counted(target, counts);
  Object.defineProperty(target, 'block', { value: pane, enumerable: true });
  deepEqual(listRows(/** @type {any} */ (paneList(pane)), 40), ['• One', '• Two']);
  ok([...counts.values()].every((n) => n === 1), JSON.stringify([...counts].map(([k, n]) => [String(k), n])));
});

test('a list nested inside itself is drawn once, never recursing without end', () => {
  /** @type {any} */ const list = { items: [{ text: 'Loop' }] };
  list.items[0].lists = [list];
  deepEqual(listRows(list, 40), ['• Loop']);
});
