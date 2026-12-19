import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { DEPTH, STEPS } from './block-templates-read.js';
import * as templates from './block-templates.js';

/** @typedef {{ state: { doc: Record<string, unknown[]> }, blockIds: string[], inverse: unknown }} Plan */
const t = /** @type {Record<string, never>} */ (/** @type {unknown} */ (templates));
/** @type {(id: string, state: unknown, opts?: unknown) => Plan} */ const instantiateTemplate = t.instantiateTemplate;
/** @type {(blocks: unknown, index: number) => unknown[]} */ const templateGroupAt = t.templateGroupAt;
/** @type {(blocks: unknown, end: number) => number} */ const outlineLevel = t.outlineLevel;
/** @type {(places: unknown) => number} */ const leftEdge = t.leftEdge;
/** @typedef {{ code?: string, message: string }} Refusal */

const fresh = () => ({ section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } });
const expected = instantiateTemplate('hero', fresh());
const plain = (/** @type {unknown} */ value) => JSON.parse(JSON.stringify(value));

/** A deep proxy counting each trap. @template {object} T @param {T} root */
function spy(root) {
  const seen = new WeakMap(), counts = new Map();
  let gets = 0;
  /** @param {string} name */
  const bump = (name) => counts.set(name, (counts.get(name) ?? 0) + 1);
  /** @param {unknown} value @param {string} at @returns {unknown} */
  const wrap = (value, at) => {
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return seen.get(value);
    const proxy = new Proxy(value, {
      get(target, key) {
        gets++;
        return Reflect.get(target, key);
      },
      ownKeys(target) {
        bump(`${at} keys`);
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(target, key) {
        bump(`${at}.${String(key)}`);
        const found = Reflect.getOwnPropertyDescriptor(target, key);
        if (found && 'value' in found && found.configurable) found.value = wrap(found.value, `${at}.${String(key)}`);
        return found;
      },
    });
    seen.set(value, proxy);
    return proxy;
  };
  return { proxy: /** @type {T} */ (wrap(root, '$')), counts, gets: () => gets };
}

/** @param {ReturnType<typeof spy>} s */
function once(s) {
  for (const [name, count] of s.counts) assert.equal(count, 1, `${name} read ${count} times`);
  assert.equal(s.gets(), 0);
}

/** @param {object} target */
function hostile(target) {
  const traps = { count: 0 };
  const handler = new Proxy({}, { get: () => () => { traps.count++; throw new Error('trap'); } });
  return { proxy: new Proxy(target, handler), traps };
}

test('a plan reads each object and key once and matches the plain plan', () => {
  const state = spy(fresh()), plan = instantiateTemplate('hero', state.proxy, { maxRows: 400 });
  once(state);
  assert.deepEqual(plain(plan.state), plain(expected.state));
  assert.deepEqual(plan.blockIds, expected.blockIds);
  assert.equal(plan.inverse, state.proxy);
  const same = spy(fresh()), twice = instantiateTemplate('hero', same.proxy, same.proxy);
  once(same);
  assert.deepEqual(plain(twice.state), plain(expected.state));
});

test('an accessor is refused with its argument code and never runs', () => {
  let ran = 0;
  const getter = { enumerable: true, configurable: true, get: () => (ran++, 'wide') };
  const state = fresh();
  Object.defineProperty(state.doc, 'title', getter);
  assert.throws(() => instantiateTemplate('hero', state), { code: 'template-state' });
  assert.throws(() => instantiateTemplate('hero', fresh(), Object.defineProperty({}, 'width', getter)),
    { code: 'template-bounds' });
  const broken = { ...fresh(), schema: {} };
  assert.throws(() => instantiateTemplate('hero', broken, Object.defineProperty({}, 'frame', getter)),
    { code: 'template-state' }, 'the frame is read where main reads it, after the state');
  assert.throws(() => instantiateTemplate('hero', fresh(), Object.defineProperty({}, 'frame', getter)),
    { code: 'template-bounds' });
  assert.equal(ran, 0);
});

test('planted prototype members neither fill a gap nor run', () => {
  let ran = 0;
  const planted = [['width', 9999], ['section', null], ['frame', 'nope'], ['places', null]];
  for (let i = 0; i < planted.length; i++) Object.prototype[planted[i][0]] = planted[i][1];
  const state = fresh(), at = state.section.blocks.length;
  Object.defineProperty(Array.prototype, at, { configurable: true, get: () => (ran++, { id: 'x' }) });
  try {
    assert.deepEqual(plain(instantiateTemplate('hero', state).state), plain(expected.state));
    assert.deepEqual(templateGroupAt(state.section.blocks, at - 1), [state.section.blocks[at - 1].id]);
  } finally {
    for (let i = 0; i < planted.length; i++) delete Object.prototype[planted[i][0]];
    delete Array.prototype[at];
  }
  assert.equal(ran, 0);
});

test('built-ins replaced after load decide nothing here', () => {
  const state = fresh(), blocks = fresh().section.blocks, places = fresh().section.layout.frames.wide.places;
  const group = templateGroupAt(blocks, 0), level = outlineLevel(blocks, blocks.length - 1), edge = leftEdge(places);
  const patched = /** @type {Members} */ (/** @type {unknown} */ ([[Array.prototype, 'find'], [Array.prototype, 'some'],
    [Array.prototype, 'push'],
    [Array.prototype, 'entries'], [Array.prototype, 'slice'], [Array.prototype, 'at'], [Array.prototype, 'reduce'],
    [Array.prototype, 'sort'], [Object, 'values'], [Object, 'defineProperty'], [Math, 'max'], [Math, 'min'],
    [Math, 'round'], [Number, 'isFinite'], [Number, 'isSafeInteger'], [globalThis, 'structuredClone']]));
  const small = /** @type {Members} */ (/** @type {unknown} */ ([[Array.prototype, 'map'], [Array.prototype, 'filter'],
    [Array.prototype, Symbol.iterator],
    [Object, 'keys'], [Set.prototype, 'has'], [RegExp.prototype, 'exec'], [Array, 'isArray']]));
  const all = [...patched, ...small];
  /** @typedef {[Record<PropertyKey, unknown>, PropertyKey][]} Members */
  /** @param {Members} list */
  const swap = (list) => {
    /** @type {unknown[]} */ const saved = [];
    for (let i = 0; i < list.length; i++) {
      saved[i] = list[i][0][list[i][1]];
      list[i][0][list[i][1]] = () => { throw new Error('replaced'); };
    }
    return saved;
  };
  /** @param {Members} list @param {unknown[]} saved */
  const restore = (list, saved) => {
    for (let i = 0; i < list.length; i++) list[i][0][list[i][1]] = saved[i];
  };
  let saved = swap(patched), plan;
  try {
    plan = instantiateTemplate('hero', state);
  } finally {
    restore(patched, saved);
  }
  assert.deepEqual(plain(plan.state), plain(expected.state));
  saved = swap(all);
  let after;
  try {
    after = [templateGroupAt(blocks, 0), leftEdge(places)];
  } finally {
    restore(all, saved);
  }
  assert.deepEqual(after, [group, edge]);
  assert.equal(outlineLevel(blocks, blocks.length - 1), level);
});

test('a list whose keys or length lie is refused before any item is described', () => {
  const lies = [
    (/** @type {string[]} */ keys) => [...keys, 'extra'],
    (/** @type {string[]} */ keys) => [...keys, Symbol('x')],
    (/** @type {string[]} */ keys) => keys.filter((key) => key !== '0'),
    (/** @type {string[]} */ keys) => [...keys, '4294967295'],
  ];
  for (let i = 0; i < lies.length; i++) {
    const state = fresh(), target = state.section.blocks;
    let items = 0;
    state.section.blocks = new Proxy(target, {
      ownKeys: (t) => lies[i](/** @type {string[]} */ (Reflect.ownKeys(t))),
      getOwnPropertyDescriptor(t, key) {
        if (key !== 'length') items++;
        return Reflect.getOwnPropertyDescriptor(t, key);
      },
    });
    assert.throws(() => instantiateTemplate('hero', state), { code: 'template-state' });
    assert.throws(() => templateGroupAt(state.section.blocks, 0), { code: 'template-state' });
    assert.equal(items, 0, `lie ${i} described no item`);
  }
  const short = new Proxy([{ id: 'a' }], {
    getOwnPropertyDescriptor: (t, key) => key === '0' ? undefined : Reflect.getOwnPropertyDescriptor(t, key),
  });
  assert.throws(() => outlineLevel(short, 0), { code: 'template-state' }, 'a listed item with no descriptor');
});

test('callable and throwing proxies are refused with the argument code', () => {
  const fn = hostile(() => {}), opts = hostile(() => {});
  assert.throws(() => instantiateTemplate('hero', fn.proxy), { code: 'template-state' });
  assert.throws(() => instantiateTemplate('hero', fresh(), opts.proxy), { code: 'template-bounds' });
  assert.throws(() => templateGroupAt(fn.proxy, 0), { code: 'template-state' });
  assert.throws(() => leftEdge(fn.proxy), { code: 'template-state' });
  assert.equal(fn.traps.count + opts.traps.count, 0);
  const thrower = hostile({}), state = fresh();
  state.doc = thrower.proxy;
  assert.throws(() => instantiateTemplate('hero', state), { code: 'template-state' });
  assert.ok(thrower.traps.count > 0);
});

test('memo hits are charged: a shared object listed often goes over the budget only through its hits', () => {
  const count = Math.ceil(STEPS * 0.35), shared = { ok: true };
  // Keys, descriptors and the one copy of `shared` cost about 2 * count; each memo hit adds one more.
  assert.ok(2 * count + 100 < STEPS && 3 * count > STEPS);
  const state = fresh();
  state.doc = { many: new Array(count).fill(shared) };
  assert.throws(() => instantiateTemplate('hero', state), (/** @type {Refusal} */ error) =>
    error.code === 'template-state' && /reads/.test(error.message));
  state.doc = { many: new Array(Math.floor(count / 2)).fill(shared) };
  assert.equal(instantiateTemplate('hero', state).state.doc.many.length, Math.floor(count / 2));
  assert.deepEqual(plain(instantiateTemplate('hero', fresh()).state), plain(expected.state), 'the budget is per call');
});

test('depth is capped, a reused copy brings its height, and order cannot slip past it', () => {
  /** @param {number} levels */
  const chain = (levels) => {
    let value = {};
    for (let i = 0; i < levels; i++) value = { next: value };
    return value;
  };
  const state = fresh();
  state.doc = { deep: chain(DEPTH) };
  assert.throws(() => instantiateTemplate('hero', state), (/** @type {Refusal} */ error) =>
    error.code === 'template-state' && /deep/.test(error.message));
  const tall = chain(DEPTH - 3);
  state.doc = { a: tall };
  assert.ok(instantiateTemplate('hero', state));
  for (const doc of [{ a: tall, b: { x: { y: { z: tall } } } }, { b: { x: { y: { z: tall } } }, a: tall }]) {
    state.doc = doc;
    assert.throws(() => instantiateTemplate('hero', state), { code: 'template-state' });
  }
  const cycle = { self: {} };
  cycle.self = cycle;
  state.doc = cycle;
  assert.throws(() => instantiateTemplate('hero', state), { code: 'template-state' });
});

test('an own undefined is kept apart from a missing key', () => {
  const state = fresh();
  state.doc = { note: undefined };
  assert.ok(Object.hasOwn(instantiateTemplate('hero', state).state.doc, 'note'));
  assert.deepEqual(instantiateTemplate('hero', fresh(), { maxRows: undefined }).blockIds, expected.blockIds);
});

test('the small readers read each block and place once and refuse accessors', () => {
  const page = fresh().section, s = spy(page.blocks), p = spy(page.layout.frames.wide.places);
  assert.deepEqual(templateGroupAt(s.proxy, 0), templateGroupAt(page.blocks, 0));
  once(s);
  const o = spy(page.blocks);
  assert.equal(outlineLevel(o.proxy, page.blocks.length - 1), outlineLevel(page.blocks, page.blocks.length - 1));
  once(o);
  assert.equal(leftEdge(p.proxy), leftEdge(page.layout.frames.wide.places));
  once(p);
  let ran = 0;
  const blocks = [Object.defineProperty({}, 'id', { enumerable: true, get: () => (ran++, 'a') })];
  assert.throws(() => templateGroupAt(blocks, 0), { code: 'template-state' });
  assert.throws(() => outlineLevel(blocks, 0), { code: 'template-state' });
  assert.throws(() => leftEdge({ a: Object.defineProperty({}, 'area', { get: () => (ran++, [1, 1, 2, 2]) }) }),
    { code: 'template-state' });
  assert.equal(ran, 0);
  assert.throws(() => templateGroupAt(page.blocks, page.blocks.length), TypeError);
  assert.equal(leftEdge({}), 1);
});
