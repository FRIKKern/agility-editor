import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { listBox } from './mail-list-style.js';
import { mailList } from './mail-list.js';

const LIST = { ordered: true, start: 9, items: ['Arrive & <sign>', { text: 'Leave' }] };
const DRAWN = mailList(LIST);
const EMPTY = '<p></p>';
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = (/** @type {object} */ target) => {
  const r = Proxy.revocable(target, {});
  r.revoke();
  return r.proxy;
};

/** A descriptor with no prototype, so a planted `get` or `set` cannot join it. @param {PropertyDescriptor} fields
 * @returns {PropertyDescriptor} */
const entry = (fields) => Object.assign(Object.create(null), fields);

/** Runs `body` with `keys` planted on `proto`, then puts back what they replaced (an array's length too).
 * @param {any} proto @param {any} keys @param {() => void} body */
function planted(proto, keys, body) {
  const names = Reflect.ownKeys(keys), before = names.map((name) => Object.getOwnPropertyDescriptor(proto, name));
  const length = Array.isArray(proto) ? proto.length : undefined;
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      entry({ value: keys[names[i]], writable: true, enumerable: false, configurable: true }));
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], entry(before[i]));
    }
    if (length !== undefined) proto.length = length;
  }
}

/** A proxy over `target` that counts every get and descriptor read per key. @param {any} target
 * @param {Map<PropertyKey, number>} counts */
