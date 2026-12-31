import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { createSession } from './session.js';

/** @typedef {import('../history/trace-merge.js').StampedOp} StampedOp */
/** @typedef {ReturnType<typeof createSession>} Session */

const boxes = () => ({ h1: { area: [1, 1, 3, 9] }, img: { area: [3, 1, 6, 9] }, txt: { area: [6, 1, 8, 9] } });
/** @returns {Parameters<typeof createSession>[0]} */
const draft = () => ({
  _rev: 'r0', type: 'page', title: 'Two hands',
  sections: [{
    id: 's1', type: 'section',
    blocks: [{ id: 'h1', type: 'heading', heading: 'Hi' }, { id: 'img', type: 'image' }, { id: 'txt', type: 'text' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 12, ref: true, places: { h1: { area: [1, 1, 3, 13] },
          img: { area: [3, 1, 6, 13], focal: [0.5, 0.5] }, txt: { area: [6, 1, 8, 13] } } },
        compact: { cols: 8 },
      },
      relations: [{ rel: 'lead', block: 'h1' }],
    },
  }],
});
/** @returns {Parameters<typeof createSession>[1]} */
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });

/** @param {string} id @param {number[]} area @param {object} [more] */
const place = (id, area, more = {}) => ({ op: 'place', section: 's1', frame: 'wide', id, area, ...more });
const pin = (/** @type {string} */ by) =>
  ({ op: 'pin-frame', section: 's1', frame: 'compact', pin: { by, reason: 'hold' }, places: boxes() });
const unpin = () => ({ op: 'pin-frame', section: 's1', frame: 'compact', pin: null });

/** One client: a session, its stamps and the ops it accepted locally since `baseRev`. */
function client(/** @type {string} */ name, session = createSession(draft(), schema())) {
  let seq = 0, lamport = 0, n = 0;
  /** @type {StampedOp[]} */ let trace = [];
  const rev = () => session.getSnapshot().rev;
  return {
    session, trace: () => trace, rev,
    /** @param {any} op @param {number} [at] */
    edit(op, at) {
      lamport = Math.max(lamport + 1, at ?? 0);
      const result = session.applyUserOp(op, { ifRev: rev(), rev: `${name}${(n += 1)}` });
      if (result.ok) trace.push({ clientId: name, seq: (seq += 1), lamport, op });
      return result;
    },
    /** @param {StampedOp[]} theirs @param {string} baseRev @param {string} mergeRev */
    merge(theirs, baseRev, mergeRev) {
      const result = session.mergeTraces([trace, theirs], { baseRev, ifRev: rev(), rev: mergeRev });
      if (result.ok) {
        lamport = Math.max(lamport, ...theirs.map((s) => s.lamport));
        trace = [];
      }
      return result;
    },
  };
}

const docBytes = (/** @type {Session} */ session) => JSON.stringify(session.getSnapshot().doc);

/** Both clients merge each other's trace; asserts they store the same valid draft and the same report. */
function exchange(a, b, baseRev, mergeRev) {
  const [ta, tb] = [a.trace(), b.trace()];
  const left = a.merge(tb, baseRev, mergeRev);
  const right = b.merge(ta, baseRev, mergeRev);
  assert.equal(left.ok, true, JSON.stringify(left));
  assert.deepEqual(right, left);
  assert.equal(docBytes(a.session), docBytes(b.session));
  for (const section of a.session.getSnapshot().doc.sections) assert.deepEqual(validateSection(section), []);
  return left;
}

test('two clients that edit apart converge to one draft holding both edits', () => {
  const a = client('a'), b = client('b');
  a.edit(place('h1', [1, 1, 2, 13]));
  b.edit(place('img', [3, 1, 6, 7], { focal: [0.2, 0.8] }));
  b.edit(pin('b'));
  const report = exchange(a, b, 'r0', 'm1');
  assert.deepEqual(report.rejected, []);
  assert.deepEqual(report.restores, []);
  const { wide, compact } = a.session.getSnapshot().doc.sections[0].layout.frames;
  assert.deepEqual(wide.places.h1, { area: [1, 1, 2, 13] });
  assert.deepEqual(wide.places.img, { area: [3, 1, 6, 7], focal: [0.2, 0.8] });
  assert.deepEqual(compact.pin, { by: 'b', reason: 'hold' });
  assert.deepEqual(a.session.getSnapshot().undo[0], { prevRev: 'a1', rev: 'm1', actor: 'person', label: 'Merge' });
});

