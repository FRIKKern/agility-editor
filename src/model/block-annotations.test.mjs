import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBlockAnnotation, decideProposalThread, normalizeBlockAnnotation, reviewBlockAnnotations,
} from './block-annotations.js';

/** @type {import('./block-annotations.js').Author} */
const human = Object.freeze({ id: 'reviewer-1', name: 'Draft reviewer', kind: 'human' });
/** @type {import('./block-annotations.js').Author} */
const agent = Object.freeze({ id: 'agent-1', name: 'Draft agent', kind: 'agent' });
/** @type {import('./block-annotations.js').Target} */
const target = Object.freeze({ blockId: 'intro', slot: 'body', fieldPath: 'story.title' });
const anchor = Object.freeze({ docId: 'story', rev: 'rev-z', surface: 'mail', target });
const draft = Object.freeze({ id: 'review-1', kind: 'proposal', text: 'Check the title.', anchor, author: agent });

const intro = Object.freeze({
  id: 'intro', type: 'paragraph', slots: Object.freeze({ body: '' }), binding: Object.freeze({ field: 'story.title' }),
});
const schema = Object.freeze({ fields: Object.freeze([Object.freeze({ name: 'story.title' })]) });
/** @type {Parameters<typeof reviewBlockAnnotations>[1]} */
const snapshot = Object.freeze({
  docId: 'story', rev: 'rev-z', surface: 'email', blocks: Object.freeze([intro]), schema,
});

test('normalizes the surface and copies and freezes an annotation and its anchor', () => {
  const input = { ...draft, anchor: { ...anchor, target: { ...target } }, author: { ...agent } };
  const opened = createBlockAnnotation(input);
  assert.deepEqual(opened, { ...draft, anchor: { ...anchor, surface: 'email' }, status: 'open', blocking: true });
  assert.notEqual(opened.anchor, input.anchor);
  assert.notEqual(opened.anchor.target, input.anchor.target);
  assert.notEqual(opened.author, input.author);
  for (const part of [opened, opened.anchor, opened.anchor.target, opened.author]) assert.ok(Object.isFrozen(part));
  input.anchor.target.fieldPath = 'story.subtitle';
  input.author.name = 'Changed name';
  assert.equal(opened.anchor.target.fieldPath, 'story.title');
  assert.equal(opened.author.name, agent.name);
  assert.deepEqual(normalizeBlockAnnotation(JSON.parse(JSON.stringify(opened))), opened);
});

test('humans and agents may open proposals and informational notes on each supported surface', () => {
  for (const author of [human, agent]) {
    for (const [surface, canonical] of [['web', 'web'], ['email', 'email'], ['mail', 'email'], ['tui', 'tui']]) {
      const location = { ...anchor, surface, target: { blockId: 'intro' } };
      const proposal = createBlockAnnotation({ ...draft, anchor: location, author });
      const note = createBlockAnnotation({ ...draft, anchor: location, author, kind: 'note' });
      assert.equal(proposal.kind, 'proposal');
      assert.equal(note.kind, 'note');
      assert.deepEqual(note.anchor, { ...location, surface: canonical });
      assert.deepEqual(proposal.anchor, note.anchor);
      assert.deepEqual(note.author, author);
      assert.equal(Object.hasOwn(note, 'status'), false);
    }
  }
});

test('requires complete anchor and author data and safe field paths', () => {
  for (const change of [
    { docId: ' ' }, { rev: undefined }, { surface: 'print' }, { target: { blockId: '' } },
    { target: { ...target, slot: ' ' } }, { target: { ...target, fieldPath: 'story..title' } },
    { target: { ...target, fieldPath: 'story.__proto__' } },
  ]) {
    assert.throws(() => createBlockAnnotation({ ...draft, anchor: { ...anchor, ...change } }), TypeError);
  }
  for (const author of [{ ...human, name: ' ' }, { ...human, id: '' }, { ...human, kind: 'unknown' }]) {
    assert.throws(() => createBlockAnnotation({ ...draft, author }), TypeError);
  }
  assert.throws(() => createBlockAnnotation({ ...draft, blocking: 'false' }), TypeError);
  assert.throws(() => createBlockAnnotation({ ...draft, kind: 'note', blocking: true }), TypeError);
});

