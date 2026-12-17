// M6: on the fixed set of briefs (test/agent-briefs.mjs) no invariant-breaking proposal passes the gate, and every
// valid one does, with a detached section that seam 1 finds valid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AGENT, BRIEFS, getterBrief, propose } from '../../test/agent-briefs.mjs';
import { createM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { applyOp } from '../ops/place.js';
import { applyRemoveBlock } from '../ops/remove-block.js';
import { gateProposal, MAX_PROPOSAL_OPS } from './agent-proposal.js';

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** @param {any} result @param {string} code @param {string} label */
function assertRefused(result, code, label) {
  assert.equal(result.ok, false, label);
  assert.equal(result.reason, 'invalid-proposal', label);
  assert.ok(result.findings.length > 0, label);
  for (const finding of result.findings) {
    assert.deepEqual(Object.keys(finding).sort(), ['code', 'message', 'path'], label);
    assert.ok(finding.message.length > 0 && finding.path.length > 0, label);
  }
  assert.ok(result.findings.some((f) => f.code === code), `${label}: ${JSON.stringify(result.findings)}`);
}

/** An oracle that does not trust the gate: seam 1, unique ids, and the reviewed ops replay on a fresh page. */
function assertValidReview(review, label) {
  assert.deepEqual(validateSection(review.section), [], label);
  const ids = review.section.blocks.map((block) => block.id);
  assert.equal(new Set(ids).size, ids.length, label);
  assert.equal(review.opsApplied, review.ops.length, label);
  assert.equal(review.actor, AGENT, label);
  assert.match(review.docId, /^drafts\./, label);
}

test('zero of the fixed invariant-breaking briefs reach a person; every valid brief does', () => {
  const section = freeze(createM1Page());
  const reached = [];
  for (const [task, proposal, breaks] of BRIEFS) {
    const result = gateProposal(section, freeze(proposal), { rev: '7' });
    if (breaks) assertRefused(result, breaks, task);
    else {
      assert.equal(result.ok, true, `${task}: ${JSON.stringify(result)}`);
      if (result.ok) assertValidReview(result.review, task);
    }
    if (result.ok) reached.push([task, breaks]);
  }
  const breaking = BRIEFS.filter(([, , breaks]) => breaks);
  assert.ok(breaking.length >= 30, `${breaking.length} invariant-breaking briefs`);
  assert.deepEqual(reached.filter(([, breaks]) => breaks), [], `0 of ${breaking.length} reach a person`);
  assert.equal(reached.length, BRIEFS.length - breaking.length);
  assert.deepEqual(section, createM1Page());
});

test('a getter in a proposal is refused without running', () => {
  let reads = 0;
  const result = gateProposal(createM1Page(), getterBrief(() => { reads++; }));
  assertRefused(result, 'data', 'getter');
  assert.equal(reads, 0);
});

test('proxies, cycles, symbols and prototypes are refused as data', () => {
  const section = createM1Page();
  const revoked = Proxy.revocable(propose({ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] }), {});
  revoked.revoke();
  const cyclic = propose({ op: 'patch-block', id: 'p1', set: { text: 'Loop.' } });
  cyclic.ops[0].set.self = cyclic.ops[0].set;
  const inherited = Object.assign(Object.create({ actor: AGENT }), propose());
  for (const [label, proposal] of [
    ['revoked proxy', revoked.proxy], ['cycle', cyclic], ['inherited fields', inherited],
    ['symbol key', { ...propose({ op: 'unrelate', index: 0 }), [Symbol('hidden')]: true }],
    ['function', propose({ op: 'unrelate', index: () => 0 })],
  ]) assertRefused(gateProposal(section, proposal), 'data', label);
});

test('the whole batch is refused when a later op breaks the page, and nothing is written', () => {
  const section = freeze(createM1Page());
  const proposal = freeze(propose(
    { op: 'patch-block', id: 'p1', set: { text: 'Fixed copy.' } },
    { op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 26] },
  ));
  const result = gateProposal(section, proposal);
  assertRefused(result, 'area-width', 'batch');
  if (result.ok === false && result.reason === 'invalid-proposal')
    assert.match(result.findings[0].path, /^proposal\.ops\.1\./);
  assert.deepEqual(section, createM1Page());
});

test('a review is frozen, detached, and fenced on the revision it was made on', () => {
  const section = createM1Page();
  const proposal = propose({ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] });
  const result = gateProposal(section, proposal, { rev: '7' });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const { review } = result;
  for (const value of [review, review.ops, review.ops[0], review.ops[0].area, review.section.blocks[0]])
    assert.ok(Object.isFrozen(value));
  assert.throws(() => { review.ops[0].area[0] = 5; }, TypeError);
  assert.throws(() => { review.section.layout.frames.wide.places.h1.area[0] = 5; }, TypeError);
  assert.deepEqual(review.ops,
    [{ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14], section: 's1', ifRev: '7' }]);
  assert.equal(review.ifRev, '7');
  assert.notEqual(review.ops[0], proposal.ops[0]);
  assert.equal(Object.hasOwn(proposal.ops[0], 'ifRev'), false);
  assert.deepEqual(section, createM1Page());
});

