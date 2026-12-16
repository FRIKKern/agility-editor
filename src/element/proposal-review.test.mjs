// M6 at the element: an agent's proposal reaches the person only as a `bp-agility:proposal` event, and on the fixed
// briefs (test/agent-briefs.mjs) none that breaks the page is announced. Accepting a reviewed proposal is apply(),
// fenced on the section, revision and load the person reviewed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BRIEFS, getterBrief, propose } from '../../test/agent-briefs.mjs';
import { createM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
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

const brief = (/** @type {string} */ task) =>
  (BRIEFS.find(([name]) => name === task) ?? assert.fail(`${task} is not a brief`))[1];

test('only proposals that keep the page valid are shown to the person, and showing one writes nothing', () => {
  const { el, details, shown } = open();
  const before = el.section;
  const announced = [];
  for (const [task, proposal, breaks] of BRIEFS) {
    const count = shown.length;
    const result = el.reviewProposal(proposal);
    assert.equal(result.ok, !breaks, `${task}: ${JSON.stringify(result)}`);
    if (shown.length > count) announced.push([task, breaks]);
    assert.deepEqual(el.section, before, task);
  }
  const breaking = BRIEFS.filter(([, , breaks]) => breaks).length;
  assert.deepEqual(announced.filter(([, breaks]) => breaks), [], `0 of ${breaking} breaking proposals shown`);
  assert.equal(shown.length, BRIEFS.length - breaking);
  for (const review of shown) assert.deepEqual(validateSection(review.section), []);
  assert.deepEqual(details('ops'), []);
});

test('accepting a reviewed proposal applies exactly the section the person saw', () => {
  const { el, details, shown, accepted } = open();
  const result = el.reviewProposal(brief('Lead with the heading and line up the copy and the image'));
  assert.equal(result.ok, true);
  assert.equal(shown.length, 1);
  const [review] = shown;
  assert.equal(el.apply(review.ops, review.label), true);
  assert.deepEqual(el.section, review.section);
  assert.equal(details('ops').length, 1);
  assert.deepEqual(accepted[0].map((op) => op.ifRev), ['0', '0']);
});

test('an edit between review and acceptance makes the reviewed proposal stale', () => {
  const { el, details, shown, accepted } = open();
  assert.equal(el.reviewProposal(propose(move)).ok, true);
  const [review] = shown;
  assert.equal(el.apply({ op: 'patch-block', id: 'p1', set: { text: 'A person edited this first.' } }), true);
  assert.equal(el.rev, 'r1');
  const after = el.section;
  assert.equal(el.apply(review.ops, review.label), false);
  assert.deepEqual(el.section, after);
  assert.equal(accepted.length, 1);
  assert.equal(details('ops').length, 1);
  assert.match(JSON.stringify(details('error').at(-1)), /different revision/);
  // Reviewed again on the new revision, the same proposal applies.
  assert.equal(el.reviewProposal(propose(move)).ok, true);
  assert.equal(el.apply(shown[1].ops, shown[1].label), true);
  assert.equal(accepted.length, 2);
});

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

test('a section loaded again at the same revision refuses a review made before it, however its ops are passed', () => {
  const { el, details, shown, accepted } = open();
  assert.equal(el.reviewProposal(propose(move)).ok, true);
  const [review] = shown;
  assert.equal(el.rev, '0');
  // The host loads the section again (no _rev): the revision restarts at '0', the reviewed ops' ifRev.
  el.section = createM1Page();
  assert.equal(el.rev, '0');
  const loaded = el.section;
  for (const ops of [review.ops, [...review.ops], review.ops[0]]) {
    assert.equal(el.apply(ops, review.label), false);
    assert.deepEqual(el.section, loaded);
  }
  assert.deepEqual(accepted, []);
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(details('error').map(({ code }) => code), ['stale-rev', 'stale-rev', 'stale-rev']);
  assert.match(details('error')[0].message, /no longer open/);
  // Reviewed again on the section now open, the same proposal applies.
  assert.equal(el.reviewProposal(propose(move)).ok, true);
  assert.equal(el.apply(shown[1].ops, shown[1].label), true);
  assert.deepEqual(accepted, [[{ ...move, section: 's1', ifRev: '0' }]]);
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

test('a review made for one document never applies once another document, or another section, is open', () => {
  // The canvas is pointed at another document: a review for drafts.home is refused, even at the same revision.
  const moved = open();
  assert.equal(moved.el.reviewProposal(propose(move)).ok, true);
  moved.el.setAttribute('doc-id', 'other');
  assert.equal(moved.el.rev, '0');
  assert.equal(moved.el.apply(moved.shown[0].ops, moved.shown[0].label), false);
  // Pointed back and loaded again, the earlier review is still from another load.
  moved.el.setAttribute('doc-id', 'home');
  moved.el.section = createM1Page();
  assert.equal(moved.el.apply(moved.shown[0].ops, moved.shown[0].label), false);
  assert.deepEqual(moved.accepted, []);
  assert.deepEqual(moved.details('error').map(({ code }) => code), ['stale-rev', 'stale-rev']);
  // Another section loaded at '0': the review's ops name s1, and the load fence refuses them first.
  const swapped = open();
  assert.equal(swapped.el.reviewProposal(propose(move)).ok, true);
  swapped.el.section = { ...createM1Page(), id: 's2' };
  assert.equal(swapped.el.apply(swapped.shown[0].ops, swapped.shown[0].label), false);
  assert.deepEqual(swapped.accepted, []);
  assert.equal(swapped.el.section.id, 's2');
});

test('a review made on one canvas is refused by another, even on the same document, section and load', () => {
  const a = open(), b = open();
  assert.equal(a.el.docId, b.el.docId);
  assert.deepEqual(a.el.section, b.el.section);
  assert.equal(a.el.rev, b.el.rev);
  assert.equal(a.el.reviewProposal(propose(move)).ok, true);
  const [review] = a.shown;
  const before = b.el.section;
  for (const ops of [review.ops, [...review.ops], review.ops[0]]) assert.equal(b.el.apply(ops, review.label), false);
  assert.deepEqual(b.el.section, before);
  assert.deepEqual(b.accepted, []);
  assert.deepEqual(b.details('ops'), []);
  assert.deepEqual(b.details('error').map(({ code }) => code), ['stale-rev', 'stale-rev', 'stale-rev']);
  // The canvas it was reviewed on still accepts it.
  assert.equal(a.el.apply(review.ops, review.label), true);
  assert.deepEqual(a.accepted, [[{ ...move, section: 's1', ifRev: '0' }]]);
});
