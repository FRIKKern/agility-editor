// The bundle reader's limits: one budget per call, shared by every argument, charged for every visit and listed key
// (primitives, omitted arguments, undefined values and memo hits included) and for every comparison a sort makes;
// a depth cap that holds on memo reuse; and one memo that keeps both what an object read as and how it failed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffTier1Bundles, packTier1Bundle as packWith, verifyTier1Bundle } from './bundle-pack.js';

/** The packer, taking whatever caller value a test hands it. @param {unknown} section @param {unknown} [options] */
const packTier1Bundle = (section, options) => packWith(section, /** @type {import('./bundle-pack.js').Options} */ (
  options));
import { byData } from './bundle-pack-parts.js';
import { DEPTH, STEPS, newReader, readData, withReader } from './bundle-pack-read.js';

const section = () => ({ type: 'section', id: 's', _rev: 'rev-1', fields: {}, blocks: [] });
const TOO_MANY = /the bundle input needs more than 1000000 read steps/;

/** `levels` nested records, `{ a: { a: ... 1 } }`. @param {number} levels */
function nest(levels) {
  /** @type {unknown} */ let value = 1;
  for (let i = 0; i < levels; i++) value = { a: value };
  return value;
}

test('a failing proxy read twice by the same reader fails the same way with no second trap', () => {
  let traps = 0;
  const hostile = new Proxy({}, { ownKeys: () => { traps++; throw new Error('trap'); } });
  const reader = newReader();
  /** @type {unknown} */ let first;
  assert.throws(() => readData(reader, hostile, 'x'), (error) => { first = error; return error instanceof TypeError; });
  assert.throws(() => readData(reader, hostile, 'x'), (error) => error === first);
  assert.throws(() => readData(reader, { again: hostile }, 'y'), (error) => error === first);
  assert.equal(traps, 1);
  // A fresh reader reads it afresh.
  assert.throws(() => readData(newReader(), hostile, 'x'), TypeError);
  assert.equal(traps, 2);
});

test('the memo is checked first, so a proxy revoked after its first read still reads the same', () => {
  const { proxy, revoke } = Proxy.revocable({ a: [1, 2] }, {});
  const reader = newReader();
  const first = readData(reader, proxy, 'x');
  revoke();
  const second = readData(reader, proxy, 'x');
  assert.deepEqual(second, first);
  assert.notEqual(second, first);
  assert.throws(() => readData(newReader(), proxy, 'x'), /cannot be read as JSON data/);
});

test('charges every visit: a primitive, an omitted argument, an undefined value and a memo hit', () => {
  const reader = newReader();
  readData(reader, 1, 'n');
  assert.equal(reader.steps, 1);
  assert.throws(() => readData(reader, undefined, 'omitted'), /omitted expected acyclic JSON data/);
  assert.equal(reader.steps, 2);
  assert.throws(() => readData(reader, { a: undefined }, 'o'), /o\.a expected acyclic JSON data/);
  assert.equal(reader.steps, 5);
  const shared = { b: 1 };
  readData(reader, [shared, shared], 'list');
  // The list, its three keys and its length; the shared record, its key and member; then the memo hit and its
  // member again.
  assert.equal(reader.steps, 5 + 1 + 3 + 1 + 3 + 2);
  const symbol = { [Symbol('s')]: 1, c: 2 };
  Object.defineProperty(symbol, 'hidden', { value: 3, enumerable: false });
  const before = reader.steps;
  assert.throws(() => readData(reader, symbol, 's'), /s expected string keys/);
  // The record and its three keys, then all three values, the two JSON cannot keep too, before the refusal.
  assert.equal(reader.steps - before, 1 + 3 + 3);
});

test('charges every sort comparison to the call', () => {
  const reader = newReader(), compare = byData(reader);
  [3, 1, 2].sort(compare);
  assert.ok(reader.steps >= 2);
  reader.steps = STEPS;
  assert.throws(() => compare(1, 2), (error) => error === reader.stop);
  assert.throws(() => withReader((inner) => { inner.steps = STEPS; return byData(inner)(1, 2); }), TOO_MANY);
});

test('refuses a wide list or record once its keys are listed, before one is described', () => {
  let described = 0;
  const keys = Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: () => { described++; return undefined; },
  });
  assert.throws(() => packTier1Bundle(wide), TOO_MANY);
  assert.equal(verifyTier1Bundle(wide).reasons.includes('bundle-data'), true);
  assert.equal(described, 0);
  const long = new Array(STEPS + 1).fill(0);
  assert.throws(() => packTier1Bundle({ ...section(), long }), TOO_MANY);
});

test('one budget spans every argument of a call', () => {
  const half = () => new Array(300000).fill(0);
  const alone = newReader();
  readData(alone, half(), 'x');
  assert.ok(alone.steps > STEPS / 2 && alone.steps < STEPS * 0.61);
  assert.throws(() => packTier1Bundle({ ...section(), half: half() }, { extra: half() }), TOO_MANY);
  const bundle = packTier1Bundle(section());
  assert.throws(() => diffTier1Bundles({ ...bundle, half: half() }, { ...bundle, half: half() }), TOO_MANY);
  assert.deepEqual(diffTier1Bundles(bundle, bundle).surfaces, { added: [], removed: [], changed: [] });
});

test('refuses nesting past DEPTH, and holds the cap when a read subtree is reused deeper', () => {
  assert.ok(readData(newReader(), nest(DEPTH), 'x'));
  assert.throws(() => readData(newReader(), nest(DEPTH + 1), 'x'), /nests deeper than 256 levels/);
  assert.throws(() => packTier1Bundle({ ...section(), deep: nest(DEPTH) }), /section\..* nests deeper/);
  const shared = nest(DEPTH - 2);
  /** @type {unknown} */ let deep = shared;
  for (let i = 0; i < 4; i++) deep = { a: deep };
  assert.ok(readData(newReader(), shared, 'x'));
  assert.throws(() => readData(newReader(), { a: shared, b: deep }, 'x'), /nests deeper than 256 levels/);
  const cyclic = [];
  cyclic.push(cyclic);
  assert.throws(() => packTier1Bundle({ ...section(), cyclic }), /section\.cyclic\.0 expected acyclic JSON data/);
  assert.throws(() => packTier1Bundle(nest(DEPTH + 10)), /nests deeper/);
});
