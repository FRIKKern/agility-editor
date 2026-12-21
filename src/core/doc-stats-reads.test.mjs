import assert from 'node:assert/strict';
import test from 'node:test';
import { reportDocStats } from './doc-stats.js';

/** Hostile input, typed as what reportDocStats is handed. @template T @param {unknown} value @returns {T} */
const as = (value) => /** @type {T} */ (value);
/** @typedef {Parameters<typeof reportDocStats>} Args */
/** @param {unknown} source @param {unknown} [options] */
const stats = (source, options) => reportDocStats(as(source), /** @type {Args[1]} */ (as(options)));
/** @type {Record<PropertyKey, unknown>} */ const objectProto = as(Object.prototype);
/** @type {Record<string, unknown>} */ const global = as(globalThis);

// reportDocStats reads its source and options once, as own data: no getter, Object.prototype member, lying list,
// symbol key or trap decides an estimate, and a page that replaces a built-in changes nothing.

const blocks = () => [
  { id: 'h1', type: 'heading', heading: 'Two words' },
  { id: 'p1', type: 'paragraph', text: 'Café & <tags>\r\nline two \u{1F469}‍\u{1F4BB}' },
  { id: 'f1', type: 'figure', src: '/a.png', alt: 'Alt text', caption: 'A caption' },
  { id: 't1', type: 'table', rows: [['a', 'b'], { cells: ['c'] }] },
  { id: 'k1', type: 'cards', items: [{ title: 'Card', body: 'Body', action: { label: 'Go', href: '/go' } }] },
];
const schema = () => ({ type: 'page', fields: [{ name: 'hero', type: 'string' }] });
const bound = () => ({ blocks: [{ id: 'h2', type: 'heading', heading: 'Local', binding: { field: 'hero' } }] });
const EXPECTED = stats({ blocks: blocks() });
const EMPTY = stats({ blocks: [] });
const ONE = stats({ blocks: [{}] });

test('planted Object.prototype members never run or supply a value', () => {
  const planted = ['sections', 'blocks', 'text', 'heading', 'content', 'binding', 'doc', 'schema', 'budgets',
    'wordsPerMinute', 'tuiColumns', 'items', 'slots', 'href', 'label', 'id', 'type', 'cells', 'rows', 'webWords'];
  let ran = 0;
  try {
    for (const key of planted) {
      Object.defineProperty(Object.prototype, key, { configurable: true, get() { ran++; return 'planted'; } });
    }
    const report = stats({ blocks: blocks() }, { schema: undefined });
    // binding.js defines text on the copy it projects, so a getter-only text on Object.prototype neither runs nor
    // blocks it: the live title is counted, with no raw TypeError.
    const fields = stats(bound(), { schema: schema(), doc: { hero: 'Live title' } });
    assert.equal(ran, 0);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), JSON.parse(JSON.stringify(EXPECTED)));
    assert.equal(fields.web.fields.bound, 1);
    assert.equal(fields.web.words, 2);
  } finally {
    for (const key of planted) delete objectProto[key];
  }
  assert.equal(objectProto.blocks, undefined);
});

test('a getter on the source, an option or a block never runs', () => {
  let ran = 0;
  const getter = { get() { ran++; return 'Hidden words here'; }, enumerable: true };
  const block = Object.defineProperty({ id: 'p1', type: 'paragraph' }, 'text', getter);
  const source = Object.defineProperty({}, 'blocks', { get() { ran++; return [block]; }, enumerable: true });
  const options = Object.defineProperty({}, 'wordsPerMinute', { get() { ran++; return 0; }, enumerable: true });
  assert.deepEqual(stats(source, options), EMPTY);
  const report = stats({ blocks: [block] });
  assert.equal(ran, 0);
  assert.equal(report.web.words, 0);
});

