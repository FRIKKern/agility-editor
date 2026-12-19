import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml } from './mail-render.js';
import * as markup from './mail-markup.js';
import { readMailLedger, STEPS } from './mail-markup-read.js';

// Caller data of any shape, as a host may pass it.
const validateMailHtml = /** @type {(input: unknown, spec?: unknown) =>
  ReturnType<typeof markup.validateMailHtml>} */ (markup.validateMailHtml);
const escape = /** @type {(value: unknown) => string} */ (markup.escape);

const nodes = [{ id: 'title', type: 'heading', content: { heading: 'Kites' }, intent: { boundFieldRefs: ['title'] } },
  { id: 'body', type: 'paragraph', content: { text: 'Fly <them> & "see"', anchor: 'more' } }];
const html = renderMailHtml(nodes);
const ledger = () => ({ entries: [{ id: 'title', sourceType: 'heading', boundFieldRefs: ['title'] },
  { id: 'body', sourceType: 'paragraph', boundFieldRefs: [] }] });
const passing = { ok: true, findings: [] };
const refused = { ok: false, findings: [{ code: 'mail-spec', path: 'entries', message: 'expected a mail ledger' }] };

/** A proxy over `target` that counts every trap it meets. @param {object} target */
function counted(target) {
  /** @type {Map<string, number>} */ const calls = new Map();
  /** @param {string} name */
  const bump = (name) => calls.set(name, (calls.get(name) ?? 0) + 1);
  const proxy = new Proxy(target, {
    get: (t, k) => (bump('get'), Reflect.get(t, k)),
    has: (t, k) => (bump('has'), Reflect.has(t, k)),
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (bump(`describe:${String(k)}`), Reflect.getOwnPropertyDescriptor(t, k)),
    getPrototypeOf: (t) => (bump('getPrototypeOf'), Reflect.getPrototypeOf(t)),
    apply: () => bump('apply'),
  });
  return { proxy, calls };
}

test('the ledger is read once per object, by descriptor, and an alias meets no trap twice', () => {
  assert.deepEqual(validateMailHtml(html, ledger()), passing);
  const { proxy: refs, calls } = counted([]);
  const { proxy: entry, calls: entryCalls } = counted({ id: 'body', sourceType: 'paragraph', boundFieldRefs: refs });
  const spec = { entries: [{ id: 'title', sourceType: 'heading', boundFieldRefs: ['title'] }, entry] };
  assert.deepEqual(validateMailHtml(html, spec), passing);
  assert.deepEqual(Object.fromEntries(entryCalls), { ownKeys: 1, 'describe:id': 1, 'describe:sourceType': 1,
    'describe:boundFieldRefs': 1 });
  assert.deepEqual(Object.fromEntries(calls), { ownKeys: 1, 'describe:length': 1 });
  // One list shared by two entries is read once, and its entries' ids stay apart.
  const { proxy: shared, calls: sharedCalls } = counted(['title']);
  const two = readMailLedger({ entries: [{ id: 'a', sourceType: 'p', boundFieldRefs: shared },
    { id: 'b', sourceType: 'p', boundFieldRefs: shared }] });
  assert.deepEqual(two?.order, ['a', 'b']);
  assert.deepEqual(Object.fromEntries(sharedCalls), { ownKeys: 1, 'describe:length': 1, 'describe:0': 1 });
});

test('a getter never runs and a planted Object.prototype key supplies nothing', () => {
  let ran = 0;
  const spec = ledger();
  Object.defineProperty(spec.entries[1], 'id', { enumerable: true, get: () => (ran++, 'body') });
  assert.deepEqual(validateMailHtml(html, spec), refused);
  assert.equal(ran, 0);
  /** @type {unknown[]} */ const got = [];
  Object.assign(Object.prototype, { entries: ledger().entries, boundFieldRefs: [], value: 'body' });
  try {
    got.push(validateMailHtml(html, {}));
    got.push(validateMailHtml(html, { entries: [{ id: 'title', sourceType: 'heading' }] }));
  } finally {
    for (const key of ['entries', 'boundFieldRefs', 'value']) Reflect.deleteProperty(Object.prototype, key);
  }
  assert.deepEqual(got, [refused, refused]);
});

test('a callable is refused before any trap; a trap that throws refuses the ledger and never escapes', () => {
  const { proxy, calls } = counted(function entries() {});
  assert.deepEqual(validateMailHtml(html, proxy), refused);
  assert.deepEqual(validateMailHtml(html, { entries: proxy }), refused);
  assert.deepEqual(validateMailHtml(html, { entries: [proxy] }), refused);
  assert.equal(calls.size, 0);
  const boom = new Proxy({}, { ownKeys: () => { throw new Error('boom'); } });
  assert.deepEqual(validateMailHtml(html, boom), refused);
  const { proxy: revoked, revoke } = Proxy.revocable([], {});
  revoke();
  assert.deepEqual(validateMailHtml(html, { entries: revoked }), refused);
  const length = { value: 'x', writable: true, enumerable: false, configurable: false };
  const lying = new Proxy([], {
    getOwnPropertyDescriptor: (t, k) => k === 'length' ? length : Reflect.getOwnPropertyDescriptor(t, k),
  });
  assert.deepEqual(validateMailHtml(html, { entries: lying }), refused);
});