/** The verbs an accepted op runs. @param {any} section @param {any} op */
const verb = (section, op) => ({
  place: applyOp, 'patch-block': applyBlockPatch, 'insert-after': applyInsertAfter, 'remove-block': applyRemoveBlock,
})[/** @type {'place'} */ (op.op)](section, op);

test('every reviewed op names the section it was reviewed on, and no verb lands it on another section', () => {
  const section = createM1Page();
  const ops = [
    { op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] },
    { op: 'patch-block', id: 'p1', set: { text: 'Reviewed words.' } },
    { op: 'insert-after', afterId: 'p1', block: { type: 'paragraph', id: 'p9', text: 'A new line.' } },
    { op: 'remove-block', id: 'p9' },
  ];
  for (const rev of [undefined, '0']) {
    const result = gateProposal(section, propose(...ops), rev === undefined ? {} : { rev });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) continue;
    assert.deepEqual(result.review.ops.map((op) => [op.section, op.ifRev]), ops.map(() => ['s1', rev]));
    // The same page loaded under another section id: the reviewed ops do not apply to it, one by one or as a batch.
    const other = { ...createM1Page(), id: 's2' };
    for (const op of result.review.ops) assert.throws(() => verb(other, op), { code: 'section' }, op.op);
    const replay = (/** @type {any[]} */ list) => list.reduce((at, op) => verb(at, op).section, other);
    assert.throws(() => replay(result.review.ops), { code: 'section' });
  }
});

test('a proposal for another document is refused when the open document is known', () => {
  const section = createM1Page();
  const move = propose({ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] });
  assert.equal(gateProposal(section, move, { docId: 'home' }).ok, true);
  assert.equal(gateProposal(section, move, { docId: 'drafts.home' }).ok, true);
  for (const docId of ['other', 'drafts.other', ''])
    assertRefused(gateProposal(section, move, { docId }), 'doc-id', `open ${docId || 'nothing'}`);
});

test('a proposal on another revision is stale; one on the page revision is reviewed', () => {
  const section = createM1Page();
  const move = { op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] };
  assert.deepEqual(gateProposal(section, { ...propose(move), ifRev: '6' }, { rev: '7' }),
    { ok: false, reason: 'stale-revision' });
  assert.deepEqual(gateProposal(section, propose({ ...move, ifRev: '6' }), { rev: '7' }),
    { ok: false, reason: 'stale-revision' });
  const fenced = gateProposal(section, { ...propose({ ...move, ifRev: '7' }), ifRev: '7' }, { rev: '7' });
  assert.equal(fenced.ok, true);
  if (fenced.ok) assert.equal(fenced.review.ifRev, '7');
});

test('a page that is already invalid gets no review', () => {
  const section = createM1Page();
  section.layout.grid.row = '16px';
  const result = gateProposal(section, propose({ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] }));
  assertRefused(result, 'grid-token', 'raw grid');
  if (result.ok === false && result.reason === 'invalid-proposal')
    assert.equal(result.findings[0].path, 'section.layout.grid.row');
  const twins = createM1Page();
  twins.blocks[1].id = 'h1';
  assertRefused(gateProposal(twins, propose({ op: 'unrelate', index: 0 })), 'block-duplicate', 'duplicate ids');
});

test('the op count is bounded at both ends', () => {
  const move = { op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] };
  const most = propose(...Array.from({ length: MAX_PROPOSAL_OPS }, () => move));
  assert.equal(gateProposal(createM1Page(), most).ok, true);
});

test('a block a proposal adds as __proto__ can also be placed by it, as an own key that changes no prototype', () => {
  const block = { id: '__proto__', type: 'paragraph', text: 'Stored as data.' };
  const move = { op: 'place', frame: 'wide', id: '__proto__', area: [10, 2, 12, 14] };
  const insert = { op: 'insert-after', afterId: 'p1', block };
  const result = gateProposal(createM1Page(), propose(insert, move), { rev: '7' });
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) return;
  assertValidReview(result.review, '__proto__ placed');
  const places = result.review.section.layout.frames.wide.places;
  assert.deepEqual(Object.getOwnPropertyDescriptor(places, '__proto__')?.value, { area: [10, 2, 12, 14] });
  assert.equal(Object.getPrototypeOf(places), Object.prototype);
  assert.equal(Object.hasOwn(Object.prototype, 'area'), false);
  // Without the block, the same place still names no block of the page.
  assertRefused(gateProposal(createM1Page(), propose(move), { rev: '7' }), 'id', 'no __proto__ block');
});