function counted(target, counts) {
  const bump = (/** @type {PropertyKey} */ key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { bump(`get ${String(key)}`); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { bump(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('the list draws as before: numbered from its start, its words escaped', () => {
  equal(DRAWN, `<ol start="9"${listBox(0, 'decimal')}><li style="margin: 0 0 4px;"><div dir="auto">`
    + 'Arrive &amp; &lt;sign&gt;</div></li><li style="margin: 0 0 4px;"><div dir="auto">Leave</div></li></ol>');
});

test('a getter, a hidden key or a prototype supplies no items, and no getter runs', () => {
  let ran = 0;
  const getter = { get items() { ran += 1; return ['leak']; } };
  equal(mailList(getter), EMPTY);
  equal(ran, 0, 'the getter never runs');
  const hidden = Object.defineProperty({}, 'items', { value: ['leak'], enumerable: false });
  equal(mailList(hidden), EMPTY);
  equal(mailList(Object.create({ items: ['leak'] })), EMPTY);
  const item = { get text() { ran += 1; return 'leak'; } };
  equal(mailList({ items: [item, 'own'] }), mailList({ items: ['own'] }));
  equal(ran, 0);
  planted(Object.prototype, { items: ['leak'], text: 'leak' }, () => equal(mailList({}), EMPTY));
});

test('a hostile or revoked proxy is no data, as content or anywhere inside it', () => {
  equal(mailList(/** @type {any} */ (hostile())), EMPTY);
  equal(mailList(/** @type {any} */ (revoked({ items: ['x'] }))), EMPTY);
  equal(mailList({ ordered: true, start: 9, items: [hostile(), ...LIST.items] }), DRAWN);
  equal(mailList({ ...LIST, items: [revoked({}), ...LIST.items, revoked([])] }), DRAWN);
  equal(mailList({ items: hostile() }), EMPTY);
  equal(mailList({ items: revoked([]) }), EMPTY);
});

test('each (object, key) is described once per call, however often the object is met, and nothing is got', () => {
  const counts = new Map();
  const item = counted({ text: 'Shared', checked: true }, counts);
  const content = counted({ task: true, items: [item, item, { text: 'Own', children: [
    { type: 'list', items: [item] }] }] }, counts);
  const html = mailList(/** @type {any} */ (content)) ?? '';
  equal(html.split('Shared').length - 1, 3, 'the shared item draws each time it is met');
  ok(![...counts.keys()].some((key) => String(key).startsWith('get ')), 'no get trap runs');
  for (const [key, count] of counts) equal(count, 1, `${String(key)} read ${count} times`);
});

test('replaced Array.prototype members and planted Object.prototype get or set change nothing', () => {
  const boom = () => { throw new Error('replaced'); };
  planted(Array.prototype, { map: boom, join: boom, forEach: boom, push: boom, [Symbol.iterator]: boom },
    () => equal(mailList(LIST), DRAWN));
  planted(Object.prototype, { get: boom, set: boom }, () => equal(mailList(LIST), DRAWN));
  planted(Array.prototype, { 0: 'leak', 1: 'leak' }, () => equal(mailList({ ...LIST, items: [, ...LIST.items] }),
    DRAWN));
  equal(Array.prototype.length, 0, 'Array.prototype keeps its length');
});

test('a list whose own length is past 65,535 has no items, however few it holds', () => {
  const items = ['Arrive'];
  items.length = 65536;
  equal(mailList({ items }), EMPTY);
  const fits = ['Arrive'];
  fits.length = 65535;
  ok(mailList({ items: fits })?.includes('Arrive'));
});

/** What the counting copy of the module kept while reading and drew, in its last call. */
const count = { kept: 0, drawn: 0 };
// Room above the most a refused list keeps here, 523,874 values; the same content read to its end keeps 1,020,502 or
// more. Past it the copy stops, so a missing refusal is red at once, not after 100,000,000 values.
const MOST = 600_000;

/** A fresh copy of the module that counts: both built-ins are taken at load, so they are replaced only then. */
async function countingCopy() {
  const define = Object.defineProperty, toWellFormed = String.prototype.toWellFormed;
  Object.defineProperty = (target, key, field) => {
    if ((count.kept += 1) > MOST) throw new Error(`not refused in time: more than ${MOST} values kept`);
    return define(target, key, field);
  };
  String.prototype.toWellFormed = function () { count.drawn += 1; return Reflect.apply(toWellFormed, this, []); };
  try {
    // @ts-expect-error: the query gives a fresh instance of the module, which tsc does not resolve.
    return /** @type {{ mailList: typeof mailList }} */ (await import('./mail-list.js?counting')).mailList;
  } finally {
    Object.defineProperty = define;
    String.prototype.toWellFormed = toWellFormed;
  }
}
const countingList = await countingCopy();

/** Asks that `content` is refused in time, with at most `drawn` texts drawn. @param {any} content
 * @param {number} drawn */
function refused(content, drawn) {
  count.kept = count.drawn = 0;
  ok(countingList(content) === EMPTY, 'no markup');
  ok(count.kept <= MOST, `refused while reading: ${count.kept} values kept`);
  ok(count.drawn <= drawn, `refused before more is drawn: ${count.drawn} texts drawn`);
}

test('the counting copy sees what a list keeps and draws', () => {
  count.kept = count.drawn = 0;
  equal(countingList(LIST), DRAWN);
  ok(count.kept > 0 && count.drawn === 2);
});

test('shared content past 1,000,000 values draws as an empty list, at once', () => {
  const leaf = { type: 'list', items: Array(100).fill('w') };
  const middle = { type: 'list', items: Array(100).fill({ text: 'm', children: [leaf] }) };
  refused({ items: Array(100).fill({ text: 't', children: [middle] }) }, 0);
  ok(mailList({ items: Array(20000).fill('x'.repeat(40)) }) === EMPTY, 'markup past 1,000,000 characters');
});

test('content nested past 64 levels supplies no words; a list inside itself draws as the reader reads it', () => {
  let deep = /** @type {any} */ ('deep');
  for (let i = 0; i < 80; i += 1) deep = [deep];
  equal(mailList({ items: [{ text: deep }] }), EMPTY);
  ok(mailList({ items: [{ text: [[['near']]] }] })?.includes('near'), 'runs nested a few levels keep their words');
  /** @type {any} */ const item = { text: 'Again' }, nested = { type: 'list', items: [item] };
  item.children = [nested];
  const html = mailList({ items: [item] }) ?? '';
  equal(html.split('Again').length - 1, 7, 'one item per level the reader nests');
});

test('replaced String, RegExp, Map and Set members change no words, spacing, escaping or binding', () => {
  const RICH = { task: true, items: [{ text: [' Pack  ', { text: 'the  <bag>' }], checked: true },
    { content: [{ blocks: ['Leave', 'early'] }] }, 7] };
  const before = [mailList(RICH), mailList({ binding: { field: 'title' }, items: ['x'] })];
  const boom = () => { throw new Error('replaced'); };
  /** @type {unknown[]} */ let after = [];
  planted(String.prototype, { replace: boom, replaceAll: boom, trim: boom, toWellFormed: boom, charCodeAt: boom,
    slice: boom, indexOf: boom, [Symbol.iterator]: boom }, () => planted(RegExp.prototype, { test: boom, exec: boom,
    [Symbol.replace]: boom, [Symbol.match]: boom }, () => planted(Map.prototype, { get: boom, set: boom, has: boom,
    delete: boom }, () => planted(Set.prototype, { has: boom, add: boom, delete: boom }, () => {
    after = [mailList(RICH), mailList({ binding: { field: 'title' }, items: ['x'] })];
  }))));
  equal(after[0], before[0]);
  equal(after[1], undefined, 'a bound list is still left to the caller');
  ok(before[0]?.includes('☑ Pack the &lt;bag&gt;') && before[0].includes('☐ Leave early') && before[0].includes('☐ 7'));
});

test('a list inside itself ten times over draws the empty list, at once, before 1,111,111 items expand', () => {
  /** @type {any} */ const item = { text: 'Loop' };
  item.children = Array(10).fill({ type: 'list', items: [item] });
  refused({ items: [item] }, 0);
});

test('a list is read by index, so a proxy that lists its 65,535 keys backwards is neither sorted nor slow', () => {
  let listed = 0, described = 0;
  /** @param {unknown[]} target */
  const backwards = (target) => new Proxy(target, {
    ownKeys(t) { listed += 1; return Reflect.ownKeys(t).reverse(); },
    getOwnPropertyDescriptor(t, key) { described += 1; return Reflect.getOwnPropertyDescriptor(t, key); },
  });
  equal(mailList({ ordered: true, start: 9, items: backwards([...LIST.items]) }), DRAWN, 'index order');
  described = 0;
  // An item's markup is over 50 characters, so fewer than 20,000 of the 65,535 fit in 1,000,000.
  refused({ items: backwards(Array(65535).fill('x')) }, 20_000);
  ok(described < 100_000, `one pass over the length and 65,535 indexes: ${described} reads`);
  equal(listed, 0, 'no key list is asked for');
});

test('a list whose own length is negative has no items and gives back no budget to a cycle after it', () => {
  const negative = new Proxy([], { getOwnPropertyDescriptor(t, key) {
    const own = /** @type {PropertyDescriptor} */ (Reflect.getOwnPropertyDescriptor(t, key));
    return key === 'length' ? { ...own, value: -Number.MAX_SAFE_INTEGER } : own;
  } });
  equal(mailList({ items: negative }), EMPTY);
  /** @type {any} */ let runs = '';
  for (let i = 0; i < 8; i += 1) runs = Array(10).fill(runs);
  /** @type {any} */ const item = { text: 'Loop' };
  item.children = Array(10).fill({ type: 'list', items: [item] });
  refused({ items: [{ text: negative }, { text: runs }, item] }, 0);
});