test('an aliased proxy is listed and described once per call, and its get trap never runs', () => {
  const counts = { ownKeys: 0, describe: 0, get: 0 };
  const block = new Proxy({ id: 'p1', type: 'paragraph', text: 'One two three' }, {
    ownKeys: (target) => { counts.ownKeys++; return Reflect.ownKeys(target); },
    getOwnPropertyDescriptor: (target, key) => {
      counts.describe++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get: (target, key, receiver) => { counts.get++; return Reflect.get(target, key, receiver); },
  });
  const report = stats({ blocks: [block, block], sections: undefined });
  assert.equal(report.web.words, 6);
  assert.deepEqual(counts, { ownKeys: 1, describe: 3, get: 0 });
});

test('a list whose keys and length disagree is no list', () => {
  const lying = new Proxy([{ id: 'a', type: 'paragraph', text: 'Seen' }, { id: 'b', type: 'paragraph', text: 'Hid' }], {
    getOwnPropertyDescriptor: (target, key) => key === 'length'
      ? { value: 1, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(target, key),
    get: (target, key) => key === 'length' ? 1 : Reflect.get(target, key),
  });
  assert.deepEqual(stats({ blocks: lying }), EMPTY);
  const sparse = [{ id: 'a' }, , { id: 'c' }];
  sparse.length = 2;
  assert.deepEqual(stats({ blocks: sparse }), EMPTY);
  const holey = [{ id: 'a', type: 'paragraph', text: 'Word' }, , { id: 'c' }];
  assert.deepEqual(stats({ blocks: holey }), EMPTY);
  const tagged = [{ id: 'a', type: 'paragraph', text: 'Word' }];
  tagged[Symbol('extra')] = 1;
  assert.deepEqual(stats({ blocks: tagged }), EMPTY);
  let read = 0;
  const huge = new Proxy([], {
    ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor: (_, key) => {
      read++;
      return key === 'length' ? { value: 0xffffffff, writable: true, enumerable: false, configurable: false }
        : { value: { id: 'x' }, writable: true, enumerable: true, configurable: true };
    },
  });
  assert.deepEqual(stats({ blocks: huge }), EMPTY);
  assert.equal(read, 2);
  const accessor = Object.defineProperty([{}], '0', { get() { throw new Error('ran'); }, enumerable: true });
  assert.deepEqual(stats({ blocks: accessor }), EMPTY);
});

test('a throwing or revoked proxy reads as no value, never a raw TypeError', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.deepEqual(stats(revoked.proxy), EMPTY);
  assert.deepEqual(stats(throwing, throwing), EMPTY);
  assert.deepEqual(stats({ blocks: [revoked.proxy] }), ONE);
  assert.deepEqual(stats({ blocks: [throwing] }, { budgets: revoked.proxy, schema: throwing }), ONE);
});

test('a prototype-free record where text belongs never throws', () => {
  const bare = Object.create(null);
  const block = { id: bare, type: bare, text: bare, href: bare, binding: { field: bare } };
  const options = { schema: { fields: [{ name: bare, type: 'string' }] }, doc: bare };
  const report = stats({ blocks: [block] }, options);
  assert.equal(report.web.blocks, 1);
  assert.equal(report.web.words, 0);
});

// binding.js, which reads a bound block's field, is out of this module's reach, so no block here is bound.
test('replaced built-ins change no estimate', () => {
  /** @type {[object, PropertyKey][]} */ const replaced = [
    [Array.prototype, 'map'], [Array.prototype, 'join'], [Array.prototype, 'push'], [Array.prototype, 'some'],
    [Array.prototype, 'flatMap'], [Array.prototype, 'unshift'], [Array.prototype, Symbol.iterator],
    [String.prototype, 'replace'], [String.prototype, 'split'], [Set.prototype, 'has'], [Set.prototype, 'add'],
    [Intl.Segmenter.prototype, 'segment'], [TextEncoder.prototype, 'encode'], [Number, 'isSafeInteger'],
    [Number, 'isFinite'], [Math, 'max'], [Array, 'isArray'], [Object, 'entries'],
  ];
  /** @type {[object, PropertyKey, PropertyDescriptor][]} */
  const saved = replaced.map(([owner, key]) => [owner, key, as(Object.getOwnPropertyDescriptor(owner, key))]);
  const savedRangeError = global.RangeError;
  let report, thrown;
  try {
    // Indexed, so the test itself never calls a replaced iterator.
    for (let i = 0; i < saved.length; i++) Object.defineProperty(saved[i][0], saved[i][1], { configurable: true,
      writable: true, value() { throw new Error('replaced'); } });
    Array.prototype.length = 7;
    global.RangeError = class extends Error {};
    report = stats({ blocks: blocks() });
    try {
      stats({ blocks: [] }, { wordsPerMinute: 0 });
    } catch (error) {
      thrown = error;
    }
  } finally {
    for (let i = 0; i < saved.length; i++) Object.defineProperty(saved[i][0], saved[i][1], saved[i][2]);
    Array.prototype.length = 0;
    global.RangeError = savedRangeError;
  }
  assert.equal(Array.prototype.length, 0);
  assert.deepEqual(report, EXPECTED);
  assert.ok(thrown instanceof RangeError);
});

test('a cyclic or very deep source is cut, never a RangeError', () => {
  const block = { id: 'a', type: 'paragraph', text: 'One two' };
  block.blocks = [block];
  const text = { text: 'Three' };
  text.content = text;
  /** @type {unknown[]} */ const list = ['Four'];
  list.push(list);
  const report = stats({ blocks: [block, { id: 'b', type: 'paragraph', content: text },
    { id: 'c', type: 'paragraph', content: list }] });
  assert.equal(report.web.words, 4);
  assert.equal(report.web.blocks, 4);
  /** @type {Record<string, unknown>} */ let deep = { id: 'z', type: 'paragraph', text: 'Five' };
  for (let i = 0; i < 20000; i++) deep = { id: `d${i}`, type: 'section', blocks: [deep] };
  assert.equal(stats({ blocks: [deep] }).web.words, 0);
  // A shared chain: each of 100 entries is 250 sections deep and ends in the one before, so no single copy step is
  // deep, but the whole is 25,000 levels.
  /** @type {Record<string, unknown>[]} */ const chain = [];
  /** @type {Record<string, unknown>} */ let tail = { id: 'leaf', type: 'paragraph', text: 'Six' };
  for (let k = 0; k < 100; k++) {
    let link = tail;
    for (let i = 0; i < 250; i++) link = { id: `s${k}-${i}`, type: 'section', blocks: [link] };
    chain[k] = link;
    tail = link;
  }
  assert.ok(stats({ blocks: chain }).web.words >= 1);
});

test('valid input reports as before', () => {
  assert.deepEqual(EXPECTED, {
    web: { words: 14, graphemes: 55, readingMinutes: 0.07, blocks: 5, headings: 1, media: 1,
      fields: { declared: 0, bound: 0, boundBlocks: 0, coverageRatio: 0 } },
    mail: { estimatedHtmlBytes: 817, estimatedTables: 2 }, tui: { columns: 80, estimatedRows: 16 }, overBudget: [],
  });
  assert.deepEqual(stats({ sections: [{ blocks: blocks() }] }), EXPECTED);
});
