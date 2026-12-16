import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareStamps, sortKeys } from '../history/trace-merge.js';
import { validateSection } from '../model/place.js';
import { createSession } from './session.js';

/** @typedef {import('../history/trace-merge.js').StampedOp} StampedOp */

const boxes = (/** @type {number} */ k = 0) =>
  ({ h1: { area: [1, 1, 3, 9] }, img: { area: [3, 1 + k, 6, 9] }, txt: { area: [6, 1, 8, 9] } });
/** @returns {Parameters<typeof createSession>[0]} */
const draft = () => ({
  _rev: 'r0', type: 'page', title: 'Two hands',
  sections: [{
    id: 's1', type: 'section',
    blocks: [{ id: 'h1', type: 'heading', heading: 'Hi' }, { id: 'img', type: 'image' }, { id: 'txt', type: 'text' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 12, ref: true, places: { h1: { area: [1, 1, 3, 13] }, img: { area: [3, 1, 6, 13] },
          txt: { area: [6, 1, 8, 13] } } },
        compact: { cols: 8 },
      },
      relations: [{ rel: 'lead', block: 'h1' }, { rel: 'align', edge: 'left', blocks: ['h1', 'img'] }],
    },
  }],
});
/** @returns {Parameters<typeof createSession>[1]} */
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });

/** @param {string} edge @param {string[]} blocks */
const align = (edge, blocks = ['h1', 'txt']) => ({ rel: 'align', edge, blocks });
/** @param {object} relation @param {number} [at] */
const relate = (relation, at) => ({ op: 'relate', section: 's1', relation, ...(at !== undefined && { at }) });
const unrelate = (/** @type {number} */ index) => ({ op: 'unrelate', section: 's1', index });
/** @param {string} by @param {object} [more] */
const pin = (by, more = { places: boxes() }) =>
  ({ op: 'pin-frame', section: 's1', frame: 'compact', pin: { by, reason: 'hold' }, ...more });
const unpin = () => ({ op: 'pin-frame', section: 's1', frame: 'compact', pin: null });
/** @param {string} id @param {number[]} area */
const placeCompact = (id, area) => ({ op: 'place', section: 's1', frame: 'compact', id, area, derived: boxes() });

/** A trace of ops each client accepted on its own copy of the draft, stamped at the given lamports.
 * @param {string} clientId @param {[number, object][]} ops @returns {StampedOp[]} */
function trace(clientId, ops) {
  const session = createSession(draft(), schema());
  return ops.map(([lamport, op], k) => {
    const { rev } = session.getSnapshot();
    assert.deepEqual(session.applyUserOp(op, { ifRev: rev, rev: `${clientId}${k}` }), { ok: true }, clientId);
    return { clientId, seq: k + 1, lamport, op };
  });
}

/** @param {StampedOp[][]} traces */
function merge(traces) {
  const session = createSession(draft(), schema());
  const report = session.mergeTraces(traces, { baseRev: 'r0', ifRev: 'r0', rev: 'm' });
  assert.equal(report.ok, true, JSON.stringify(report));
  return { session, report, doc: session.getSnapshot().doc };
}

/** Merges both ways round, asserts the same bytes, and returns the relations in short form. @param {StampedOp[][]} t */
function relations(...t) {
  const ab = merge(t), ba = merge(t.toReversed());
  assert.equal(JSON.stringify([ab.doc, ab.report]), JSON.stringify([ba.doc, ba.report]));
  assert.deepEqual(validateSection(ab.doc.sections[0]), []);
  return { report: ab.report,
    list: ab.doc.sections[0].layout.relations.map((r) => r.rel === 'lead' ? 'lead' : r.edge) };
}

test('relate at a place: a client\'s own order and neighbour survive the other client\'s relate', () => {
  const a = trace('a', [[1, relate(align('top'), 0)], [2, relate(align('right'), 1)]]);
  const b = trace('b', [[1, relate(align('bottom', ['img', 'txt']), 0)]]);
  // b's relate runs between a's two; a's second still lands after its first, as in a's own view.
  assert.deepEqual(relations(a, b).list, ['bottom', 'top', 'right', 'lead', 'left']);
  const both = trace('b', [[1, relate(align('bottom', ['img', 'txt']), 1)]]);
  assert.deepEqual(relations(trace('a', [[1, relate(align('top'), 1)]]), both).list,
    ['lead', 'bottom', 'top', 'left']);
});

