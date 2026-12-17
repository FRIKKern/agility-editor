// M6.1 "Two-client traces converge" and M6.2 "No merge stores an invalid document", judged from outside src/.
// Two clients each edit their own session from one base draft and send their accepted ops as a stamped trace. A fixed-
// seed race suite (no Math.random, no clock) builds hundreds of such pairs over every arrangement verb (place, pin,
// unpin, pin null with places, variant, relate at the end and at a place, duplicate relations, unrelate, insert,
// remove) plus prototype-named ids, and for every pair checks:
//   M6.1  merge(A, B) and merge(B, A) store the same bytes and report the same applied, rejected and restore lists;
//         so do one shuffled trace and a trace with every op sent twice (retries).
//   M6.2  the merged draft passes a fresh session's full draft check and validateSection; so does the draft after
//         each reported restore, which must apply whenever its block is still there and put back what it replaced.
// Every count has a floor, so a suite that runs nothing, or a generator that stops making a verb, fails (Z8).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession } from '../src/core/session.js';
import { compareStamps, sortKeys } from '../src/history/trace-merge.js';
import { validateSection } from '../src/model/place.js';
import { KINDS, PROTO, base, clientTrace, frameIn, random, schema, sectionOf, shuffle } from './lib/m6-races.mjs';

/** @typedef {import('../src/history/trace-merge.js').StampedOp} StampedOp */
/** @typedef {Record<string, any>} Op */

const SEED = 0x6d61;
const PAIRS = 400;

/** Merges on a fresh session from the base. @param {StampedOp[][]} traces */
function merge(traces) {
  const session = createSession(base(), schema());
  const report = session.mergeTraces(traces, { baseRev: 'r0', ifRev: 'r0', rev: 'm' });
  assert.equal(report.ok, true, `the merge is taken: ${JSON.stringify(report)}`);
  return { session, report, doc: session.getSnapshot().doc };
}

/** M6.2: a stored draft holds every seam 1 rule and the session's whole-draft check.
 * @param {any} doc @param {string} at */
function assertValid(doc, at) {
  for (const section of doc.sections) assert.deepEqual(validateSection(section), [], `${at}: ${section.id}`);
  for (const section of doc.sections) {
    const ids = section.blocks.map((/** @type {any} */ b) => b.id);
    assert.equal(new Set(ids).size, ids.length, `${at}: block ids are unique`);
    for (const id of ids) assert.ok(!PROTO.includes(id), `${at}: no prototype-named block`);
  }
  // A new session runs the draft check the session itself stores under: it throws on any invalid draft.
  assert.doesNotThrow(() => createSession(doc, schema()), `${at}: a session opens the stored draft`);
}

/** What a replaced write wrote, read from a draft, for the blocks that `present` still holds.
 * @param {any} doc @param {string} key @param {Set<string>} present */
function readTarget(doc, key, present) {
  const [kind, s, frame, id] = JSON.parse(key);
  const section = sectionOf(doc, s);
  if (kind === 'variant') return section.variant ?? null;
  const f = frameIn(section, frame);
  if (kind === 'place') return f?.places?.[id] ?? null;
  const places = f?.places && Object.fromEntries(Object.entries(f.places).filter(([k]) => present.has(k)));
  return { pin: f?.pin ?? null, places: places ?? null };
}

/** Every block id a stamped op needs to still exist for its write to come back. @param {Op} op */
const blocksOf = (op) => op.op === 'place' ? [op.id] : [];

/** Checks one pair of traces: convergence both ways, then validity of the merge and of every restore.
 * @param {StampedOp[]} a @param {StampedOp[]} b @param {() => number} rnd @param {Record<string, number>} seen */