test('concurrent moves and focal edits of one block: the later stamp wins and the other is a restore', () => {
  const a = client('a'), b = client('b');
  a.edit(place('img', [3, 1, 6, 7], { focal: [0, 0] }), 1);
  b.edit(place('img', [3, 7, 6, 13], { focal: [1, 1] }), 1);
  const report = exchange(a, b, 'r0', 'm1');
  const img = a.session.getSnapshot().doc.sections[0].layout.frames.wide.places.img;
  assert.deepEqual(img, { area: [3, 7, 6, 13], focal: [1, 1] });
  assert.equal(report.restores.length, 1);
  assert.deepEqual(report.restores[0].restoreOp.area, [3, 1, 6, 7]);
  const restored = a.session.applyUserOp(report.restores[0].restoreOp, { ifRev: 'm1', rev: 'back' });
  assert.deepEqual(restored, { ok: true });
});

test('a resize and a remove of the same block never store a place without its block', () => {
  for (const [resizeAt, removeAt] of [[1, 2], [2, 1], [1, 1]]) {
    const a = client('a'), b = client('b');
    assert.equal(a.edit(place('img', [3, 1, 9, 13]), resizeAt).ok, true);
    assert.equal(b.edit({ op: 'remove-block', section: 's1', id: 'img' }, removeAt).ok, true);
    const report = exchange(a, b, 'r0', 'm1');
    const section = a.session.getSnapshot().doc.sections[0];
    assert.equal(section.blocks.some(({ id }) => id === 'img'), false, 'the remove lands');
    assert.equal(Object.hasOwn(section.layout.frames.wide.places, 'img'), false);
    assert.equal(report.applied.length + report.rejected.length, 2);
  }
});

test('concurrent pin and unpin of a frame converge, and a place on the frame it unpinned is refused', () => {
  const a = client('a'), b = client('b');
  a.edit(pin('a'), 1);
  a.edit({ op: 'place', section: 's1', frame: 'compact', id: 'h1', area: [1, 1, 2, 9] }, 2);
  b.edit(pin('b'), 1);
  b.edit(unpin(), 3);
  const report = exchange(a, b, 'r0', 'm1');
  assert.equal(Object.hasOwn(a.session.getSnapshot().doc.sections[0].layout.frames.compact, 'places'), false);
  assert.deepEqual(report.rejected, []);
  assert.deepEqual(report.restores.map(({ loser }) => loser.clientId + loser.seq), ['a1', 'a2']);
});

test('ops that would break the draft are refused and reported, and the merge stores the rest', () => {
  const a = client('a'), b = client('b');
  a.edit(place('h1', [1, 1, 2, 13]));
  b.edit({ op: 'unrelate', section: 's1', index: 0 });
  const bad = [
    place('h1', [1, 1, 2, 14]), place('img', [1, 1, 2, 13], { focal: [2, 0] }), place('ghost', [1, 1, 2, 2]),
    { op: 'place', section: 's1', frame: '__proto__', id: 'h1', area: [1, 1, 2, 2], derived: {} },
    { op: 'relate', section: 's1', relation: { rel: 'lead', block: 'ghost' } },
    { op: 'remove-block', section: 's1', id: 'h1' },
  ].map((op, k) => ({ clientId: 'b', seq: 10 + k, lamport: 10 + k, op }));
  const tb = [...b.trace(), ...bad];
  const left = a.merge(tb, 'r0', 'm1');
  assert.equal(left.ok, true);
  assert.equal(left.rejected.length, 5);
  const doc = a.session.getSnapshot().doc;
  assert.deepEqual(validateSection(doc.sections[0]), []);
  assert.deepEqual(doc.sections[0].layout.relations, []);
  assert.equal(doc.sections[0].blocks.some(({ id }) => id === 'h1'), false, 'h1 goes once its lead relation is gone');
  assert.equal(Object.hasOwn(Object.prototype, 'places'), false);
});

test('ops that arrive in parts end in the same bytes as all at once', () => {
  const a = client('a'), b = client('b');
  a.edit(place('h1', [1, 1, 2, 13]), 1);
  b.edit(place('h1', [1, 1, 2, 7]), 1);
  b.edit({ op: 'remove-block', section: 's1', id: 'txt' }, 2);
  const [mine, theirs] = [a.trace(), b.trace()];
  const write = (/** @type {string} */ ifRev, /** @type {string} */ rev) => ({ baseRev: 'r0', ifRev, rev });
  assert.equal(a.session.mergeTraces([mine, theirs.slice(1)], write('a1', 'p1')).ok, true);
  assert.equal(a.session.mergeTraces([theirs, mine], write('p1', 'm1')).ok, true);
  assert.equal(b.session.mergeTraces([mine, theirs], write('b2', 'm1')).ok, true);
  assert.equal(docBytes(a.session), docBytes(b.session));
});

