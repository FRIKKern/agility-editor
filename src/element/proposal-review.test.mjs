// M6 at the element: an agent's proposal reaches the person only as a `bp-agility:proposal` event, and on the fixed
// briefs (test/agent-briefs.mjs) none that breaks the page is announced. Accepting a reviewed proposal is apply(),
// fenced on the section, revision and load the person reviewed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getterBrief, propose } from '../../test/agent-briefs.mjs';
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
