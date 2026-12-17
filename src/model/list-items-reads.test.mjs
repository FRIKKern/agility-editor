import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { listItem, listItemKey, listLines, listMarker, listName, listOf } from './list-items.js';

const lines = (/** @type {any} */ block) => {
  const list = listOf(block), out = [];
  if (!list) return null;
  const all = listLines(list);
  for (let i = 0; i < all.length; i += 1) out[i] = `${all[i].indent}|${all[i].marker}|${all[i].text}`;
  return out;
};
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const names = Reflect.ownKeys(keys), before = names.map((name) => Object.getOwnPropertyDescriptor(proto, name));
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
}

test('Object.prototype supplies no type, items, flags, start, words, key or nested list', () => {
  planted(Object.prototype, { type: 'list', items: ['Planted'], ordered: true, start: 5, task: true, checked: true,
    text: 'Planted', children: [{ type: 'list', items: ['Planted child'] }] }, () => {
    equal(listOf({ id: 'p' }), null);
    deepEqual(lines({ id: 'l', type: 'list', items: ['A', { content: 'Five' }] }), ['0|•|A', '0|•|Five']);
    equal(listItemKey({ content: 'Five' }), 'content');
    deepEqual(listItem({ content: 'Five' }), { text: 'Five', checked: false, lists: [] });
  });
});

test('a hole is no item, never filled from Array.prototype', () => {
  planted(Array.prototype, { 1: 'Planted' }, () => {
    deepEqual(lines({ id: 'l', type: 'list', ordered: true, items: ['A', , 'B'] }), ['0|1.|A', '0|2.|B']);
  });
});

test('replaced Array.prototype methods and iterator change nothing', () => {
  const nested = { id: 'l', type: 'list', items: [{ text: 'A', children: [{ type: 'list', items: ['B'] }] }] };
  planted(Array.prototype, { map: () => [], filter: () => [], flatMap: () => [], find: () => undefined,
    [Symbol.iterator]: function* () { /* empty */ } }, () => {
    deepEqual(lines(nested), ['0|•|A', '1|◦|B']);
    equal(listName(/** @type {any} */ (listOf(nested))), 'A');
  });
});

test('a list whose own constructor names a throwing species is still read', () => {
  const items = ['A'];
  const species = function () { throw new Error('species'); };
  Object.defineProperty(items, 'constructor', { value: { [Symbol.species]: species } });
  deepEqual(lines({ id: 'l', type: 'list', items }), ['0|•|A']);
});

test('no getter runs on a block, an item or a nested list', () => {
  let ran = 0;
  const getter = { get() { ran += 1; return 'Getter'; }, enumerable: true };
  const item = Object.defineProperties({}, { text: getter, checked: { get() { ran += 1; return true; } } });
  const block = Object.defineProperty({ id: 'l', type: 'list', task: true }, 'items',
    { get() { ran += 1; return ['Getter']; }, enumerable: true });
  equal(lines(block)?.length, 0);
  deepEqual(lines({ id: 'l', type: 'list', items: ['A', item] }), ['0|•|A']);
  deepEqual(listItem(item), { text: '', checked: false, lists: [] });
  equal(ran, 0);
});

test('a hostile or revoked proxy reads as no data instead of throwing', () => {
  equal(listOf(hostile()), null);
  equal(listOf(revoked()), null);
  const list = { id: 'l', type: 'list', items: ['A', hostile(), revoked(), new Proxy(['x'], {
    getOwnPropertyDescriptor() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); } }),
  { text: 'B', children: hostile() }, { text: 'C', children: [hostile(), revoked()] }] };
  deepEqual(lines(list), ['0|•|A', '0|•|B', '0|•|C']);
  deepEqual(lines({ id: 'l', type: 'list', items: hostile() }), []);
  equal(listItemKey(hostile()), 'text');
});

test('a number that is not finite is no words', () => {
  deepEqual(lines({ id: 'l', type: 'list', items: [NaN, Infinity, -Infinity, 'A', 0] }), ['0|•|A', '0|•|0']);
});

