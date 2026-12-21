import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { createSession } from './session.js';

/** @typedef {import('../history/trace-merge.js').StampedOp} StampedOp */
/** @typedef {ReturnType<typeof createSession>} Session */

/** @typedef {import('../model/types.js').Relation} Relation */
const A = /** @type {Relation} */ ({ rel: 'lead', block: 'h1' });
const B = /** @type {Relation} */ ({ rel: 'align', edge: 'top', blocks: ['img', 'txt'] });
/** @returns {Record<string, import('../model/types.js').Place>} */
const boxes = () => ({ h1: { area: [1, 1, 3, 9] }, img: { area: [3, 1, 6, 9] }, txt: { area: [6, 1, 8, 9] } });
/** @returns {Parameters<typeof createSession>[0]} */
const draft = () => ({
  _rev: 'r0', type: 'page', title: 'Two hands',
  sections: [{
    id: 's1', type: 'section',
    blocks: [{ id: 'h1', type: 'heading', heading: 'Hi' }, { id: 'img', type: 'image' }, { id: 'txt', type: 'text' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 12, ref: true, places: { h1: { area: [1, 1, 3, 13] } } }, compact: { cols: 8 } },
      relations: [A, B],
    },
  }],
});
/** @returns {Parameters<typeof createSession>[1]} */
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });
const compact = (/** @type {string} */ id, /** @type {number} */ row, more = {}) =>
  ({ op: 'place', section: 's1', frame: 'compact', id, area: [row, 1, row + 1, 9], ...more });
const pin = (/** @type {string} */ by) =>
  ({ op: 'pin-frame', section: 's1', frame: 'compact', pin: { by, reason: 'hold' }, places: boxes() });
const unpin = { op: 'pin-frame', section: 's1', frame: 'compact', pin: null };
const unrelate = (/** @type {number} */ index) => ({ op: 'unrelate', section: 's1', index });

/** Applies each op locally on a fresh session and returns its stamped trace. A client sends the derived boxes
 * only when the frame is derived in its own view. @param {string} name @param {any[]} ops */
function trace(name, ops, lamports = ops.map((_, k) => k + 1)) {
  const session = createSession(draft(), schema());
  return ops.map((sent, k) => {
    const frame = session.getSnapshot().doc.sections[0].layout.frames[sent.frame];
    const op = sent.op === 'place' && !frame?.places ? { ...sent, derived: boxes() } : sent;
    assert.equal(session.applyUserOp(op, { ifRev: session.getSnapshot().rev, rev: `${name}${k}` }).ok, true);
    return { clientId: name, seq: k + 1, lamport: lamports[k], op };
  });
}

/** Merges both ways and checks one valid draft; returns the merged session and the report. */
function merge(/** @type {StampedOp[]} */ ta, /** @type {StampedOp[]} */ tb) {
  const [left, right] = [createSession(draft(), schema()), createSession(draft(), schema())];
  const report = left.mergeTraces([ta, tb], { baseRev: 'r0', ifRev: 'r0', rev: 'm1' });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.deepEqual(right.mergeTraces([tb, ta], { baseRev: 'r0', ifRev: 'r0', rev: 'm1' }), report);
  assert.equal(JSON.stringify(left.getSnapshot().doc), JSON.stringify(right.getSnapshot().doc));
  assert.deepEqual(validateSection(left.getSnapshot().doc.sections[0]), []);
  return { session: left, report };
}

/** Runs every restore on its own copy of the merged draft: it applies and brings back the replaced write. */
function restoresApply(/** @type {Session} */ session, /** @type {any} */ report) {
  let ran = 0;
  for (const { restoreOp, loser } of report.restores) {
    if (!restoreOp) continue;
    const copy = createSession(session.getSnapshot().doc, schema());
    const result = copy.applyUserOp(restoreOp, { ifRev: 'm1', rev: 'back' });
    assert.deepEqual(result, { ok: true }, JSON.stringify(restoreOp));
    const frames = copy.getSnapshot().doc.sections[0].layout.frames;
    if (loser.op.op === 'place') assert.deepEqual(frames[loser.op.frame].places[loser.op.id].area, loser.op.area);
    if (loser.op.op === 'pin-frame') assert.deepEqual(frames[loser.op.frame].pin, loser.op.pin ?? undefined);
    ran += 1;
  }
  return ran;
}

