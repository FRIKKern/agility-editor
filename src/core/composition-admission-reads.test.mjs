// admitComposition reads what it is handed once per call, as own data: each object's prototype, list-ness, own keys
// and descriptors once, through one memo shared by the composition and its options, and never a getter, a `get`
// trap or a prototype's key. A wide, deep or shared input is refused by a step budget, and the ids in use are read
// by the iterators saved at load.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admitComposition } from './composition-admission.js';

// The reader's budget and depth cap, as composition-admission-read.js sets them.
const MAX_DEPTH = 64, MAX_STEPS = 0x40000;

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const OBJECT = Object.prototype, ARRAY = Array.prototype, SET = Set.prototype;
const pair = () => ({ id: 'pair', title: 'Pair', members: [
  { key: 'body', block: { type: 'paragraph', text: 'Words.' }, wide: [1, 1, 2, 13] },
  { key: 'side', block: { type: 'paragraph', text: 'More.' }, wide: [1, 13, 2, 25] }] });
/** @param {ReturnType<typeof admitComposition>} result */
const codes = (result) => result.ok === false ? result.findings.map((f) => `${f.code} ${f.path} ${f.message}`) : 'ok';
/** The pair with `extra` on its first block. @param {unknown} extra */
const withExtra = (extra) => {
  const input = pair();
  Object.assign(input.members[0].block, { extra });
  return input;
};

/** Each object of `value` behind a proxy that counts every trap by key; a shared object gets one proxy.
 * @param {unknown} value @param {string[]} log @param {Map<object, object>} [made] @returns {unknown} */
