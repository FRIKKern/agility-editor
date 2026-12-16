// A take-out (place with area null) that another client's later write replaces comes back as a take-out the merged
// draft accepts, while its block still has a place to take out; when it has none, the merge already holds what the
// take-out left and its restore is null.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { createSession } from './session.js';

/** @returns {Parameters<typeof createSession>[0]} */
const draft = () => ({
  _rev: 'r0', type: 'page', title: 'Take-outs',
  sections: [{
    id: 's1', type: 'section',
    blocks: [{ id: 'h1', type: 'heading', heading: 'Hi' }, { id: 'img', type: 'image' }, { id: 'txt', type: 'text' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 12, ref: true, places: { h1: { area: [1, 1, 3, 13] }, img: { area: [3, 1, 6, 13] },
        txt: { area: [6, 1, 8, 13] } } } },
      relations: [],
    },
  }],
});
/** @returns {Parameters<typeof createSession>[1]} */
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });
const stamp = (/** @type {string} */ clientId, /** @type {number} */ lamport, /** @type {any} */ op) =>
  ({ clientId, seq: 1, lamport, op });
/** @type {any} */ const takeOut = { op: 'place', section: 's1', frame: 'wide', id: 'txt', area: null };

/** Merges both orders on fresh sessions, checks they agree, and returns the first. @param {any[][]} traces */
function merge(traces) {
  const [ab, ba] = [traces, [...traces].reverse()].map((t) => {
    const session = createSession(draft(), schema());
    const report = session.mergeTraces(t, { baseRev: 'r0', ifRev: 'r0', rev: 'm' });
    assert.equal(report.ok, true, JSON.stringify(report));
    return { report, doc: session.getSnapshot().doc };
  });
  assert.equal(JSON.stringify(ba), JSON.stringify(ab), 'merge(A, B) and merge(B, A) agree');
  return ab;
}
const txtPlace = (/** @type {any} */ doc) => doc.sections[0].layout.frames.wide.places?.txt ?? null;

test('a take-out a later place replaces comes back as a take-out that applies and puts back no place', () => {
  const { report, doc } = merge([[stamp('a', 1, takeOut)],
    [stamp('b', 2, { op: 'place', section: 's1', frame: 'wide', id: 'txt', area: [6, 1, 9, 13] })]]);
  assert.equal(report.applied.length, 2);
  assert.deepEqual(txtPlace(doc), { area: [6, 1, 9, 13] });
  assert.equal(report.restores.length, 1);
  const [{ key, loser, restoreOp }] = report.restores;
  assert.equal(key, JSON.stringify(['place', 's1', 'wide', 'txt']));
  assert.equal(loser.clientId, 'a');
  assert.deepEqual(restoreOp, takeOut, 'the take-out is reported as an executable restore, not dropped');
  const copy = createSession(doc, schema());
  assert.deepEqual(copy.applyUserOp(restoreOp, { ifRev: 'm', rev: 'back' }), { ok: true });
  const back = copy.getSnapshot().doc;
  assert.equal(txtPlace(back), null, 'txt has no place again, as right after the take-out');
  assert.deepEqual(back.sections[0].layout.frames.wide.places.h1, { area: [1, 1, 3, 13] });
  assert.deepEqual(validateSection(back.sections[0]), []);
});

test('a take-out a later pin replaces comes back too, over the pin\'s own place for the block', () => {
  const places = { h1: { area: [1, 1, 3, 13] }, img: { area: [3, 1, 6, 13] }, txt: { area: [6, 1, 9, 13] } };
  const { report, doc } = merge([[stamp('a', 1, takeOut)],
    [stamp('b', 2, { op: 'pin-frame', section: 's1', frame: 'wide', pin: { by: 'b', reason: 'hold' }, places })]]);
  assert.deepEqual(txtPlace(doc), { area: [6, 1, 9, 13] });
  assert.deepEqual(report.restores.map((r) => r.restoreOp), [takeOut]);
  const copy = createSession(doc, schema());
  assert.deepEqual(copy.applyUserOp(takeOut, { ifRev: 'm', rev: 'back' }), { ok: true });
  assert.equal(txtPlace(copy.getSnapshot().doc), null);
});

test('a take-out whose frame is derived again, or whose block is gone, has a null restore: nothing to put back', () => {
  const unpin = { op: 'pin-frame', section: 's1', frame: 'wide', pin: null };
  const derived = merge([[stamp('a', 1, takeOut)], [stamp('b', 2, unpin)]]);
  assert.deepEqual(derived.report.restores.map((r) => r.restoreOp), [null]);
  assert.equal(txtPlace(derived.doc), null, 'the merged draft already holds what the take-out left');

  const place = { op: 'place', section: 's1', frame: 'wide', id: 'txt', area: [6, 1, 9, 13] };
  const gone = merge([[stamp('a', 1, takeOut)],
    [stamp('b', 2, place), { ...stamp('b', 3, { op: 'remove-block', section: 's1', id: 'txt' }), seq: 2 }]]);
  assert.equal(gone.report.rejected.length, 0, JSON.stringify(gone.report.rejected));
  assert.ok(!gone.doc.sections[0].blocks.some((/** @type {any} */ b) => b.id === 'txt'));
  assert.deepEqual(gone.report.restores.map((r) => r.restoreOp), [null]);
});