test('only a named human can approve or resolve an open blocking proposal', () => {
  const opened = createBlockAnnotation(draft);
  for (const status of /** @type {const} */ (['approved', 'resolved'])) {
    for (const author of [agent, null, { ...human, name: ' ' }, { ...human, id: '' }, { ...human, kind: 'Human' }]) {
      assert.throws(() => decideProposalThread(opened, status, author), TypeError);
    }
    const reviewer = { ...human };
    const decided = decideProposalThread(opened, status, reviewer);
    assert.deepEqual(decided, { ...opened, status, decidedBy: human });
    assert.ok(Object.isFrozen(decided));
    assert.ok(Object.isFrozen(decided.decidedBy));
    reviewer.name = 'Changed name';
    assert.deepEqual(decided.decidedBy, human);
    assert.deepEqual(decided.author, agent);
    assert.deepEqual(normalizeBlockAnnotation(JSON.parse(JSON.stringify(decided))), decided);
    assert.equal(reviewBlockAnnotations([decided], snapshot).allowed, true);
  }
  assert.deepEqual(opened, { ...draft, anchor: { ...anchor, surface: 'email' }, status: 'open', blocking: true });
});

test('a human may resolve an approved proposal and terminal proposals refuse later decisions', () => {
  const proposal = createBlockAnnotation(draft);
  const approved = decideProposalThread(proposal, 'approved', human);
  const secondHuman = { ...human, id: 'reviewer-2', name: 'Final reviewer' };
  assert.throws(() => decideProposalThread(approved, 'resolved', agent), TypeError);
  const resolved = decideProposalThread(approved, 'resolved', secondHuman);
  assert.deepEqual(resolved, { ...approved, status: 'resolved', decidedBy: secondHuman });
  assert.deepEqual(approved.decidedBy, human);
  assert.throws(() => decideProposalThread(resolved, 'approved', human), TypeError);
  assert.throws(() => decideProposalThread(resolved, 'resolved', human), TypeError);
  assert.throws(() => decideProposalThread(createBlockAnnotation({ ...draft, kind: 'note' }), 'approved', human));
});

test('stored closing decisions fail closed without valid human attribution', () => {
  for (const status of ['approved', 'resolved']) {
    const stored = { ...draft, status };
    assert.throws(() => createBlockAnnotation({ ...stored, decidedBy: human }), TypeError);
    for (const decidedBy of [undefined, agent, Object.create(human), { ...human, name: ' ' }]) {
      assert.throws(() => normalizeBlockAnnotation({ ...stored, decidedBy }), TypeError);
      assert.throws(() => reviewBlockAnnotations([{ ...stored, decidedBy }], snapshot), TypeError);
    }
  }
  const reviewer = { ...agent, get kind() { return assert.fail('Attribution accessors must stay unread'); } };
  assert.throws(() => decideProposalThread(draft, 'approved', reviewer), TypeError);
  assert.throws(() => normalizeBlockAnnotation({ ...draft, status: 'open', decidedBy: human }), TypeError);
  assert.throws(() => normalizeBlockAnnotation({ ...draft, status: 'accepted' }), TypeError);
});

test('identifies a current anchor and a surviving stale anchor by opaque revision equality', () => {
  const current = reviewBlockAnnotations([draft], snapshot);
  assert.deepEqual(current.blockers[0].location, { state: 'current' });
  const next = { ...snapshot, rev: 'rev-a', blocks: [{ id: 'section', type: 'section', blocks: [intro] }] };
  const stale = reviewBlockAnnotations([draft], next);
  assert.deepEqual(stale.blockers[0].location, { state: 'stale' });
  assert.equal(stale.blockers[0].annotation.anchor.rev, 'rev-z');
  assert.equal(stale.allowed, false);
  assert.deepEqual(reviewBlockAnnotations([draft], next), stale);
  assert.equal(draft.anchor.surface, 'mail');
});

