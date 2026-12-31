import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './block-template-ids.js';

// Hostile input is the point, so the declared types do not apply here.
const { mint, mintGroup, reservedNames } = /** @type {any} */ (typed);

/** A plain template state: one bound block, one document value and two fields. */
const state = (/** @type {any} */ blocks, /** @type {any} */ fields = [{ name: 'title' }, { name: 'body.lead' }]) => ({
  section: { id: 's1', blocks }, schema: { fields }, doc: { headline: 'x' },
});
const sorted = (/** @type {Set<string>} */ names) => [...names].sort();
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };
/** @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced, Array.prototype's
 * length too. @param {any} proto @param {any} keys @param {() => any} body */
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

/** A proxy over `target` counting each read of each string key, through get and own descriptors.
 * @param {object} target @param {Record<string, number>} counts */
function counted(target, counts) {
  const tally = (/** @type {string | symbol} */ key) => {
    if (typeof key === 'string') counts[key] = (counts[key] ?? 0) + 1;
  };
  return new Proxy(target, {
    get(t, key, receiver) { tally(key); return Reflect.get(t, key, receiver); },
    getOwnPropertyDescriptor(t, key) { tally(key); return Reflect.getOwnPropertyDescriptor(t, key); },
    ownKeys(t) { tally('[keys]'); return Reflect.ownKeys(t); },
  });
}

const ORDINARY = ['b1', 'body', 'headline', 's1', 'title'];

test('Object.prototype supplies no id, binding, field, name or state part', () => {
  const got = planted(Object.prototype, { id: 'planted-id', binding: { field: 'planted' }, name: 'planted-name' },
    () => sorted(reservedNames(state([{ id: 'b1', binding: { field: 'body.text' } }, { type: 'text' }],
      [{ name: 'title' }, { name: 'body.lead' }, {}]))));
  deepEqual(got, ORDINARY);
  const inherited = planted(Object.prototype, { section: { id: 'ghost', blocks: [{ id: 'ghost-b' }] } },
    () => sorted(reservedNames({ schema: { fields: [] }, doc: {} })));
  deepEqual(inherited, []);
});

test('a hole in the field list is not filled from Array.prototype', () => {
  const got = planted(Array.prototype, { 0: { name: 'hole' } },
    () => sorted(reservedNames(state([{ id: 'b1' }], [, { name: 'title' }]))));
  deepEqual(got, ['b1', 'headline', 's1', 'title']);
});

test('getters on the state, a block, a binding or a field never run', () => {
  let calls = 0;
  const getter = (/** @type {string} */ value) => ({ get() { calls += 1; return value; }, enumerable: true });
  const block = Object.defineProperty({ type: 'text' }, 'id', getter('got-id'));
  const bound = { id: 'b2', binding: Object.defineProperty({}, 'field', getter('got-field')) };
  const field = Object.defineProperty({}, 'name', getter('got-name'));
  const doc = Object.defineProperty(state([block, bound], [field]), 'schema', getter('x'));
  const got = attempt(() => sorted(reservedNames(doc)));
  equal(calls, 0);
  deepEqual(got, ['b2', 'headline', 's1']);
});

test('one block, binding or list met twice is read once per key, length too', () => {
  /** @type {Record<string, number>} */ const blockReads = {};
  /** @type {Record<string, number>} */ const bindingReads = {};
  /** @type {Record<string, number>} */ const listReads = {};
  const binding = counted({ field: 'body.text' }, bindingReads);
  const block = counted({ id: 'b1', binding, extra: binding }, blockReads);
  const list = counted([block, block, { name: 'title' }], listReads);
  const got = sorted(reservedNames({ section: { id: 's1', blocks: list }, schema: { fields: list }, doc: {} }));
  equal(listReads.length, 1);
  equal(blockReads.binding, 1);
  for (const counts of [blockReads, bindingReads, listReads]) {
    for (const key of Object.keys(counts)) equal(counts[key], 1, `${key} read ${counts[key]} times`);
  }
  deepEqual(got, ['b1', 'body', 's1', 'title']);
});

test('a hostile or revoked proxy reads as no data and never throws', () => {
  const got = attempt(() => sorted(reservedNames({
    section: { id: 's1', blocks: [{ id: 'b1' }, hostile(), revoked()] }, schema: { fields: hostile() }, doc: hostile(),
  })));
  deepEqual(got, ['b1', 's1']);
  deepEqual(attempt(() => sorted(reservedNames(state(revoked(), revoked())))), ['headline', 's1']);
  deepEqual(attempt(() => sorted(reservedNames(hostile()))), []);
});

test('replaced built-ins change no reserved name and no minted id', () => {
  const saved = {
    values: Object.values, names: Object.getOwnPropertyNames, has: Set.prototype.has, add: Set.prototype.add,
    split: String.prototype.split, test: RegExp.prototype.test, exec: RegExp.prototype.exec,
    map: Array.prototype.map, some: Array.prototype.some, iterator: Array.prototype[Symbol.iterator],
  };
  /** @type {any} */ let names, ids, one;
  const used = new Set(['card-1', 'hero-1']);
  try {
    Object.values = () => [];
    Object.getOwnPropertyNames = () => ['replaced'];
    String.prototype.split = () => ['replaced'];
    RegExp.prototype.test = () => false;
    RegExp.prototype.exec = () => null;
    /** @type {any} */ (Array.prototype).map = () => ['replaced'];
    Array.prototype.some = () => false;
    Array.prototype[Symbol.iterator] = function* () { /* yields nothing */ };
    Set.prototype.has = () => false;
    Set.prototype.add = function () { return this; };
    names = attempt(() => reservedNames(state([{ id: 'b1', binding: { field: 'body.text' } }])));
    ids = attempt(() => mintGroup(used, ['card', 'hero']));
    one = attempt(() => mint(used, 'card'));
  } finally {
    Object.values = saved.values;
    Object.getOwnPropertyNames = saved.names;
    String.prototype.split = saved.split;
    RegExp.prototype.test = saved.test;
    RegExp.prototype.exec = saved.exec;
    Array.prototype.map = saved.map;
    Array.prototype.some = saved.some;
    Array.prototype[Symbol.iterator] = saved.iterator;
    Set.prototype.has = saved.has;
    Set.prototype.add = saved.add;
  }
  deepEqual(names instanceof Set ? sorted(names) : names, ORDINARY);
  deepEqual(ids, ['card-2', 'hero-2']);
  equal(one, 'card-3');
  deepEqual(sorted(used), ['card-1', 'card-2', 'card-3', 'hero-1', 'hero-2']);
});

test('stems are own strings: a getter, a hole or an object stem is refused before any id', () => {
  let calls = 0;
  const used = new Set();
  const stem = { toString() { calls += 1; return 'sneaky'; } };
  const got = planted(Array.prototype, { 0: 'hole' }, () => mintGroup(used, [, 'card']));
  deepEqual(got.threw, 'TypeError: Expected each stem to be a string');
  throws(() => mintGroup(used, [stem]), TypeError);
  throws(() => mintGroup(used, Object.defineProperty([], 0, { get() { calls += 1; return 'got'; } })), TypeError);
  equal(calls, 0);
  equal(used.size, 0);
  deepEqual(mintGroup(used, ['a', 'b']), ['a-1', 'b-1']);
});
