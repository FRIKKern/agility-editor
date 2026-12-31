// M6 at the element: an agent's proposal reaches the person only as a `bp-agility:proposal` event, and on the fixed
// briefs (test/agent-briefs.mjs) none that breaks the page is announced. Accepting a reviewed proposal is apply(),
// fenced on the section, revision and load the person reviewed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getterBrief, propose } from '../../test/agent-briefs.mjs';
import { createM1Page } from '../model/m1-page.js';
import { mount } from './embed-harness.mjs';

const move = { op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 3, 14] };

/** A canvas on drafts.home whose host accepts every batch with the next revision. */
function open(attrs = {}) {
  const mounted = mount({ 'doc-id': 'home', ...attrs });
  let rev = 0;
  /** @type {any[][]} */ const accepted = [];
  mounted.el.accept = (ops) => { accepted.push(structuredClone(ops)); return { rev: `r${++rev}` }; };
  /** @type {any[]} */ const shown = [];
  mounted.el.addEventListener('bp-agility:proposal', (event) => shown.push(/** @type {CustomEvent} */ (event).detail));
  return { ...mounted, accepted, shown };
}

test('a proposal for another document, or with no document open, never reaches the person', () => {
  const { el, shown } = open();
  const result = el.reviewProposal({ ...propose(move), docId: 'drafts.other' });
  assert.equal(result.ok, false);
  if (result.ok === false && result.reason === 'invalid-proposal')
    assert.deepEqual(result.findings.map((f) => [f.code, f.path]), [['doc-id', 'proposal.docId']]);
  const { el: unbound } = mount();
  const refused = unbound.reviewProposal(propose(move));
  assert.equal(refused.ok === false && refused.reason === 'invalid-proposal' && refused.findings[0].code, 'doc-id');
  assert.deepEqual(shown, []);
});

test('the announced review is frozen: one listener cannot change what another sees or what is accepted', () => {
  const { el, shown, accepted } = open();
  const errors = [];
  el.addEventListener('bp-agility:proposal', (event) => {
    const { detail } = /** @type {CustomEvent} */ (event);
    try { detail.ops[0].area[3] = 26; } catch (error) { errors.push(error); }
    try { detail.ops.push({ op: 'publish' }); } catch (error) { errors.push(error); }
  });
  const result = el.reviewProposal(propose(move));
  assert.equal(result.ok, true);
  assert.equal(errors.length, 2);
  assert.ok(errors.every((error) => error instanceof TypeError));
  const [review] = shown;
  for (const value of [review, review.ops, review.ops[0].area, review.section]) assert.ok(Object.isFrozen(value));
  if (result.ok) {
    assert.ok(Object.isFrozen(result.review.ops[0]));
    assert.notEqual(result.review, review);
  }
  assert.equal(el.apply(review.ops, review.label), true);
  assert.deepEqual(accepted[0], [{ ...move, section: 's1', ifRev: '0' }]);
});

test('a read-only canvas, a stale fence and a getter never reach the person', () => {
  const { el, shown } = open({ readonly: '' });
  assert.deepEqual(el.reviewProposal(propose(move)), { ok: false, reason: 'readonly' });
  const { el: live, shown: liveShown } = open();
  assert.deepEqual(live.reviewProposal({ ...propose(move), ifRev: 'other' }), { ok: false, reason: 'stale-revision' });
  let reads = 0;
  assert.equal(live.reviewProposal(getterBrief(() => { reads++; })).ok, false);
  assert.equal(reads, 0);
  assert.deepEqual([...shown, ...liveShown], []);
});

test('an edit, then a reload that restarts the revision, still leaves the earlier review stale', () => {
  const { el, details, shown, accepted } = open();
  assert.equal(el.reviewProposal(propose(move)).ok, true);
  const [review] = shown;
  assert.equal(el.apply({ op: 'patch-block', id: 'p1', set: { text: 'A person edited this first.' } }), true);
  assert.equal(el.rev, 'r1');
  el.section = createM1Page();
  assert.equal(el.rev, '0');
  assert.equal(el.apply(review.ops, review.label), false);
  assert.equal(accepted.length, 1);
  assert.equal(details('ops').length, 1);
  assert.equal(details('error').at(-1).code, 'stale-rev');
});