test('a Compact restore after a merge brings back the replaced frame and its order in one step', () => {
  for (const compactOrder of /** @type {const} */ (['separate', 'article', null])) {
    const base = draft(), layout = base.sections[0].layout;
    layout.article = true;
    layout.compactOrder = 'separate';
    layout.frames.compact = { cols: 8, pin: pin('start').pin, places: boxes() };
    const session = createSession(base, schema());
    // A plain unpin produces 'article' even though its op does not contain the resulting choice.
    const a = compactOrder === 'article' ? unpin : { ...unpin, compactOrder };
    const b = { ...pin('b'), compactOrder: 'separate' };
    const report = session.mergeTraces([
      [{ clientId: 'a', seq: 1, lamport: 1, op: a }],
      [{ clientId: 'b', seq: 1, lamport: 2, op: b }],
    ], { baseRev: 'r0', ifRev: 'r0', rev: 'm' });
    assert.equal(report.ok, true, JSON.stringify(report));
    assert.deepEqual(report.rejected, []);
    assert.equal(report.restores.length, 1);
    const merged = session.getSnapshot().doc.sections[0];
    const { restoreOp } = report.restores[0];
    assert.ok(restoreOp);
    assert.equal(restoreOp.compactOrder, compactOrder);
    assert.ok(session.applyUserOp(restoreOp, { ifRev: 'm', rev: 'restored' }).ok);
    const restored = session.getSnapshot().doc.sections[0];
    assert.deepEqual(restored.layout.frames.compact, { cols: 8 });
    assert.equal(restored.layout.compactOrder, compactOrder ?? undefined);
    assert.equal(Object.hasOwn(restored.layout, 'compactOrder'), compactOrder !== null);
    assert.ok(session.undo({ ifRev: 'restored', rev: 'undo' }).ok);
    assert.deepEqual(session.getSnapshot().doc.sections[0], merged);
    assert.ok(session.redo({ ifRev: 'undo', rev: 'redo' }).ok);
    assert.deepEqual(session.getSnapshot().doc.sections[0], restored);
  }
});

test('a place replaced by an unpin comes back as a restore that pins the frame with its boxes again', () => {
  const ta = trace('a', [pin('a'), compact('h1', 2, { focal: [0.1, 0.9] })], [1, 2]);
  const tb = trace('b', [compact('img', 4), unpin], [1, 3]);
  const { session, report } = merge(ta, tb);
  assert.equal(Object.hasOwn(session.getSnapshot().doc.sections[0].layout.frames.compact, 'places'), false);
  assert.deepEqual(report.restores.map(({ loser }) => loser.clientId + loser.seq), ['a1', 'a2']);
  assert.equal(Object.hasOwn(ta[1].op, 'derived'), false, 'the replaced place was made on a pinned frame');
  assert.ok(report.restores[1].restoreOp.derived, 'the frame is derived again, so the restore carries its boxes');
  assert.equal(restoresApply(session, report), 2);
});

test('a place replaced by another client\'s place in a frame unpinned later still restores', () => {
  const ta = trace('a', [pin('a'), compact('h1', 2)], [1, 2]);
  const tb = trace('b', [compact('h1', 5), unpin], [3, 4]);
  const { session, report } = merge(ta, tb);
  assert.deepEqual(report.restores.map(({ loser }) => loser.clientId + loser.seq), ['a2', 'a1']);
  assert.equal(restoresApply(session, report), 2);
});

test('both clients unrelating index 0 remove that relation once and keep the next one', () => {
  for (const lamports of [[1], [2]]) {
    const { session, report } = merge(trace('a', [unrelate(0)], [1]), trace('b', [unrelate(0)], lamports));
    assert.deepEqual(session.getSnapshot().doc.sections[0].layout.relations, [B]);
    assert.equal(report.applied.length, 2);
    assert.deepEqual(report.rejected, []);
  }
});

test('one client unrelating A and the other unrelating B leaves no relation, in either stamp order', () => {
  for (const [la, lb] of [[1, 2], [2, 1], [1, 1]]) {
    const { session } = merge(trace('a', [unrelate(0)], [la]), trace('b', [unrelate(1)], [lb]));
    assert.deepEqual(session.getSnapshot().doc.sections[0].layout.relations, []);
  }
  const { session } = merge(trace('a', [unrelate(0), unrelate(0)]), trace('b', [unrelate(1)]));
  assert.deepEqual(session.getSnapshot().doc.sections[0].layout.relations, []);
});

test('an unrelate whose index named nothing in its own view is refused, not moved onto another relation', () => {
  const nothing = { clientId: 'b', seq: 1, lamport: 1, op: unrelate(2) };
  const { session, report } = merge(trace('a', [unrelate(0)], [2]), [nothing]);
  assert.deepEqual(session.getSnapshot().doc.sections[0].layout.relations, [B]);
  assert.deepEqual(report.rejected.map(({ code }) => code), ['index']);
});

/** @param {number} seed */
function random(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

test('every restore from random place, pin and unpin traces applies to the merged draft', () => {
  const rnd = random(625);
  let ran = 0;
  for (let run = 0; run < 150; run += 1) {
    const ops = (/** @type {string} */ by) => Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => {
      const id = ['h1', 'img', 'txt'][Math.floor(rnd() * 3)], row = 1 + Math.floor(rnd() * 6);
      const frame = rnd() < 0.5 ? 'wide' : 'compact';
      return [
        () => ({ ...compact(id, row), frame, ...(frame === 'wide' && { area: [row, 1, row + 1, 13] }) }),
        () => pin(by),
        () => unpin,
        () => ({ op: 'set-section-variant', section: 's1', variant: rnd() < 0.5 ? 'inset' : 'wide' }),
      ][Math.floor(rnd() * 4)]();
    });
    const lamports = (/** @type {any[]} */ list) => list.map((_, k) => k + 1 + Math.floor(rnd() * 2));
    const [oa, ob] = [ops('a'), ops('b')];
    const { session, report } = merge(trace('a', oa, lamports(oa)), trace('b', ob, lamports(ob)));
    assert.ok(report.restores.every(({ restoreOp }) => restoreOp), 'no block is removed, so every restore applies');
    ran += restoresApply(session, report);
  }
  assert.ok(ran > 100, `only ${ran} restores ran`);
});