test('numbering never runs past a safe integer, so no two items share a number', () => {
  const max = Number.MAX_SAFE_INTEGER;
  deepEqual(lines({ id: 'l', type: 'list', ordered: true, start: max, items: ['A', 'B', 'C'] }),
    ['0|1.|A', '0|2.|B', '0|3.|C']);
  deepEqual(lines({ id: 'l', type: 'list', ordered: true, start: max - 1, items: ['A', 'B'] }),
    [`0|${max - 1}.|A`, `0|${max}.|B`]);
  deepEqual(lines({ id: 'l', type: 'list', ordered: true, start: -3, items: ['A'] }), ['0|-3.|A']);
});

test('a marker is always a string: an index past the items, or a level that is no whole number, reads as 0', () => {
  const done = { text: 'A', checked: true };
  const task = /** @type {any} */ (listOf({ id: 'l', type: 'list', task: true, items: [done] }));
  equal(listMarker(task, 0, 0), '☑');
  equal(listMarker(task, 5, 0), '☐');
  const bullets = /** @type {any} */ (listOf({ id: 'l', type: 'list', items: ['A'] }));
  equal(listMarker(bullets, 0, -1), '•');
  equal(listMarker(bullets, 0, NaN), '•');
  equal(listMarker(bullets, 0, 4), '◦');
  const ordered = /** @type {any} */ (listOf({ id: 'l', type: 'list', ordered: true, items: ['A'] }));
  equal(listMarker(ordered, -1, 0), '1.');
  equal(listMarker(ordered, 1.5, 0), '1.');
  planted(Object.prototype, { '-1': 'Planted' }, () => equal(listMarker(bullets, 0, -1), '•'));
});

test('a list length is read once: a trap that throws on a second read loses no item', () => {
  let reads = 0;
  const items = new Proxy(['A'], {
    getOwnPropertyDescriptor(target, key) {
      if (key === 'length' && (reads += 1) > 1) throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  deepEqual(lines({ id: 'l', type: 'list', items }), ['0|•|A']);
  equal(reads, 1);
});

test('a task marker comes from the one read of its item, and a hidden index is no item', () => {
  let reads = 0;
  const item = new Proxy({ text: 'A', checked: true }, {
    getOwnPropertyDescriptor(target, key) {
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      if (key === 'checked' && entry && (reads += 1) > 1) entry.value = false;
      return entry;
    },
  });
  const all = listLines(/** @type {any} */ ({ task: true, items: [item] }));
  deepEqual([all[0].marker, all[0].text], ['☑', 'A']);
  equal(reads, 1);
  const hidden = /** @type {any[]} */ ([]);
  Object.defineProperty(hidden, 0, { value: { text: 'A', checked: true }, enumerable: false });
  equal(listMarker(/** @type {any} */ ({ task: true, items: hidden }), 0, 0), '☐');
});

test('inline runs are read once as own data, with no Array.prototype or Set.prototype member', () => {
  planted(Array.prototype, { [Symbol.iterator]: function* () { /* empty */ } }, () => {
    equal(listItem([{ text: 'A' }]).text, 'A');
    deepEqual(lines({ id: 'l', type: 'list', items: [{ content: [{ text: 'B' }, { type: 'text', value: 'C' }] }] }),
      ['0|•|BC']);
  });
  planted(Set.prototype, { has: () => true }, () => equal(listItem([{ text: 'A' }]).text, 'A'));
  let keys = 0;
  const runs = new Proxy([{ text: 'A' }], { ownKeys(target) { keys += 1; return Reflect.ownKeys(target); } });
  equal(listItem(runs).text, 'A');
  equal(keys, 1);
  let ran = 0;
  const run = Object.defineProperty({}, 'text', { get() { ran += 1; return 'Getter'; }, enumerable: true });
  equal(listItem([run, { text: 'A' }]).text, 'A');
  equal(ran, 0);
});
