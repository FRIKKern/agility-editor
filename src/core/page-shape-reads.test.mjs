// readPageShape reads a caller's page once per call as own data: each object's prototype, own keys and descriptors
// once however often it appears, a step budget and a depth cap that end as one finding, and the checks run on
// built-ins taken at load. Synthetic pages only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageSection, pageShapeFindings, readPageShape } from './page-shape.js';
import { DEPTH } from './page-shape-read.js';
import { createM1Page } from '../model/m1-page.js';

const STAMP = '2026-12-01T10:00:00.000Z';
const forEach = Array.prototype.forEach, trim = String.prototype.trim, iterator = Array.prototype[Symbol.iterator];
const { RangeError: SavedRangeError, TypeError: SavedTypeError } = globalThis;
const JSON_DATA = ': a page is JSON data';

/** A valid synthetic page in the documented shape, with `extra` keys beside it. @param {object} [extra] */
const page = (extra = {}) => ({ id: 'home', draft: false, rev: 'rev-home', updatedAt: STAMP,
  sections: [createM1Page()], fields: [], readingOrder: ['h1', 'p1', 'img', 'a1'], ...extra });

/** A proxy over `target` that counts every trap by name and key. @param {object} target */
function counted(target) {
  /** @type {Map<string, number>} */ const counts = new Map();
  const bump = (/** @type {string} */ name) => counts.set(name, (counts.get(name) ?? 0) + 1);
  const proxy = new Proxy(target, {
    getPrototypeOf: (t) => (bump('getPrototypeOf'), Reflect.getPrototypeOf(t)),
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) => (bump(`describe:${String(key)}`), Reflect.getOwnPropertyDescriptor(t, key)),
    get: (t, key, r) => (bump(`get:${String(key)}`), Reflect.get(t, key, r)),
    has: (t, key) => (bump(`has:${String(key)}`), Reflect.has(t, key)),
  });
  return { proxy, counts };
}

test('an object met twice in one page is read once: one prototype, one key list, one descriptor per key', () => {
  const meta = counted({ note: 'shared', tags: ['a', 'b'] });
  const list = counted(['h1', 'p1', 'img', 'a1']);
  const result = readPageShape(page({ extra: [meta.proxy, meta.proxy], again: meta.proxy, readingOrder: list.proxy }));
  assert.deepEqual(result.findings, []);
  for (const { counts } of [meta, list]) {
    for (const [name, count] of counts) assert.equal(count, 1, `${name} read ${count} times`);
    assert.equal([...counts.keys()].some((name) => name.startsWith('get:')), false, 'no get trap runs');
  }
  assert.equal(meta.counts.get('ownKeys'), 1);
  assert.equal(list.counts.get('describe:length'), 1);
  // Each place still gets its own copy, shared with nothing.
  const copied = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (result.page));
  const extra = /** @type {Record<string, unknown>[]} */ (copied.extra), again = copied.again;
  assert.deepEqual(extra[0], { note: 'shared', tags: ['a', 'b'] });
  assert.notEqual(extra[0], extra[1]);
  assert.notEqual(extra[0], again);
  assert.notEqual(extra[0].tags, extra[1].tags);
});

test('a shared branch doubled past the step budget is one data finding, not a walk of every copy', () => {
  /** @type {unknown} */ let branch = ['leaf'];
  for (let i = 0; i < 21; i++) branch = [branch, branch];
  const findings = pageShapeFindings(page({ extra: branch }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'data');
  assert.equal(findings[0].path, '');
  assert.match(findings[0].message, /over \d+ reads/);
});

test('a page nested past the depth cap is one data finding at the place it went too deep', () => {
  /** @type {unknown} */ let deep = 'bottom';
  for (let i = 0; i < DEPTH + 40; i++) deep = [deep];
  const findings = pageShapeFindings(page({ extra: deep }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'data');
  assert.match(findings[0].path, /^extra(\.0)+$/);
  assert.match(findings[0].message, new RegExp(`nests over ${DEPTH} deep`));
  // Just inside the cap still reads.
  /** @type {unknown} */ let fits = 'bottom';
  for (let i = 0; i < DEPTH - 2; i++) fits = [fits];
  assert.deepEqual(pageShapeFindings(page({ extra: fits })), []);
});

test('Array and String members replaced after load decide no finding', () => {
  const section = createM1Page();
  section.blocks[1].id = section.blocks[0].id;
  const broken = page({ rev: '   ', sections: [section] });
  let findings;
  try {
    Array.prototype.forEach = function () {};
    String.prototype.trim = function () { return 'planted'; };
    findings = pageShapeFindings(broken);
  } finally {
    Array.prototype.forEach = forEach;
    String.prototype.trim = trim;
  }
  const codes = findings.map(({ code }) => code);
  assert.ok(codes.includes('rev'), `rev is checked by the saved trim: ${codes}`);
  assert.ok(codes.includes('block-id'), `blocks are walked without forEach: ${codes}`);
});

test('a throwing trap, a revoked proxy and an own getter are one data finding; no getter runs', () => {
  let ran = 0;
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('caller'); } });
  const getter = { get note() { ran++; return 'x'; } };
  assert.deepEqual(pageShapeFindings(page({ extra: proxy })),
    [{ code: 'data', path: '', message: 'a page is JSON data' }]);
  assert.deepEqual(pageShapeFindings(page({ extra: throwing })),
    [{ code: 'data', path: '', message: 'a page is JSON data' }]);
  assert.deepEqual(pageShapeFindings(page({ extra: getter })),
    [{ code: 'data', path: 'extra', message: 'expected enumerable data properties: a page is JSON data' }]);
  assert.equal(ran, 0);
});

