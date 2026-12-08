import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSection } from '../model/place.js';
import { applyOp, OpRefused } from '../ops/place.js';
import { compareStamps, mergeTraces, opTargetKey } from './converge.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./converge.js').StampedOp} StampedOp */

/** @returns {Section} */
const fresh = () => ({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 1, 3, 12] }, img: { area: [3, 1, 6, 12] } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'h1' }],
  },
});

/** @type {Record<string, Place>} */
const boxes = { h1: { area: [1, 1, 3, 9] }, img: { area: [3, 1, 6, 9] } };

/** @template {StampedOp['op']} Op
 * @param {string} clientId @param {number} seq @param {number} lamport @param {Op} op
 */
const stamp = (clientId, seq, lamport, op) => ({ clientId, seq, lamport, op });

/** @param {string} frame @param {string} id @param {number[] | null} area */
const place = (frame, id, area) => ({ op: /** @type {const} */ ('place'), frame, id, area });

/** @param {Section} base @param {StampedOp[]} a @param {StampedOp[]} b */
function bothWays(base, a, b) {
  const before = structuredClone({ base, a, b });
  const result = mergeTraces(base, a, b);
  const swapped = mergeTraces(base, b, a);
  assert.deepEqual(swapped, result);
  assert.equal(JSON.stringify(swapped), JSON.stringify(result));
  assert.deepEqual({ base, a, b }, before);
  assert.deepEqual(validateSection(result.section), []);
  return result;
}

test('stamps sort by lamport, client id in string order, then seq', () => {
  const op = place('wide', 'h1', [2, 1, 4, 12]);
  const first = stamp('z', 9, 1, op);
  const second = stamp('Z', 3, 4, op);
  const third = stamp('a', 1, 4, op);
  const fourth = stamp('a', 5, 4, op);
  assert.equal(compareStamps(first, second), -3);
  assert.equal(compareStamps(second, third), -1);
  assert.equal(compareStamps(fourth, third), 4);
  assert.equal(compareStamps(third, { ...third }), 0);
  assert.deepEqual([fourth, second, third, first].sort(compareStamps), [first, second, third, fourth]);
});

test('bad stamps throw even in a trace with one entry', () => {
  const good = stamp('a', 1, 1, place('wide', 'h1', [2, 1, 4, 12]));
  for (const bad of [
    undefined, { ...good, seq: undefined }, { ...good, lamport: undefined },
    { ...good, seq: NaN }, { ...good, lamport: Infinity }, { ...good, seq: '1' },
    { ...good, clientId: '' }, { ...good, clientId: 2 },
  ]) {
    const entry = /** @type {StampedOp} */ (bad);
    assert.throws(() => compareStamps(entry, good), TypeError);
    assert.throws(() => compareStamps(good, entry), TypeError);
    assert.throws(() => mergeTraces(fresh(), [entry], []), TypeError);
  }
});

test('arrangement keys name the block and frame, the pin frame, or the relation', () => {
  assert.equal(opTargetKey(place('wide', 'h1', [2, 1, 4, 12])), 'place:wide:h1');
  assert.equal(opTargetKey({ op: 'pin-frame', frame: 'compact', pin: null }), 'pin:compact');
  const relation = { rel: 'lead', block: 'img' };
  assert.equal(opTargetKey({ op: 'relate', relation }), `relate:${JSON.stringify(relation)}`);
  assert.equal(opTargetKey({ op: 'unrelate', index: 1 }), 'unrelate:1');
});