test('a refused merge stores nothing: bad stamps, stale revisions and an unknown base', () => {
  const a = client('a');
  a.edit(place('h1', [1, 1, 2, 13]));
  const before = docBytes(a.session);
  const write = { baseRev: 'r0', ifRev: 'a1', rev: 'm1' };
  const stampWithGetter = { clientId: 'b', seq: 1, op: place('h1', [1, 1, 2, 2]) };
  const lamport = { get: () => 1, enumerable: true };
  const getter = /** @type {any} */ (Object.defineProperty(stampWithGetter, 'lamport', lamport));
  assert.deepEqual(a.session.mergeTraces([[getter]], write), { ok: false, reason: 'invalid-trace', code: 'trace',
    findings: [] });
  assert.deepEqual(a.session.mergeTraces([[], [null]], write).reason, 'invalid-trace');
  assert.deepEqual(a.session.mergeTraces([], { ...write, ifRev: 'r0' }), { ok: false, reason: 'stale-revision' });
  assert.deepEqual(a.session.mergeTraces([], { ...write, baseRev: 'nope' }), { ok: false, reason: 'unknown-base' });
  assert.equal(docBytes(a.session), before);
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

/** A random arrangement op; about a third would break the draft. */
function randomOp(/** @type {() => number} */ rnd, /** @type {string} */ name, /** @type {number} */ n) {
  const pick = (/** @type {any[]} */ list) => list[Math.floor(rnd() * list.length)];
  const id = pick(['h1', 'img', 'txt', `${name}${n - 1}`]);
  const row = 1 + Math.floor(rnd() * 8), col = 1 + Math.floor(rnd() * 12);
  const area = [row, col, row + 1 + Math.floor(rnd() * 3), Math.min(14, col + 1 + Math.floor(rnd() * 6))];
  return pick([
    () => place(id, area),
    () => place(id, area, { focal: [pick([0, 0.5, 1, 1.5]), 0.5], z: pick([1, 2, null]) }),
    () => ({ op: 'place', section: 's1', frame: 'compact', id, area: [row, 1, row + 1, 9], derived: boxes() }),
    () => pin(name), unpin,
    () => ({ op: 'remove-block', section: 's1', id }),
    () => ({ op: 'insert-after', section: 's1', afterId: id, block: { id: `${name}${n}`, type: 'text' } }),
    () => ({ op: 'relate', section: 's1', relation: { rel: 'align', edge: 'top', blocks: [id, 'txt'] } }),
    () => ({ op: 'unrelate', section: 's1', index: Math.floor(rnd() * 2) }),
    () => ({ op: 'set-section-variant', section: 's1', variant: pick(['wide', 'inset', null]) }),
  ])();
}

test('random two-client traces over several rounds converge to byte-identical valid drafts', () => {
  const rnd = random(20261216);
  let merges = 0, refused = 0;
  for (let run = 0; run < 60; run += 1) {
    const a = client('a'), b = client('b');
    let base = 'r0';
    for (let round = 1; round <= 3; round += 1) {
      const baseDoc = a.session.getSnapshot().doc;
      for (let k = 0; k < 2 + Math.floor(rnd() * 5); k += 1) {
        const who = rnd() < 0.5 ? a : b;
        who.edit(randomOp(rnd, who === a ? `a${run}r${round}x` : `b${run}r${round}x`, k), Math.floor(rnd() * 4));
      }
      // A third replica that gets every op at once, in a shuffled order, stores the same bytes.
      const all = [...a.trace(), ...b.trace()].sort(() => rnd() - 0.5);
      const third = createSession(baseDoc, schema());
      const mergeRev = `m${run}.${round}`;
      const report = exchange(a, b, base, mergeRev);
      assert.equal(third.mergeTraces([all], { baseRev: baseDoc._rev, ifRev: baseDoc._rev, rev: mergeRev }).ok, true);
      assert.equal(docBytes(third), docBytes(a.session));
      base = mergeRev;
      merges += 1;
      refused += report.rejected.length;
    }
  }
  assert.equal(merges, 180);
  assert.ok(refused > 0, 'the random traces include conflicts the merge has to refuse');
});
