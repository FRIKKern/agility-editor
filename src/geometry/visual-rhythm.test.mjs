import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareVisualKinship, compareVisualRhythm, measureVisualRhythm } from './visual-rhythm.js';

/** @typedef {import('./visual-rhythm.js').Block} Block */
/** @typedef {import('./visual-rhythm.js').Surface} Surface */

/** @returns {Block} */
function block(id, x, y, w, h, emphasis = undefined) {
  return { id, box: { x, y, w, h }, emphasis };
}

/** @param {readonly Block[]} blocks */
const capture = (blocks, fold = 8) => ({ width: 16, height: 16, fold, blocks });
const measure = (blocks, fold = 8) => measureVisualRhythm(capture(blocks, fold));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

test('occupancy measures the union of crossing, nested and touching boxes without double counting', () => {
  const result = measure([
    block('a', 0, 0, 8, 8), block('b', 4, 4, 8, 8), block('nested', 5, 5, 2, 2), block('c', 12, 12, 4, 4),
  ]);
  assert.equal(result.occupiedDensity, 0.5);
  assert.equal(result.breathingRoomRatio, 0.5);
  assert.equal(measure([block('full', 0, 0, 16, 16)]).breathingRoomRatio, 0);
});

test('fractional pixels contribute their area without rounding to cells', () => {
  const result = measure([block('a', 0.25, 0.125, 0.5, 0.75), block('b', 0.5, 0.5, 0.5, 0.75)]);
  const union = 0.5 * 0.75 * 2 - 0.25 * 0.375;
  assert.equal(result.occupiedDensity, union / 256);
  assert.equal(result.breathingRoomRatio, 1 - union / 256);
});

test('clipping bounds mass and density and wholly outlying boxes contribute nothing', () => {
  const result = measure([
    block('corner', -8, -8, 16, 16, 0.8), block('lead', 8, 8, 16, 16), block('outside', 16, 2, 10, 5, 1),
  ]);
  assert.equal(result.occupiedDensity, 0.5);
  assert.equal(result.focal.id, 'lead');
  assert.deepEqual(result.focal.shares.map(({ id }) => id), ['corner', 'lead']);
  near(result.focal.dominanceRatio, 5 / 9);
  near(result.balance.left, 4 / 9);
  near(result.balance.belowFold, 5 / 9);
  assert.deepEqual(result.verticalCadence.gaps, [0]);
});

test('balance splits a straddling box at both axes and normalizes its center of mass', () => {
  const { balance } = measure([block('span', 4, 2, 8, 8)], 4);
  assert.deepEqual(balance, {
    centerOfMass: { x: 0.5, y: 0.375 }, left: 0.5, right: 0.5, aboveFold: 0.25, belowFold: 0.75,
  });
});

test('balance and focal dominance use area mass and honor normalized emphasis', () => {
  const lead = block('lead', 0, 0, 8, 8);
  const copy = block('copy', 12, 12, 4, 4);
  const plain = measure([lead, copy]);
  near(plain.balance.centerOfMass.x, 0.375);
  near(plain.balance.centerOfMass.y, 0.375);
  near(plain.balance.left, 0.8);
  near(plain.balance.belowFold, 0.2);
  assert.equal(plain.focal.id, 'lead');
  near(plain.focal.dominanceRatio, 0.8);

  const emphasized = measure([lead, { ...copy, emphasis: 0.75 }, block('decoration', 0, 8, 8, 8, 0)]);
  assert.equal(emphasized.focal.id, 'copy');
  assert.equal(emphasized.focal.dominanceRatio, 0.75);
  assert.equal(emphasized.balance.right, 0.75);
  assert.equal(emphasized.balance.aboveFold, 0.25);
  assert.equal(emphasized.occupiedDensity, 9 / 16);
});

test('the default fold is the bottom edge and a custom fold can leave all mass below it', () => {
  const snapshot = { width: 16, height: 32, blocks: [block('only', 0, 16, 4, 4)] };
  assert.equal(measureVisualRhythm(snapshot).balance.aboveFold, 1);
  assert.equal(measureVisualRhythm({ ...snapshot, fold: 8 }).balance.belowFold, 1);
});

test('cadence measures only the gaps between bands, including chains of vertical overlaps', () => {
  const { verticalCadence } = measureVisualRhythm({
    width: 16, height: 32, blocks: [
      block('a', 0, 2, 5, 3), block('b', 8, 4, 3, 3), block('c', 4, 6, 3, 2),
      block('d', 4, 12, 3, 4), block('e', 4, 20, 3, 4),
    ],
  });
  assert.deepEqual(verticalCadence, { gaps: [0.125, 0.125], meanGap: 0.125, consistency: 1 });
});