test('places commute across frames for the same block and across blocks in the same frame', () => {
  const base = fresh();
  base.layout.frames.compact.places = structuredClone(boxes);
  const wideHeading = stamp('a', 1, 3, place('wide', 'h1', [2, 2, 5, 12]));
  const compactHeading = stamp('b', 1, 1, place('compact', 'h1', [2, 2, 5, 9]));
  const wideImage = stamp('b', 2, 2, place('wide', 'img', [5, 2, 9, 12]));
  const result = bothWays(base, [wideHeading], [compactHeading, wideImage]);
  assert.deepEqual(result.applied, [compactHeading, wideImage, wideHeading]);
  assert.deepEqual(result.restores, []);
  assert.deepEqual(result.rejected, []);
  const oppositeOrder = [wideHeading, wideImage, compactHeading].reduce((section, { op }) => {
    return applyOp(section, op).section;
  }, base);
  assert.deepEqual(result.section, oppositeOrder);
  const { wide, compact } = result.section.layout.frames;
  assert.deepEqual(wide.places.h1.area, wideHeading.op.area);
  assert.deepEqual(wide.places.img.area, wideImage.op.area);
  assert.deepEqual(compact.places.h1.area, compactHeading.op.area);
});

test('each superseded place or pin has a restore that brings back its layout', () => {
  const a1 = stamp('a', 1, 1, { ...place('wide', 'h1', [2, 1, 4, 12]), z: 2 });
  const b1 = stamp('b', 1, 1, { ...place('wide', 'h1', [3, 1, 5, 12]), z: 3 });
  const a2 = stamp('a', 2, 2, {
    op: 'pin-frame', frame: 'compact', pin: { by: 'a', reason: 'hold boxes' }, places: boxes,
  });
  const b2 = stamp('b', 2, 3, {
    op: 'pin-frame', frame: 'compact', pin: { by: 'b', reason: 'move heading' },
    places: { ...boxes, h1: { area: [2, 1, 5, 9] } },
  });
  const a3 = stamp('a', 3, 4, { ...place('wide', 'h1', [4, 1, 6, 12]), z: 4 });
  const result = bothWays(fresh(), [a1, a2, a3], [b1, b2]);
  assert.deepEqual(result.applied, [a1, b1, a2, b2, a3]);
  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.section.layout.frames.wide.places.h1, { area: [4, 1, 6, 12], z: 4 });
  assert.deepEqual(result.section.layout.frames.compact, {
    cols: 8, pin: { by: 'b', reason: 'move heading' }, places: { ...boxes, h1: { area: [2, 1, 5, 9] } },
  });
  assert.deepEqual(result.restores, [
    { key: 'place:wide:h1', winner: b1, loser: a1, restoreOp: a1.op, reason: 'superseded-by-stamp' },
    { key: 'pin:compact', winner: b2, loser: a2, restoreOp: a2.op, reason: 'superseded-by-stamp' },
    { key: 'place:wide:h1', winner: a3, loser: b1, restoreOp: b1.op, reason: 'superseded-by-stamp' },
  ]);
  for (const { loser, restoreOp } of result.restores) {
    assert.notEqual(restoreOp, loser.op);
    const { section } = applyOp(result.section, restoreOp);
    assert.deepEqual(validateSection(section), []);
    if (loser.op.op === 'place') {
      assert.deepEqual(section.layout.frames.wide.places.h1, { area: loser.op.area, z: loser.op.z });
    } else if (loser.op.op === 'pin-frame') {
      assert.deepEqual(section.layout.frames.compact, { cols: 8, pin: loser.op.pin, places: boxes });
    }
  }
});

test('a pin on a derived frame runs before either client places in it', () => {
  const pin = stamp('a', 1, 1, {
    op: 'pin-frame', frame: 'compact', pin: { by: 'a', reason: 'keep compact boxes' }, places: boxes,
  });
  const first = stamp('a', 2, 2, place('compact', 'h1', [2, 1, 5, 9]));
  const last = stamp('b', 1, 3, place('compact', 'h1', [3, 1, 6, 9]));
  const result = bothWays(fresh(), [first, pin], [last]);
  assert.deepEqual(result.applied, [pin, first, last]);
  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.section.layout.frames.compact.places, { ...boxes, h1: { area: [3, 1, 6, 9] } });
  assert.deepEqual(result.restores, [
    { key: 'place:compact:h1', winner: last, loser: first, restoreOp: first.op, reason: 'superseded-by-stamp' },
  ]);
  const { section } = applyOp(result.section, result.restores[0].restoreOp);
  assert.deepEqual(section.layout.frames.compact.places, { ...boxes, h1: { area: [2, 1, 5, 9] } });
  assert.deepEqual(validateSection(section), []);
});

