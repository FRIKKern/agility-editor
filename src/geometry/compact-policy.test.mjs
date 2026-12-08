import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { chooseCompactMode, initCompactFrame, M0_DEFAULT_POLICY, resolveCompactPlaces } from './compact-policy.js';
import { suggestCompact } from './derive.js';

/** @returns {import('../model/types.js').Section} */
function example() {
  return {
    type: 'section',
    id: 'section',
    blocks: ['right', 'first-loose', 'left', 'last-loose'].map((id) => ({ type: 'text', id })),
    layout: {
      mode: 'place',
      grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 24, ref: true, places: { right: { area: [1, 13, 4, 25] }, left: { area: [2, 1, 4, 13] } } },
      },
      relations: [{ rel: 'lead', block: 'right' }],
    },
  };
}

test('both M0 scores choose a pinned suggestion', () => {
  assert.ok(Object.isFrozen(M0_DEFAULT_POLICY));
  assert.deepEqual(M0_DEFAULT_POLICY, {
    baselineScore: 59.9, deriverScore: 56.7, deriveAbove: 80, suggestAbove: 50,
    defaultMode: 'pin-suggestion', compactCols: 8,
  });
  for (const score of [M0_DEFAULT_POLICY.baselineScore, M0_DEFAULT_POLICY.deriverScore]) {
    assert.equal(chooseCompactMode(score), M0_DEFAULT_POLICY.defaultMode);
  }
  assert.equal(chooseCompactMode(0), 'author-only');
  assert.equal(chooseCompactMode(49.9), 'author-only');
  assert.equal(chooseCompactMode(50), 'pin-suggestion');
  assert.equal(chooseCompactMode(79.9), 'pin-suggestion');
  assert.equal(chooseCompactMode(80), 'derive');
  assert.equal(chooseCompactMode(100), 'derive');
});

test('custom cutoffs include their boundaries and may be equal', () => {
  const cutoffs = { suggestAbove: 15, deriveAbove: 30 };
  assert.equal(chooseCompactMode(14.9, cutoffs), 'author-only');
  assert.equal(chooseCompactMode(15, cutoffs), 'pin-suggestion');
  assert.equal(chooseCompactMode(30, cutoffs), 'derive');
  assert.equal(chooseCompactMode(0, { suggestAbove: 0, deriveAbove: 0 }), 'derive');
  assert.equal(chooseCompactMode(100, { suggestAbove: 100, deriveAbove: 100 }), 'derive');
});

test('scores and cutoffs must be finite numbers in range and cutoffs must be ordered', () => {
  /** @type {any[]} */
  const scores = [-0.1, 100.1, NaN, Infinity, -Infinity, '56.7', null, undefined];
  for (const score of scores) assert.throws(() => chooseCompactMode(score), RangeError);

  /** @type {any[]} */
  const cutoffs = [
    null, {}, { suggestAbove: 0 }, { deriveAbove: 80 },
    { suggestAbove: -1, deriveAbove: 80 }, { suggestAbove: 0, deriveAbove: 101 },
    { suggestAbove: 80, deriveAbove: 50 }, { suggestAbove: NaN, deriveAbove: 80 },
    { suggestAbove: 50, deriveAbove: Infinity }, { suggestAbove: '50', deriveAbove: 80 },
    { suggestAbove: 50, deriveAbove: null },
  ];
  for (const cutoff of cutoffs) assert.throws(() => chooseCompactMode(56.7, cutoff), RangeError);
});

test('the default pins a full-width suggestion with loose children last', () => {
  const original = example();
  const { section, mode, suggestion } = initCompactFrame(original);

  assert.equal(mode, 'pin-suggestion');
  assert.deepEqual(suggestion, {
    left: { area: [1, 1, 3, 9] },
    right: { area: [3, 1, 6, 9] },
    'first-loose': { area: [6, 1, 7, 9] },
    'last-loose': { area: [7, 1, 8, 9] },
  });
  assert.deepEqual(section.layout.frames.compact, {
    cols: 8,
    pin: { by: 'm0-default', reason: 'starts pinned from the wide reading-order suggestion' },
    places: suggestion,
  });
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(original, example());
  assert.notEqual(section.layout.frames.wide, original.layout.frames.wide);
  assert.notEqual(section.blocks[0], original.blocks[0]);
});

test('derive mode stores only the width and still returns the suggestion', () => {
  const original = example();
  original.layout.frames.compact = { cols: 5, places: { left: { area: [1, 2, 2, 4] } } };
  const before = structuredClone(original);
  const { section, mode, suggestion } = initCompactFrame(original, { mode: 'derive', cols: 4 });

  assert.equal(mode, 'derive');
  assert.deepEqual(section.layout.frames.compact, { cols: 4 });
  assert.deepEqual(suggestion, suggestCompact(original, original.layout.frames.wide, 4));
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(original, before);
});