test('a primitive past the depth cap is refused like an object there', () => {
  /** @type {unknown} */ let deep = 'leaf';
  for (let i = 0; i < DEPTH; i++) deep = [deep];
  const findings = pageShapeFindings(page({ extra: deep }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].path, /^extra(\.0){512}$/);
  assert.match(findings[0].message, new RegExp(`nests over ${DEPTH} deep`));
});

test('paths and messages are the ones copyData gives: an empty key, a hole beside a named key, a later trap', () => {
  assert.deepEqual(pageShapeFindings({ '': { x: undefined } }),
    [{ code: 'data', path: '.x', message: `expected acyclic JSON data${JSON_DATA}` }]);
  const holey = [1, , 3];
  Object.defineProperty(holey, 'note', { value: 1, enumerable: true });
  assert.deepEqual(pageShapeFindings(page({ extra: holey })),
    [{ code: 'data', path: 'extra', message: `expected enumerable data properties${JSON_DATA}` }]);
  // The earlier key is judged before the later key's descriptor is asked for.
  const later = new Proxy({ a: undefined, b: 1 }, {
    getOwnPropertyDescriptor(t, key) {
      if (key === 'b') throw new Error('caller');
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.deepEqual(pageShapeFindings(page({ extra: later })),
    [{ code: 'data', path: 'extra.a', message: `expected acyclic JSON data${JSON_DATA}` }]);
});

test('pageSection throws its own RangeError and TypeError with no iterator, whatever the globals are now', () => {
  class Planted extends Error {}
  const ids = ['h1', 'p1', 'img', 'a1'];
  const two = page({ sections: [createM1Page(), { ...createM1Page(), id: 's2' }], readingOrder: [...ids, ...ids] });
  /** @type {unknown[]} */ const thrown = [];
  const attempt = (/** @type {unknown} */ value) => {
    try {
      pageSection(value);
    } catch (error) {
      thrown.push(error);
    }
  };
  try {
    globalThis.RangeError = /** @type {RangeErrorConstructor} */ (/** @type {unknown} */ (Planted));
    globalThis.TypeError = /** @type {TypeErrorConstructor} */ (/** @type {unknown} */ (Planted));
    Array.prototype[Symbol.iterator] = function () { throw new Planted('iterator'); };
    attempt(null);
    attempt({ id: 'home' });
    Array.prototype[Symbol.iterator] = iterator;
    attempt(two);
  } finally {
    globalThis.RangeError = SavedRangeError;
    globalThis.TypeError = SavedTypeError;
    Array.prototype[Symbol.iterator] = iterator;
  }
  assert.equal(thrown.length, 3);
  assert.ok(thrown[0] instanceof SavedRangeError && !(thrown[0] instanceof Planted));
  assert.match(String(/** @type {Error} */ (thrown[0]).message), /No page has that id/);
  assert.ok(thrown[1] instanceof SavedTypeError && !(thrown[1] instanceof Planted));
  assert.match(String(/** @type {Error} */ (thrown[1]).message), /breaks its shape at draft: draft is there/);
  assert.ok(thrown[2] instanceof SavedRangeError && !(thrown[2] instanceof Planted));
  assert.match(String(/** @type {Error} */ (thrown[2]).message), /one section, not 2/);
});
