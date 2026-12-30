// The bundle reader's limits: one budget per call, shared by every argument, charged for every visit and listed key
// (primitives, omitted arguments, undefined values and memo hits included) and for every comparison a sort makes;
// a depth cap that holds on memo reuse; and one memo that keeps both what an object read as and how it failed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffTier1Bundles, packTier1Bundle as packWith } from './bundle-pack.js';

/** The packer, taking whatever caller value a test hands it. @param {unknown} section @param {unknown} [options] */
const packTier1Bundle = (section, options) => packWith(section, /** @type {import('./bundle-pack.js').Options} */ (
  options));
import { DEPTH, STEPS, newReader, readData } from './bundle-pack-read.js';

const section = () => ({ type: 'section', id: 's', _rev: 'rev-1', fields: {}, blocks: [] });
const TOO_MANY = /the bundle input needs more than 1000000 read steps/;

/** `levels` nested records, `{ a: { a: ... 1 } }`. @param {number} levels */
function nest(levels) {
  /** @type {unknown} */ let value = 1;
  for (let i = 0; i < levels; i++) value = { a: value };
  return value;
}

test('one budget spans every argument of a call', () => {
  const size = Math.ceil(STEPS * 0.255), half = () => new Array(size).fill(0);
  const few = newReader();
  readData(few, new Array(1000).fill(0), 'x');
  // Every item costs the same: one list alone fits in the budget, and two don't.
  const alone = few.steps / 1000 * size;
  assert.ok(alone > STEPS / 2 && alone < STEPS * 0.61);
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