function judgePair(a, b, rnd, seen) {
  const ab = merge([a, b]), ba = merge([b, a]);
  // M6.1: the same bytes, the same canonical draft, the same applied, rejected and restore lists.
  const bytes = JSON.stringify([ab.doc, ab.report]);
  assert.equal(JSON.stringify([ba.doc, ba.report]), bytes, 'merge(A, B) and merge(B, A) store the same bytes');
  assert.equal(JSON.stringify(sortKeys(ba.doc)), JSON.stringify(sortKeys(ab.doc)));
  // The merge depends only on the set of stamped ops: one shuffled trace, and every op sent twice, agree too.
  const one = merge([shuffle(rnd, [...a, ...b])]);
  assert.equal(JSON.stringify([one.doc, one.report]), bytes, 'one shuffled trace converges');
  const retried = merge([b, a, shuffle(rnd, a), b]);
  assert.equal(JSON.stringify([retried.doc, retried.report]), bytes, 'every op sent twice converges');

  // M6.2: the stored draft is valid, and nothing refused or prototype-named got in.
  assertValid(ab.doc, 'merged');
  const { applied, rejected, restores } = ab.report;
  assert.equal(applied.length + rejected.length, a.length + b.length, 'every op is applied or rejected');
  for (const { op } of [...a, ...b]) {
    const proto = PROTO.some((name) => [op.section, op.frame, op.id, op.afterId, op.block?.id, op.relation?.block]
      .includes(name));
    if (proto) assert.ok(rejected.some(({ stamped }) => JSON.stringify(stamped.op) === JSON.stringify(sortKeys(op))),
      `a prototype-named op is refused: ${JSON.stringify(op)}`);
  }
  seen.applied += applied.length;
  seen.rejected += rejected.length;
  seen.ties += [...a].filter((x) => b.some((y) => y.lamport === x.lamport)).length;

  const all = [...a, ...b];
  for (const restore of restores) {
    const { key, loser, restoreOp } = restore;
    const present = new Set(sectionOf(ab.doc, loser.op.section).blocks.map((/** @type {any} */ x) => x.id));
    seen.restores += 1;
    const takeOut = loser.op.op === 'place' && loser.op.area === null;
    if (!restoreOp) {
      // Only a write whose block a later op took away comes back empty, or a take-out whose block has no place left in
      // the merged frame (it is unplaced, or the frame is derived again): the merged draft already holds what it left.
      const gone = blocksOf(loser.op).some((id) => !present.has(id));
      const unplaced = takeOut && !frameIn(sectionOf(ab.doc, loser.op.section), loser.op.frame)?.places?.[loser.op.id];
      assert.ok(gone || unplaced, `${key}: a restore for a block still placed is written`);
      if (gone) seen.gone += 1;
      else seen.takeOuts += 1;
      continue;
    }
    // A take-out comes back as a take-out: it writes area null for its block and nothing else.
    if (takeOut) assert.deepEqual(restoreOp, { ...loser.op, area: null }, `${key}: a take-out comes back as one`);
    const copy = createSession(ab.doc, schema());
    assert.deepEqual(copy.applyUserOp(restoreOp, { ifRev: 'm', rev: 'back' }), { ok: true }, `${key} applies`);
    const back = copy.getSnapshot().doc;
    assertValid(back, `restore ${key}`);
    // It puts back what the replaced write left, as the merge stood right after it.
    const then = merge([all.filter((s) => compareStamps(s, loser) <= 0)]).doc;
    assert.deepEqual(readTarget(back, key, present), readTarget(then, key, present), `${key} is put back exactly`);
    seen.restored += 1;
    if (loser.op.op === 'pin-frame' && loser.op.pin === null) seen.unpinRestores += 1;
    if (loser.op.op === 'place' && restoreOp.derived) seen.derivedRestores += 1;
    if (takeOut) seen.takeOutRestores += 1;
  }
}

test('M6.1 and M6.2: fixed-seed two-client races converge both ways and store only valid drafts', () => {
  const rnd = random(SEED);
  /** @type {Record<string, number>} */ const tally = {};
  const seen = { pairs: 0, applied: 0, rejected: 0, ties: 0, restores: 0, restored: 0, gone: 0, takeOuts: 0,
    unpinRestores: 0, derivedRestores: 0, takeOutRestores: 0 };
  for (let run = 0; run < PAIRS; run += 1) {
    const a = clientTrace(rnd, 'a', tally), b = clientTrace(rnd, 'b', tally);
    judgePair(a, b, rnd, seen);
    seen.pairs += 1;
  }
  console.log(`m6 races: ${JSON.stringify({ ...seen, ops: tally })}`);
  // Floors (Z8): the suite ran every pair, every kind of op, ties, refusals and restores of each sort.
  assert.equal(seen.pairs, PAIRS);
  for (const kind of [...new Set(KINDS), 'proto']) assert.ok((tally[kind] ?? 0) >= 20, `${kind}: ${tally[kind]} ops`);
  assert.ok(seen.applied >= 1000, `applied ${seen.applied}`);
  assert.ok(seen.rejected >= 100, `rejected ${seen.rejected}`);
  assert.ok(seen.ties >= 100, `lamport ties ${seen.ties}`);
  assert.ok(seen.restored >= 150, `restores applied ${seen.restored}`);
  assert.ok(seen.unpinRestores >= 10, `unpin restores ${seen.unpinRestores}`);
  assert.ok(seen.derivedRestores >= 10, `place restores that pin a derived frame ${seen.derivedRestores}`);
  assert.ok(seen.takeOutRestores >= 3, `take-out restores applied ${seen.takeOutRestores}`);
});

test('M6.2: a trace holding an own __proto__ key is refused whole in either order, and nothing is stored', () => {
  const good = { clientId: 'a', seq: 1, lamport: 1, op: { op: 'set-section-variant', section: 's1', variant: 'wide' } };
  const bad = JSON.parse('{"clientId":"b","seq":1,"lamport":1,"op":{"op":"place","section":"s1","frame":"wide",'
    + '"id":"h1","area":[1,1,2,3],"__proto__":{"polluted":true}}}');
  let refused = 0;
  for (const traces of [[[good], [bad]], [[bad], [good]]]) {
    const session = createSession(base(), schema());
    const report = session.mergeTraces(traces, { baseRev: 'r0', ifRev: 'r0', rev: 'm' });
    assert.equal(report.ok, false);
    assert.equal(report.reason, 'invalid-trace');
    assert.equal(session.getSnapshot().rev, 'r0', 'the draft is not replaced');
    assert.equal(JSON.stringify(session.getSnapshot().doc), JSON.stringify(base()));
    assert.equal(/** @type {any} */ ({}).polluted, undefined);
    refused += 1;
  }
  assert.equal(refused, 2);
});
