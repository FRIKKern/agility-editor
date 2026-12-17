import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './heading-anchor.js';

// Hostile input is the point, so the declared types do not apply here.
const {
  ANCHOR_LONG_ERROR, ANCHOR_SHAPE_ERROR, anchorIssue, anchorOf, anchorShapeIssue, deadAnchorLinks, headingTargets,
  suggestAnchor, uniqueAnchors,
} = /** @type {any} */ (typed);

const specs = { id: 'h-specs', type: 'heading', heading: 'Specifications', anchor: 'specs' };
const faq = { id: 'h-faq', type: 'heading', heading: 'Questions', anchor: { slug: 'faq' } };
const see = (/** @type {string} */ href, id = 'a1') => ({ id, type: 'action', label: 'See the specs', href });
const message = (/** @type {string} */ href) =>
  `“See the specs” links to ${href}, but no heading on this page has that link target.`;
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };
/** Calls `body`, answering what it threw as `{ threw }`, so a test can assert it never throws.
 * @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => any} body */
function planted(proto, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const names = Reflect.ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
  let result;
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
    result = attempt(body);
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
  return result;
}

/** A proxy over `target` that counts every read of each key, through get and own descriptors.
 * @param {object} target @param {Record<string, number>} counts */
function counted(target, counts) {
  /** @param {string | symbol} key */
  const tally = (key) => { if (typeof key === 'string') counts[key] = (counts[key] ?? 0) + 1; };
  return new Proxy(target, {
    get(t, key, receiver) { tally(key); return Reflect.get(t, key, receiver); },
    getOwnPropertyDescriptor(t, key) { tally(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('Object.prototype supplies no type, name, slug, words, href or id', () => {
  const got = planted(Object.prototype, { type: 'heading', anchor: 'planted', slug: 'slugged', heading: 'Planted',
    href: '#gone', label: 'Planted', id: 'planted' }, () => [
    anchorOf({}), anchorOf({ anchor: {} }), headingTargets([{ heading: 'Plain' }]),
    [...uniqueAnchors([{ id: 'x' }], 'prod')], deadAnchorLinks([{ id: 'a', type: 'action', label: 'Go' }], 'prod'),
  ]);
  deepEqual(got, ['', '', [], [], []]);
});

test('a getter on a block or an anchor never runs and supplies nothing', () => {
  let calls = 0;
  const block = { id: 'h', type: 'heading', get anchor() { calls += 1; return 'got'; } };
  const anchor = { get slug() { calls += 1; return 'got'; } };
  deepEqual([headingTargets([block]), anchorOf({ anchor })], [[], '']);
  equal(calls, 0);
});

test('a hostile or revoked block, list or anchor is no data and never throws', () => {
  const got = [
    attempt(() => headingTargets([hostile(), specs])), attempt(() => headingTargets(hostile())),
    attempt(() => anchorOf(hostile())), attempt(() => anchorOf({ anchor: hostile() })),
    attempt(() => [...uniqueAnchors(revoked(), 'prod')]), attempt(() => deadAnchorLinks(revoked(), 'prod')),
    attempt(() => deadAnchorLinks([hostile(), see('#gone')], 'prod').length),
    attempt(() => anchorIssue('specs', hostile(), 'prod', 'x')),
    attempt(() => suggestAnchor('Specs', revoked(), 'p', 'x')),
  ];
  deepEqual(got, [[{ id: 'h-specs', slug: 'specs', words: 'Specifications' }], [], '', '', [], [], 1, '', 'specs']);
});

test('a hole is no block, never filled from Array.prototype', () => {
  const ghost = { id: 'ghost', type: 'heading', heading: 'Ghost', anchor: 'ghost' };
  const got = planted(Array.prototype, { 1: ghost }, () => [
    headingTargets([specs, , faq]).map((target) => target.slug),
    deadAnchorLinks([specs, , see('#ghost')], 'prod').map((link) => link.blockId),
  ]);
  deepEqual(got, [['specs', 'faq'], ['a1']]);
});

test('replaced Array, Map and Set members change no target, name or dead link', () => {
  const blocks = [specs, faq, see('#gone')];
  const got = planted(Array.prototype, { filter: () => [], flatMap: () => [], find: () => undefined, map: () => [],
    [Symbol.iterator]: function* () { /* empty */ } },
  () => planted(Map.prototype, { get: () => 5, set() { return this; } },
    () => planted(Set.prototype, { add() { return this; }, has: () => true }, () => {
      const names = uniqueAnchors(blocks, 'prod');
      return [headingTargets(blocks).length, names.size, deadAnchorLinks(blocks, 'prod').length,
        anchorIssue('specs', blocks, 'prod', 'x') !== ''];
    })));
  deepEqual(got, [2, 2, 1, true]);
});

test('replaced String and RegExp members and decodeURIComponent change no name, shape or suggestion', () => {
  const got = planted(String.prototype, { normalize: () => 'zz', toLowerCase: () => 'zz', replace: () => 'zz',
    trim: () => '', [Symbol.iterator]: function* () { /* empty */ } }, () => planted(RegExp.prototype,
    { test: () => true, exec: () => null }, () => [suggestAnchor('Café & Crème — Øl!', [], 'prod', 'x'),
    anchorShapeIssue('a'.repeat(65)), anchorShapeIssue('has space')]));
  deepEqual(got, ['cafe-creme-øl', ANCHOR_LONG_ERROR, ANCHOR_SHAPE_ERROR]);
  const links = [specs, see('#sp%65cs', 'ok'), see('#gone')];
  const dead = planted(String.prototype, { startsWith: () => false, slice: () => 'specs' },
    () => deadAnchorLinks(links, 'prod').map((link) => link.href));
  const decoded = planted(globalThis, { decodeURIComponent: () => 'zz' },
    () => deadAnchorLinks(links, 'prod').map((link) => link.href));
  deepEqual([dead, decoded], [['#gone'], ['#gone']]);
});

test('each block field is read once per call, even when the list holds one block twice', () => {
  /** @type {Record<string, number>} */ const heading = {};
  /** @type {Record<string, number>} */ const link = {};
  const twin = counted({ ...specs }, heading), action = counted(see('#gone'), link);
  equal(headingTargets([twin, twin]).length, 2);
  deepEqual([heading.type, heading.anchor, heading.heading, heading.id], [1, 1, 1, 1]);
  /** @type {Record<string, number>} */ const list = {};
  equal(suggestAnchor('Specs', counted([specs], list), 'prod', 'x'), 'specs-2');
  equal((list[0] ?? 0) + (list.length ?? 0) <= 2, true, 'the list is read once, not once per try');
  deepEqual(deadAnchorLinks([action], 'prod'), [{ blockId: 'a1', href: '#gone', label: 'See the specs',
    message: message('#gone') }]);
  deepEqual([link.type, link.href, link.label, link.id], [1, 1, 1, 1]);
});

test('an object id, type or label is never turned into text by its own toString', () => {
  let ran = 0;
  const loud = { toString() { ran += 1; return 'loud'; } };
  const got = [
    headingTargets([{ ...specs, id: loud }]).map((target) => target.id),
    deadAnchorLinks([{ id: 'a', type: loud, href: '#gone', label: 'Go' }], 'prod'),
    deadAnchorLinks([{ ...see('#gone'), label: loud }], 'prod').map((link) => link.label),
    deadAnchorLinks([see('#gone')], loud).length,
  ];
  deepEqual(got, [[''], [], ['Link'], 1]);
  equal(ran, 0);
});

test('a symbol page name or a non-string name or words is refused, never thrown', () => {
  const got = [attempt(() => deadAnchorLinks([see('#gone')], Symbol('page')).length),
    attempt(() => anchorShapeIssue(7)),
    attempt(() => suggestAnchor(7, [], 'p', 'x'))];
  deepEqual(got, [1, ANCHOR_SHAPE_ERROR, '']);
});

test('a replaced String.prototype.replace changes no heading words or link label', () => {
  const long = 'Every heading keeps its own words, even when a page replaces how strings are rewritten today';
  const got = planted(String.prototype, { replace: () => 'forged' }, () => [
    headingTargets([{ id: 'h', type: 'heading', anchor: 'a', heading: 'Real' }, { ...specs, heading: long }])
      .map((target) => target.words),
    deadAnchorLinks([see('#gone')], 'prod').map((link) => link.label),
  ]);
  deepEqual(got, [['Real', 'Every heading keeps its own words, even when a…'], ['See the specs']]);
});

test('a replaced Set.prototype.has never makes an unbound link bound or a bound link dead', () => {
  const links = [{ ...see('#gone', 'bound'), binding: { field: 'url' } }, { ...see('#gone', 'odd'),
    binding: { field: '__proto__' } }];
  const got = planted(Set.prototype, { has: () => true }, () => deadAnchorLinks(links, 'prod').map((l) => l.blockId));
  deepEqual(got, ['odd']);
});

test('a binding shared by one action listed twice is read once', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const action = { ...see('#gone'), binding: counted({ field: 'url' }, reads) };
  deepEqual(deadAnchorLinks([action, action], 'prod'), []);
  equal(reads.field, 1);
});