test('items are read by index under reversed keys; a hole, a long length or an array ledger is refused', () => {
  const spec = ledger();
  const reversed = new Proxy(spec.entries, { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  assert.deepEqual(validateMailHtml(html, { entries: reversed }), passing);
  const holes = ledger().entries;
  holes.length = 3;
  assert.deepEqual(validateMailHtml(html, { entries: holes }), refused);
  const longer = new Proxy(ledger().entries, { getOwnPropertyDescriptor: (t, k) => k === 'length'
    ? { value: 5, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k) });
  assert.deepEqual(validateMailHtml(html, { entries: longer }), refused);
  assert.deepEqual(validateMailHtml(html, ledger().entries), refused);
  assert.deepEqual(validateMailHtml(html, { entries: [] }), refused);
});

test('symbol and hidden keys are charged; a non-enumerable own value is still data', () => {
  const spec = ledger();
  Object.defineProperty(spec.entries[0], 'sourceType', { value: 'heading', enumerable: false });
  Object.defineProperty(spec, Symbol('note'), { value: 1 });
  assert.deepEqual(validateMailHtml(html, spec), passing);
  const wide = /** @type {Record<string | symbol, unknown>} */ ({ id: 'a', sourceType: 'p', boundFieldRefs: [] });
  for (let i = 0; i < STEPS / 2; i++) wide[i % 2 ? `k${i}` : Symbol(`${i}`)] = i;
  assert.deepEqual(readMailLedger({ entries: [wide] })?.order, ['a']);
  assert.equal(readMailLedger({ entries: [wide, { ...wide, id: 'b' }] }), undefined);
  // Met again, a shared list costs its whole read again: two distinct entries sharing a wide list pass the budget.
  const refs = /** @type {string[] & Record<string, number>} */ ([]);
  for (let i = 0; i < STEPS * 0.6; i++) refs[`k${i}`] = i;
  const entry = (/** @type {string} */ id) => ({ id, sourceType: 'p', boundFieldRefs: refs });
  assert.deepEqual(readMailLedger({ entries: [entry('a')] })?.order, ['a']);
  assert.equal(readMailLedger({ entries: [entry('a'), entry('b')] }), undefined);
});

test('replaced String, Map, Set and Array members change no check', () => {
  const plain = validateMailHtml(html, ledger()), bare = validateMailHtml(html.replace('id="more"', ''), ledger());
  const text = escape('<a href="x">\r');
  const spec = ledger(), shorn = html.replace('id="more"', ''), other = ledger();
  /** @type {[object, PropertyKey, PropertyDescriptor | undefined][]} */ const saved = [];
  const swap = (/** @type {object} */ on, /** @type {PropertyKey} */ key, /** @type {unknown} */ value) => {
    // Indexed, not pushed: the test's own bookkeeping must not meet a member it replaced.
    saved[saved.length] = [on, key, Object.getOwnPropertyDescriptor(on, key)];
    Object.defineProperty(on, key, { value, configurable: true, writable: true });
  };
  const wrong = () => { throw new Error('a live member ran'); };
  for (const key of ['startsWith', 'endsWith', 'replace', 'toWellFormed', 'slice', 'indexOf', 'match', 'matchAll']) {
    swap(String.prototype, key, wrong);
  }
  for (const key of ['get', 'set', 'has', 'keys']) swap(Map.prototype, key, wrong);
  for (const key of ['has', 'add']) swap(Set.prototype, key, wrong);
  swap(Set.prototype, 'size', 0);
  for (const key of ['push', 'find', 'some', Symbol.iterator]) swap(Array.prototype, key, wrong);
  swap(RegExp.prototype, 'test', wrong);
  /** @type {unknown[]} */ const got = [];
  try {
    got[0] = validateMailHtml(html, spec);
    got[1] = validateMailHtml(shorn, other);
    got[2] = escape('<a href="x">\r');
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) {
      const on = saved[i][0], key = saved[i][1], entry = saved[i][2];
      if (entry) Object.defineProperty(on, key, entry);
      else Reflect.deleteProperty(on, key);
    }
  }
  assert.deepEqual(got, [plain, bare, text]);
  assert.equal(text, '&lt;a href=&quot;x&quot;&gt;&#13;');
});

test('escape and the validator read only a string: no toString or Symbol.toPrimitive runs', () => {
  let ran = 0;
  const value = { toString: () => (ran++, 'x'), [Symbol.toPrimitive]: () => (ran++, 'x') };
  assert.throws(() => escape(value), TypeError);
  assert.throws(() => escape(1), TypeError);
  assert.equal(validateMailHtml(value).ok, false);
  assert.equal(ran, 0);
});

test('a row past the ledger is refused at its end, and no prototype index is read', () => {
  const extra = renderMailHtml([...nodes, { id: 'more', type: 'paragraph', content: { text: 'And more' } }]);
  const spec = { entries: [{ id: 'title', sourceType: 'heading', boundFieldRefs: ['title'] }] };
  const wrong = { code: 'mail-block-id', path: 'rows[1]', message: 'expected a unique block id in ledger order' };
  let ran = 0;
  const trap = { configurable: true, get: () => { ran++; throw new Error('a prototype index was read'); } };
  const planted = [Array.prototype, Object.prototype];
  for (const on of planted) for (const key of ['1', '2']) Object.defineProperty(on, key, trap);
  // Plain bindings, not list items: the test's own writes must not meet the planted indexes.
  let short, full;
  const other = ledger();
  try {
    short = validateMailHtml(extra, spec);
    full = validateMailHtml(extra, other);
  } finally {
    for (const on of planted) for (const key of ['1', '2']) Reflect.deleteProperty(on, key);
  }
  assert.equal(ran, 0);
  assert.deepEqual(short, { ok: false, findings: [wrong] });
  assert.deepEqual(full, { ok: false, findings: [{ ...wrong, path: 'rows[2]' }] });
});