test('cadence distinguishes uneven pacing from a consistent stack of touching bands', () => {
  const stack = (positions) => measure(positions.map((y, i) => block(String(i), 0, y, 8, 2))).verticalCadence;
  assert.deepEqual(stack([0, 4, 10]), { gaps: [0.125, 0.25], meanGap: 0.1875, consistency: 0.5 });
  assert.deepEqual(stack([0, 2, 6]), { gaps: [0, 0.125], meanGap: 0.0625, consistency: 0 });
  assert.deepEqual(stack([0, 2, 4]), { gaps: [0, 0], meanGap: 0, consistency: 1 });
});

test('cadence reports insufficient evidence for consistency with zero or one gap', () => {
  const a = block('a', 0, 0, 8, 2);
  assert.deepEqual(measure([a]).verticalCadence, { gaps: [], meanGap: null, consistency: null });
  assert.deepEqual(measure([a, block('b', 8, 6, 8, 2)]).verticalCadence,
    { gaps: [0.25], meanGap: 0.25, consistency: null });
});

test('focal ties and metrics are independent of block order and input data stays intact', () => {
  const blocks = [block('z', 8, 8, 4, 4), block('a', 0, 0, 4, 4), block('c', 3, 1, 2, 5, 0.05)];
  const original = structuredClone(blocks);
  for (const item of blocks) {
    Object.freeze(item.box);
    Object.freeze(item);
  }
  const snapshot = Object.freeze(capture(Object.freeze(blocks)));
  const result = measureVisualRhythm(snapshot);
  assert.equal(result.focal.id, 'a');
  assert.deepEqual(result, measureVisualRhythm({ ...snapshot, blocks: blocks.toReversed() }));
  assert.deepEqual(snapshot.blocks, original);
});

test('invalid, empty, or entirely unmeasurable captures fail explicitly', () => {
  const a = block('a', 0, 0, 8, 2);
  const snapshot = capture([a]);
  assert.throws(() => measureVisualRhythm(null), /snapshot/);
  for (const patch of [{ width: 0 }, { height: Infinity }, { fold: 0 }, { fold: 17 }, { fold: NaN }]) {
    assert.throws(() => measureVisualRhythm({ ...snapshot, ...patch }), RangeError);
  }
  for (const blocks of [[], null, Array(1), [a, a], [{ ...a, id: ' ' }]]) {
    assert.throws(() => measureVisualRhythm({ ...snapshot, blocks }), TypeError);
  }
  for (const invalid of [
    block('b', 0, 0, 0, 2), block('b', 0, 0, 1, -1), block('b', NaN, 0, 4, 2), { ...a, box: null },
  ]) {
    assert.throws(() => measure([invalid]), /invalid box/);
  }
  for (const emphasis of [null, -0.1, 1.1, NaN]) {
    assert.throws(() => measure([{ ...a, emphasis }]), /emphasis/);
  }
  assert.throws(() => measure([{ ...a, emphasis: 0 }]), /visible mass/);
  assert.throws(() => measure([block('offscreen', 16, 0, 4, 2)]), /visible mass/);
});

test('cross-surface kinship is invariant to independently scaling each axis from cells to pixels', () => {
  const cells = { width: 80, height: 48, fold: 24, blocks: [
    block('lead', 20, 3, 40, 9), block('copy', 20, 18, 20, 6), block('action', 30, 30, 20, 3),
  ] };
  const pixels = { width: 600, height: 960, fold: 480, blocks: cells.blocks.map(({ id, box: { x, y, w, h } }) =>
    block(id, x * 7.5, y * 20, w * 7.5, h * 20)) };
  assert.deepEqual(compareVisualKinship(cells, pixels), { score: 1, whitespace: 1, cadence: 1, balance: 1, focal: 1 });
  assert.deepEqual(compareVisualKinship(pixels, cells), compareVisualKinship(cells, pixels));
});

test('same density and dominance cannot hide changed visual balance', () => {
  const first = capture([block('lead', 0, 0, 8, 8)]);
  const second = capture([block('lead', 8, 8, 8, 8)]);
  assert.deepEqual(compareVisualKinship(first, second),
    { score: 0.8125, whitespace: 1, cadence: 1, balance: 0.25, focal: 1 });
});

test('changing focal identity lowers kinship even when aggregate geometry is identical', () => {
  const first = capture([block('lead', 0, 0, 8, 8, 0.75), block('copy', 8, 8, 8, 8, 0.25)]);
  const second = { ...first, blocks: [block('copy', 0, 0, 8, 8, 0.75), block('lead', 8, 8, 8, 8, 0.25)] };
  assert.deepEqual(compareVisualKinship(first, second),
    { score: 0.9375, whitespace: 1, cadence: 1, balance: 1, focal: 0.75 });
  const absent = { ...first, blocks: first.blocks.map((item) => ({ ...item, id: `other-${item.id}` })) };
  assert.equal(compareVisualKinship(first, absent).focal, 0.5);
});