test('relate at a place after another client\'s unrelate: never out of range, still next to its neighbour', () => {
  const gone = trace('b', [[1, unrelate(0)]]);
  const atEnd = relations(trace('a', [[2, relate(align('top'), 2)]]), gone);
  assert.deepEqual(atEnd.report.rejected, [], 'the end of a\'s list is a place in the merged one');
  assert.deepEqual(atEnd.list, ['left', 'top']);
  // a put top before left, after the lead b took out: it stays before left.
  assert.deepEqual(relations(trace('a', [[2, relate(align('top'), 1)]]), gone).list, ['top', 'left']);
  // Every relation before it is gone: it goes first.
  const both = trace('b', [[1, unrelate(1)], [2, unrelate(0)]]);
  assert.deepEqual(relations(trace('a', [[3, relate(align('top'), 2)]]), both).list, ['top']);
});

test('equal relations keep their own identity, and a place its own view never had is refused', () => {
  const lead = { rel: 'lead', block: 'h1' };
  const a = trace('a', [[1, relate(lead, 1)], [3, relate(align('top'), 2)]]);
  // b takes out the first lead; a's top was after the second, now the only one.
  assert.deepEqual(relations(a, trace('b', [[2, unrelate(0)]])).list, ['lead', 'top', 'left']);
  // b adds an equal lead first; a's right still follows the lead a saw.
  const order = trace('a', [[1, relate(align('top'), 0)], [3, relate(align('right'), 2)]]);
  assert.deepEqual(relations(order, trace('b', [[2, relate(lead, 0)]])).list,
    ['lead', 'top', 'lead', 'right', 'left']);
  const forged = { clientId: 'b', seq: 1, lamport: 1, op: relate(align('top'), 3) };
  const { report } = relations([forged]);
  assert.deepEqual(report.rejected.map(({ code }) => code), ['index']);
});

const key = (/** @type {unknown} */ relation) => JSON.stringify(sortKeys(relation));
/** @param {() => number} rnd @param {any[]} list */
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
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

test('random relates at places: both orders converge, none is refused, each client keeps its own order', () => {
  const rnd = random(1216);
  const pool = ['top', 'bottom', 'left', 'right'].flatMap((edge) =>
    [['h1', 'txt'], ['txt', 'h1'], ['img', 'txt'], ['txt', 'img'], ['h1', 'img', 'txt']].map((b) => align(edge, b)));
  for (let run = 0; run < 40; run += 1) {
    const fresh = pool.toSorted(() => rnd() - 0.5);
    /** @type {Record<string, StampedOp[]>} */ const traces = {};
    /** @type {Record<string, string[]>} */ const own = {};
    for (const name of ['a', 'b']) {
      const session = createSession(draft(), schema());
      traces[name] = [];
      for (let k = 0, lamport = 0; k < 1 + Math.floor(rnd() * 5); k += 1) {
        const { doc, rev } = session.getSnapshot();
        const size = doc.sections[0].layout.relations.length;
        const op = /** @type {any} */ (rnd() < 0.25 && size ? unrelate(Math.floor(rnd() * size))
          : relate(fresh.pop(), Math.floor(rnd() * (size + 1))));
        assert.deepEqual(session.applyUserOp(op, { ifRev: rev, rev: `${name}${k}` }), { ok: true });
        traces[name].push({ clientId: name, seq: k + 1, lamport: (lamport += 1 + Math.floor(rnd() * 3)), op });
      }
      const mine = new Set(traces[name].filter(({ op }) => op.op === 'relate').map(({ op }) => key(op.relation)));
      own[name] = session.getSnapshot().doc.sections[0].layout.relations.map(key).filter((k) => mine.has(k));
    }
    const ab = merge([traces.a, traces.b]), ba = merge([traces.b, traces.a]);
    assert.equal(JSON.stringify([ab.doc, ab.report]), JSON.stringify([ba.doc, ba.report]));
    assert.deepEqual(ab.report.rejected.filter(({ stamped }) => stamped.op.op === 'relate'), []);
    const merged = ab.doc.sections[0].layout.relations.map(key);
    for (const name of ['a', 'b']) assert.deepEqual(merged.filter((k) => own[name].includes(k)), own[name]);
  }
});

/** The draft right after `loser` ran in the merge: the merge of every op stamped up to it. */
const afterLoser = (/** @type {StampedOp[]} */ all, /** @type {StampedOp} */ loser) =>
  merge([all.filter((s) => compareStamps(s, loser) <= 0)]).doc;