test('author-only mode pins an empty frame with the supplied pin details', () => {
  const original = example();
  const { section, mode, suggestion } = initCompactFrame(original, {
    mode: 'author-only', cols: 6, by: 'author', reason: 'start with no authored places',
  });

  assert.equal(mode, 'author-only');
  assert.deepEqual(section.layout.frames.compact, {
    cols: 6, pin: { by: 'author', reason: 'start with no authored places' }, places: {},
  });
  assert.deepEqual(suggestion, suggestCompact(original, original.layout.frames.wide, 6));
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(original, example());
  assert.deepEqual(resolveCompactPlaces(section), {
    pinned: true,
    places: {
      right: { area: [1, 1, 2, 7] },
      'first-loose': { area: [2, 1, 3, 7] },
      left: { area: [3, 1, 4, 7] },
      'last-loose': { area: [4, 1, 5, 7] },
    },
  });
});

test('initialization rejects a missing or invalid wide reference and invalid compact settings', () => {
  const section = example();
  const { wide } = section.layout.frames;
  delete section.layout.frames.wide;
  assert.throws(() => initCompactFrame(section), /wide frame with ref: true/);
  section.layout.frames = { wide: { ...wide, ref: false }, compact: { cols: 8, ref: true } };
  assert.throws(() => initCompactFrame(section), /wide frame with ref: true/);
  section.layout.frames = { wide: { ...wide, places: { left: { area: [3, 1, 1, 2] } } } };
  assert.throws(() => initCompactFrame(section), /layout\.frames\.wide\.places\.left\.area/);
  assert.throws(() => initCompactFrame(example(), { cols: 0 }), RangeError);
  assert.throws(() => initCompactFrame(example(), { by: /** @type {any} */ (42) }), /layout\.frames\.compact\.pin/);
  assert.throws(() => initCompactFrame(example(), { mode: /** @type {any} */ ('auto') }), RangeError);
});

test('pinned compact places survive wide edits and loose children follow the last end line', () => {
  const section = example();
  const authored = { area: /** @type {[number, number, number, number]} */ ([4, 2, 9, 5]), z: 2,
    focal: /** @type {[number, number]} */ ([0.2, 0.7]) };
  section.layout.frames.compact = { cols: 6, places: { left: authored, right: { area: [1, 1, 4, 7] } } };
  const expected = {
    pinned: true,
    places: {
      left: authored,
      right: { area: [1, 1, 4, 7] },
      'first-loose': { area: [9, 1, 10, 7] },
      'last-loose': { area: [10, 1, 11, 7] },
    },
  };
  assert.deepEqual(resolveCompactPlaces(section, 12), expected);
  section.layout.frames.wide.places = { right: { area: [1, 1, 20, 25] } };
  assert.deepEqual(resolveCompactPlaces(section), expected);
  assert.deepEqual(Object.keys(section.layout.frames.compact.places), ['left', 'right']);
});

test('an unpinned frame uses its own width and a missing frame uses the fallback width', () => {
  const section = example();
  const { wide } = section.layout.frames;
  section.layout.frames.compact = { cols: 5, pin: { by: 'author', reason: 'old pin details' } };
  const before = resolveCompactPlaces(section, 4);
  assert.deepEqual(before, { pinned: false, places: suggestCompact(section, wide, 5) });
  wide.places.right.area = [1, 1, 10, 13];
  const after = resolveCompactPlaces(section, 4);
  assert.deepEqual(after, { pinned: false, places: suggestCompact(section, wide, 5) });
  assert.notDeepEqual(after, before);

  delete section.layout.frames.compact;
  assert.deepEqual(resolveCompactPlaces(section, 4), { pinned: false, places: suggestCompact(section, wide, 4) });
  assert.deepEqual(resolveCompactPlaces(section), { pinned: false, places: suggestCompact(section, wide, 8) });
});

test('block ids that match object properties keep their places in both modes', () => {
  const section = example();
  section.blocks = ['constructor', '__proto__'].map((id) => ({ type: 'text', id }));
  section.layout.relations = [];
  section.layout.frames.wide.places = { ['__proto__']: { area: [1, 1, 3, 25] } };
  const expected = { ['__proto__']: { area: [1, 1, 3, 9] }, constructor: { area: [3, 1, 4, 9] } };
  assert.deepEqual(resolveCompactPlaces(section), { pinned: false, places: expected });
  const initialized = initCompactFrame(section);
  assert.deepEqual(validateSection(initialized.section), []);
  assert.deepEqual(resolveCompactPlaces(initialized.section), { pinned: true, places: expected });
});