test('kinship notices gap sequence changes, missing gaps, and breathing-room changes', () => {
  const stack = (positions) => capture(positions.map((y, i) => block(String(i), 0, y, 8, 2)));
  const original = stack([0, 4, 10]);
  assert.equal(compareVisualKinship(original, stack([0, 6, 10])).cadence, 0.9375);
  const comparison = compareVisualKinship(original, stack([0, 4]));
  assert.equal(comparison.cadence, 0.5);
  assert.equal(comparison.whitespace, 15 / 16);
  assert.deepEqual(comparison, compareVisualKinship(stack([0, 4]), original));
});

function tier1Captures() {
  /** @type {[Surface, number, number][]} */
  const presets = [
    ['web', 1280, 400], ['web', 768, 400], ['web', 375, 400], ['email', 600, 400], ['email', 375, 400],
    ['tui', 80, 24], ['tui', 100, 32], ['tui', 160, 48],
  ];
  return presets.map(([surface, width, fold]) => {
    const height = fold * 2;
    return { surface, width, height, fold, blocks: [
      block('lead', width / 4, height / 8, width / 2, height / 4),
      block('copy', width / 4, height * 5 / 8, width / 2, height / 8),
    ] };
  });
}

test('complete stage sets compare all eight presets in fixed order and form seven cross-surface kin pairs', () => {
  const stage = tier1Captures();
  const result = compareVisualRhythm(stage, stage.toReversed());
  assert.deepEqual(result.comparisons.map(({ id }) => id),
    ['web:1280', 'web:768', 'web:375', 'email:600', 'email:375', 'tui:80x24', 'tui:100x32', 'tui:160x48']);
  assert.deepEqual(result.kinship.stage1, result.kinship.stage2);
  assert.equal(result.kinship.stage1.score, 1);
  assert.equal(result.kinship.delta, 0);
  assert.deepEqual(result.kinship.stage1.pairs.map(({ kin, from, to }) => [kin, from, to]), [
    ['wide', 'web:1280', 'tui:160x48'],
    ['sheet', 'web:768', 'email:600'], ['sheet', 'web:768', 'tui:100x32'],
    ['compact', 'web:375', 'email:375'], ['compact', 'web:375', 'tui:80x24'],
    ['sheet', 'email:600', 'tui:100x32'], ['compact', 'email:375', 'tui:80x24'],
  ]);
  for (const { stage1, stage2 } of result.comparisons) {
    assert.deepEqual(stage1, stage2);
    near(stage1.balance.aboveFold, 2 / 3);
  }
});

test('one Stage 2 movement affects only its matching preset and pairs, with reversible score delta', () => {
  const stage1 = tier1Captures();
  const stage2 = structuredClone(stage1);
  stage2[4].blocks[0].box = { ...stage2[4].blocks[0].box, x: stage2[4].width / 2 };
  const result = compareVisualRhythm(stage1, stage2);
  assert.deepEqual(result.comparisons.filter((entry) =>
    entry.stage1.balance.centerOfMass.x !== entry.stage2.balance.centerOfMass.x).map(({ id }) => id), ['email:375']);
  const affected = result.kinship.stage2.pairs.filter(({ score }) => score < 1);
  assert.deepEqual(affected.map(({ from, to }) => [from, to]), [
    ['web:375', 'email:375'], ['email:375', 'tui:80x24'],
  ]);
  for (const { balance, score } of affected) {
    near(balance, 0.875);
    near(score, 0.96875);
  }
  near(result.kinship.stage2.score, 1 - 2 * 0.03125 / 7);
  near(result.kinship.delta, -2 * 0.03125 / 7);
  near(compareVisualRhythm(stage2, stage1).kinship.delta, 2 * 0.03125 / 7);
});

test('stage comparison refuses missing, duplicate, or unsupported presets', () => {
  const stage = tier1Captures();
  assert.throws(() => compareVisualRhythm([], stage), /Stage 1 needs one capture/);
  assert.throws(() => compareVisualRhythm(stage, stage.slice(1)), /Stage 2 needs one capture/);
  assert.throws(() => compareVisualRhythm(stage, stage.with(5, stage[6])), /duplicate preset tui:100x32/);
  assert.throws(() => compareVisualRhythm(stage.with(0, { ...stage[0], width: 1200 }), stage), /unsupported/);
  assert.throws(() => compareVisualRhythm(stage.with(5, { ...stage[5], fold: 32 }), stage), /unsupported/);
});