/** Applies each restore to the merged draft and checks it puts back exactly what the replaced op wrote.
 * @param {StampedOp[]} a @param {StampedOp[]} b */
function checkRestores(a, b) {
  const { session, report, doc } = merge([a, b]);
  assert.equal(JSON.stringify(merge([b, a]).doc), JSON.stringify(doc));
  const present = new Set(doc.sections[0].blocks.map(({ id }) => id));
  for (const { key, loser, restoreOp } of report.restores) {
    const [kind, , frame, id] = JSON.parse(key);
    assert.ok(restoreOp, `${key}: no block went, so the restore applies`);
    const rev = session.getSnapshot().rev;
    assert.deepEqual(session.applyUserOp(restoreOp, { ifRev: rev, rev: `${rev}+` }), { ok: true }, key);
    const read = (/** @type {any} */ d) => {
      const f = d.sections[0].layout.frames[frame];
      if (kind === 'place') return f.places?.[id];
      const places = f.places && Object.fromEntries(Object.entries(f.places).filter(([k]) => present.has(k)));
      return { pin: f.pin ?? null, places: places ?? null };
    };
    const now = session.getSnapshot().doc;
    assert.deepEqual(validateSection(now.sections[0]), []);
    assert.deepEqual(read(now), read(afterLoser([...a, ...b], loser)), key);
    assert.deepEqual(session.undo({ ifRev: now._rev, rev: `${now._rev}-` }), { ok: true });
  }
  return report;
}

test('pin, unpin and re-pin races: every restore applies and puts back the frame as it stood', () => {
  const a = trace('a', [[1, pin('a')], [3, unpin()], [5, pin('a', { places: boxes(2) })]]);
  const b = trace('b', [[2, placeCompact('img', [3, 2, 6, 9])], [4, pin('b', { places: boxes(1) })], [6, unpin()]]);
  const report = checkRestores(a, b);
  assert.deepEqual(report.rejected, []);
  // a1 gave way to a's own unpin, so only writes the other client replaced come back.
  assert.deepEqual(report.restores.map(({ loser }) => loser.clientId + loser.seq), ['b1', 'a2', 'b2', 'a3']);
  const reverse = checkRestores(trace('a', [[2, unpin()], [4, pin('a')]]),
    trace('b', [[1, pin('b')], [3, placeCompact('txt', [6, 2, 8, 9])], [5, unpin()], [6, pin('b')]]));
  assert.deepEqual(reverse.restores.map(({ loser }) => loser.clientId + loser.seq), ['b1', 'a1', 'b2', 'a2']);
});

test('pin null with places keeps the frame pinned, so a place over it replaces nothing', () => {
  const keep = trace('a', [[1, { ...unpin(), places: boxes() }]]);
  assert.deepEqual(checkRestores(keep, trace('b', [[2, placeCompact('img', [3, 2, 6, 9])]])).restores, []);
  const { restores } = checkRestores(keep, trace('b', [[2, pin('b', { places: boxes(1) })]]));
  assert.deepEqual(restores.map(({ restoreOp }) => restoreOp?.places), [boxes()]);
});

test('random pin, unpin and place races: every restore applies and is exact', () => {
  const rnd = random(61216);
  let restores = 0;
  for (let run = 0; run < 40; run += 1) {
    const [a, b] = ['a', 'b'].map((name) => {
      const ops = [];
      for (let k = 0, lamport = 0; k < 2 + Math.floor(rnd() * 4); k += 1) {
        lamport += 1 + Math.floor(rnd() * 2);
        const row = 1 + Math.floor(rnd() * 5), col = 1 + Math.floor(rnd() * 6);
        ops.push([lamport, pick(rnd, [
          () => pin(name, { places: boxes(Math.floor(rnd() * 3)) }), () => pin(name, {}), unpin,
          () => placeCompact(pick(rnd, ['h1', 'img', 'txt']), [row, col, row + 1, col + 2]),
        ])()]);
      }
      const session = createSession(draft(), schema());
      return /** @type {[number, object][]} */ (ops).filter(([, op], k) =>
        session.applyUserOp(op, { ifRev: session.getSnapshot().rev, rev: `${name}${k}` }).ok);
    }).map((ops, k) => trace(k ? 'b' : 'a', ops));
    restores += checkRestores(a, b).restores.length;
  }
  assert.ok(restores > 40, `the races replace writes (${restores} restores)`);
});