function counted(value, log, made = new Map()) {
  if (value === null || typeof value !== 'object') return value;
  if (made.has(value)) return made.get(value);
  const target = Array.isArray(value) ? [] : {};
  for (const key of Reflect.ownKeys(value)) {
    const entry = /** @type {PropertyDescriptor} */ (describe(value, key));
    define(target, key, 'value' in entry ? { ...entry, value: counted(entry.value, log, made) } : entry);
  }
  const id = log.length;
  log.push(`object ${id}`);
  const note = (/** @type {string} */ trap, /** @type {unknown} */ key) => log.push(`${id} ${trap} ${String(key)}`);
  const proxy = new Proxy(target, {
    get: (t, key) => { note('get', key); return Reflect.get(t, key); },
    has: (t, key) => { note('has', key); return Reflect.has(t, key); },
    ownKeys: (t) => { note('ownKeys', ''); return Reflect.ownKeys(t); },
    getPrototypeOf: (t) => { note('getPrototypeOf', ''); return Reflect.getPrototypeOf(t); },
    getOwnPropertyDescriptor: (t, key) => { note('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
  made.set(value, proxy);
  return proxy;
}

/** Runs `run` with `key` of `owner` replaced by `value`, then puts it back. @template T @param {object} owner
 * @param {PropertyKey} key @param {unknown} value @param {() => T} run @returns {T} */
function swapped(owner, key, value, run) {
  const saved = describe(owner, key);
  define(owner, key, { configurable: true, writable: true, value });
  try { return run(); } finally {
    if (saved) define(owner, key, saved);
    else Reflect.deleteProperty(owner, key);
  }
}

test('each object of the composition and its options is read once, and no get or has trap runs', () => {
  /** @type {string[]} */ const log = [];
  const result = admitComposition(counted(pair(), log), counted({ taken: ['hero'], note: 'x' }, log));
  assert.equal(codes(result), 'ok');
  const traps = log.filter((line) => !line.startsWith('object'));
  assert.deepEqual(traps.filter((line) => / (get|has) /.test(line)), []);
  assert.deepEqual(traps.filter((line, i) => traps.indexOf(line) !== i), []);
  assert.ok(traps.includes('0 ownKeys '), 'the root was read');
});

test('a shared object is read once yet copied apart, and a cycle is still refused', () => {
  /** @type {string[]} */ const log = [];
  const block = { type: 'paragraph', text: 'Words.' }, input = pair();
  input.members[1].block = block;
  input.members[0].block = block;
  const result = admitComposition(counted(input, log));
  assert.equal(codes(result), 'ok');
  assert.equal(log.filter((line) => line.startsWith('object')).length, 7, 'one proxy for the shared block');
  const traps = log.filter((line) => !line.startsWith('object'));
  assert.deepEqual(traps.filter((line, i) => traps.indexOf(line) !== i), []);
  if (result.ok === false) return assert.fail('refused');
  const { members } = result.composition;
  assert.notEqual(members[0].block, members[1].block);
  const cyclic = pair(), first = cyclic.members[0].block;
  Object.assign(first, { self: first });
  assert.match(String(codes(admitComposition(cyclic))), /^data composition\.members\.0\.block\.self /);
});

test('a planted Object.prototype.taken or an options prototype never supplies the ids in use', () => {
  const planted = swapped(OBJECT, 'taken', ['pair'], () => [admitComposition(pair()), admitComposition(pair(), {})]);
  assert.deepEqual(planted.map(codes), ['ok', 'ok']);
  assert.equal(codes(admitComposition(pair(), Object.create({ taken: ['pair'] }))), 'ok');
  assert.match(String(codes(admitComposition(pair(), { taken: ['pair'] }))), /^id-taken /);
  assert.match(String(codes(admitComposition(pair(), { taken: new Set(['pair']) }))), /^id-taken /);
});

test('the ids in use are read by the iterators saved at load, never a replaced one', () => {
  const empty = function* () {};
  for (const taken of [['pair'], new Set(['pair'])]) {
    const result = swapped(ARRAY, Symbol.iterator, empty, () => swapped(SET, Symbol.iterator, empty,
      () => swapped(SET, 'values', empty, () => admitComposition(pair(), { taken }))));
    assert.match(String(codes(result)), /^id-taken composition\.id /);
  }
  for (const taken of [[1], new Set([1]), 'pair', { 0: 'pair' }]) {
    const options = /** @type {{ taken: string[] }} */ (/** @type {unknown} */ ({ taken }));
    assert.deepEqual(codes(admitComposition(pair(), options)), ['data options.taken taken lists ids']);
  }
});

test('a list is held to its keys and length before an item is described, and no get trap reads its length', () => {
  /** @type {string[]} */ const seen = [];
  const lying = new Proxy([1, 1, 2, 13], {
    ownKeys: () => ['0', '1', '7', 'length'],
    get: (t, key) => { seen.push(`get ${String(key)}`); return Reflect.get(t, key); },
    getOwnPropertyDescriptor: (t, key) => { seen.push(`describe ${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key); },
  });
  const input = pair();
  input.members[0].wide = lying;
  assert.deepEqual(codes(admitComposition(input)), ['data composition.members.0.wide expected a dense list']);
  assert.deepEqual(seen, ['describe length']);
});

test('a composition too wide, too deep or too shared to read is refused by the budget, keys counted first', () => {
  let described = 0;
  const keys = Array.from({ length: MAX_STEPS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, { ownKeys: () => keys, getOwnPropertyDescriptor() { described++; return undefined; } });
  assert.deepEqual(codes(admitComposition(withExtra(wide))),
    ['data composition.members.0.block.extra the composition is too large to read']);
  assert.equal(described, 0);
  /** @type {unknown} */ let deep = 'end';
  for (let i = 0; i <= MAX_DEPTH; i++) deep = [deep];
  assert.match(String(codes(admitComposition(withExtra(deep)))),
    /^data composition\.members\.0\.block\.extra[.0]* the composition is nested too deeply$/);
  /** @type {unknown} */ let shared = 'leaf';
  for (let i = 0; i < 24; i++) shared = [shared, shared];
  assert.match(String(codes(admitComposition(withExtra(shared)))),
    /^data composition\.members\.0\.block\.extra[.01]* the composition is too large to read$/);
});