test('relation indices are resolved in stamp order', () => {
  const add = stamp('a', 1, 2, { op: 'relate', relation: { rel: 'lead', block: 'img' }, at: 0 });
  const remove = stamp('b', 1, 2, { op: 'unrelate', index: 0 });
  const base = fresh();
  const result = bothWays(base, [add], [remove]);
  assert.deepEqual(result.applied, [add, remove]);
  assert.deepEqual(result.section, base);
  assert.deepEqual(result.restores, []);
});

test('equal stamps deduplicate retries and order different ops by their data', () => {
  const remove = stamp('a', 1, 1, { op: 'unrelate', index: 0 });
  const one = stamp('a', 2, 2, place('wide', 'h1', [2, 1, 4, 12]));
  const two = stamp('a', 2, 2, place('wide', 'h1', [3, 1, 5, 12]));
  const result = bothWays(fresh(), [remove, two], [one, structuredClone(remove)]);
  assert.deepEqual(result.applied, [remove, one, two]);
  assert.deepEqual(result.section.layout.relations, []);
  assert.deepEqual(result.section.layout.frames.wide.places.h1.area, two.op.area);
  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.restores.map(({ loser }) => loser), [one]);
});

test('equal stamps distinguish a bad coordinate from null in the same slot', () => {
  const bad = stamp('a', 1, 1, place('wide', 'h1', [NaN, 1, 4, 12]));
  const alsoBad = stamp('a', 1, 1, place('wide', 'h1', [null, 1, 4, 12]));
  assert.equal(JSON.stringify(bad), JSON.stringify(alsoBad));
  const result = bothWays(fresh(), [bad], [alsoBad]);
  assert.deepEqual(result.applied, []);
  assert.equal(result.rejected.length, 2);
});

test('bad ops are refused and leave the last valid writes in place', () => {
  const base = fresh();
  const first = stamp('a', 1, 1, place('wide', 'h1', [2, 1, 4, 12]));
  const badArea = stamp('b', 1, 2, place('wide', 'h1', [2, 1, 4, 26]));
  const orphan = stamp('b', 2, 3, place('wide', 'missing', [2, 1, 4, 12]));
  const reserved = stamp('b', 3, 4, place('page', 'h1', [2, 1, 4, 12]));
  const badIndex = stamp('b', 4, 5, { op: 'unrelate', index: 1 });
  const last = stamp('a', 2, 6, place('wide', 'h1', [3, 1, 5, 12]));
  const invalid = [badArea, orphan, reserved, badIndex];
  const result = bothWays(base, [first, last], invalid);
  assert.deepEqual(result.applied, [first, last]);
  assert.deepEqual(result.section, applyOp(applyOp(base, first.op).section, last.op).section);
  assert.deepEqual(result.restores.map(({ winner, loser }) => [winner, loser]), [[last, first]]);
  assert.deepEqual(result.rejected.map(({ stamped }) => stamped), invalid);
  assert.deepEqual(result.rejected.map(({ code }) => code), ['invalid', 'invalid', 'frame', 'index']);
  assert.ok(result.rejected.every(({ message }) => typeof message === 'string' && message.length > 0));
});

test('an invalid base is refused before reading stamps', () => {
  const base = fresh();
  base.layout.frames.wide.places.h1.area = [3, 1, 2, 12];
  const faults = validateSection(base);
  assert.equal(faults.length, 1);
  assert.throws(() => mergeTraces(base, [undefined], []), (error) => {
    assert.ok(error instanceof OpRefused);
    assert.equal(error.code, 'invalid-base');
    assert.equal(error.message, 'base section is invalid');
    assert.deepEqual(error.findings, faults);
    return true;
  });
  const badBlocks = { ...fresh(), blocks: /** @type {any} */ ({}) };
  assert.throws(() => mergeTraces(badBlocks, [], []), { name: 'OpRefused', code: 'invalid-base' });
});