test('reports missing blocks, slots, schema fields and field attachments in stable order', () => {
  const next = { ...snapshot, rev: 'rev-next' };
  for (const [changes, reason] of /** @type {const} */ ([
    [{ blocks: [], schema: { fields: [] } }, 'block-missing'],
    [{ blocks: [{ ...intro, slots: {} }], schema: { fields: [] } }, 'slot-missing'],
    [{ schema: { fields: [] } }, 'field-missing'],
    [{ blocks: [{ ...intro, binding: undefined }] }, 'field-missing'],
    [{ blocks: [{ ...intro, binding: { field: 'story.subtitle' } }] }, 'field-missing'],
  ])) {
    const report = reviewBlockAnnotations([draft], { ...next, ...changes });
    assert.deepEqual(report.blockers[0].location, { state: 'orphaned', reason });
    assert.equal(report.blockers[0].annotation.anchor.rev, 'rev-z');
    assert.equal(report.allowed, false);
  }
});

test('recognizes field references on projected and author intent blocks', () => {
  for (const references of [
    { boundFieldRefs: ['story.title'] }, { intent: { boundFieldRefs: ['story.title'] } },
  ]) {
    const blocks = [{ ...intro, binding: undefined, ...references }];
    assert.deepEqual(reviewBlockAnnotations([draft], { ...snapshot, blocks }).blockers[0].location,
      { state: 'current' });
  }
  assert.deepEqual(reviewBlockAnnotations([draft], { ...snapshot, schema: undefined }).blockers[0].location,
    { state: 'current' });
  assert.throws(() => reviewBlockAnnotations([draft], { ...snapshot, blocks: [intro, intro] }), /unique/);
});

test('keeps orphaned open blockers separate from notes, optional proposals and closed threads', () => {
  const note = createBlockAnnotation({ ...draft, id: 'note-1', kind: 'note' });
  const optional = createBlockAnnotation({ ...draft, id: 'optional-1', blocking: false });
  const resolved = decideProposalThread({ ...draft, id: 'resolved-1' }, 'resolved', human);
  const approved = decideProposalThread({ ...draft, id: 'approved-1' }, 'approved', human);
  const next = { ...snapshot, rev: 'rev-next', surface: /** @type {const} */ ('mail'), blocks: [] };
  const report = reviewBlockAnnotations(Object.freeze([note, resolved, draft, approved, optional]), next);
  const ids = (entries) => entries.map(({ annotation }) => annotation.id);
  assert.deepEqual(ids(report.blockers), ['review-1']);
  assert.deepEqual(ids(report.informational), ['note-1', 'optional-1']);
  assert.deepEqual(ids(report.closed), ['resolved-1', 'approved-1']);
  for (const review of [...report.blockers, ...report.informational, ...report.closed]) {
    assert.deepEqual(review.location, { state: 'orphaned', reason: 'block-missing' });
    assert.ok(Object.isFrozen(review));
    assert.ok(Object.isFrozen(review.location));
  }
  for (const part of [report, report.blockers, report.informational, report.closed]) assert.ok(Object.isFrozen(part));
  assert.equal(reviewBlockAnnotations([note, optional, resolved, approved], next).allowed, true);
  const optionalDecision = decideProposalThread(optional, 'resolved', agent);
  assert.deepEqual(optionalDecision.decidedBy, agent);
});

test('limits the report to the snapshot document and canonical surface', () => {
  const sameBlockElsewhere = [
    { ...draft, id: 'another-doc', anchor: { ...anchor, docId: 'another-story' } },
    { ...draft, id: 'another-surface', anchor: { ...anchor, surface: 'web' } },
  ];
  assert.deepEqual(reviewBlockAnnotations(sameBlockElsewhere, snapshot), {
    allowed: true, blockers: [], informational: [], closed: [],
  });
  assert.equal(reviewBlockAnnotations([draft, ...sameBlockElsewhere], snapshot).blockers.length, 1);
});
