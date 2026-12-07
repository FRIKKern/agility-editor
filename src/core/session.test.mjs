import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PERSON } from '../history/stack.js';
import { createSession } from './session.js';

/** @returns {Parameters<typeof createSession>[0]} */
const draft = () => ({
  _rev: 'start', type: 'page', title: 'First draft', summary: 'Introduction',
  sections: [{
    id: 'main', type: 'section',
    blocks: [
      { id: 'lead', type: 'heading', heading: 'Standalone', level: 1 },
      { id: 'card', type: 'callout', title: 'Updates', subtitle: 'Details', extras: { note: null } },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 12, ref: true, places: { lead: { area: [1, 1, 4, 11], focal: [0.3, 0.4] } } },
        compact: { cols: 8 },
      },
      relations: [{ rel: 'lead', block: 'lead' }],
    },
  }],
});
/** @returns {Parameters<typeof createSession>[1]} */
const schema = () => ({ type: 'page', fields: [
  { name: 'title', title: 'Title', type: 'string' },
  { name: 'summary', title: 'Summary', type: 'text' },
] });

const place = /** @type {const} */ ({ op: 'place', frame: 'wide', id: 'lead' });
const move = () => ({ ...place, area: [2, 2, 5, 11] });
const bind = /** @type {const} */ ({ op: 'bind-field', id: 'lead', field: 'title', fallback: 'Untitled' });
const unbind = /** @type {const} */ ({ op: 'unbind-field', id: 'lead' });
const stale = { ok: false, reason: 'stale-revision' };
const success = { ok: true };

/** @param {string} ifRev @param {string} rev @param {string} [label] */
const fence = (ifRev, rev, label) => ({ ifRev, rev, label });

/** @param {ReturnType<typeof draft>} before @param {ReturnType<typeof draft>} after */
const agent = (before, after) => ({
  before, after, prevRev: before._rev, rev: after._rev,
  actor: 'copy-agent', label: 'Edited the title and summary', fields: ['title', 'summary'],
});

/** @param {ReturnType<typeof createSession>} session @param {ReturnType<typeof draft>} expected @param {string} rev */
function equalDoc(session, expected, rev) {
  const actual = session.getSnapshot();
  assert.equal(actual.rev, rev);
  assert.deepEqual(actual.doc, { ...expected, _rev: rev });
  return actual;
}

test('UNDO-1 shares the timeline across placement, a field binding and an agent revision', () => {
  const initial = draft();
  const session = createSession(initial, schema());
  assert.deepEqual(session.applyUserOp(move(), fence('start', 'placed', 'Moved lead')), success);
  const expected = draft();
  expected.sections[0].layout.frames.wide.places.lead.area = [2, 2, 5, 11];
  const placed = equalDoc(session, expected, 'placed').doc;

  assert.deepEqual(session.applyUserOp(bind, fence('placed', 'bound', 'Bound title')), success);
  expected.sections[0].blocks[0].binding = { field: 'title', fallback: 'Untitled' };
  const bound = equalDoc(session, expected, 'bound').doc;
  const changed = { ...bound, _rev: 'agent', title: 'Revised title', summary: 'Revised introduction' };
  assert.deepEqual(session.applyAgentEdit(agent(bound, changed)), success);

  const finished = equalDoc(session, changed, 'agent');
  const [agentRow, bindRow, placeRow] = finished.undo;
  assert.deepEqual(finished.undo, [
    { prevRev: 'bound', rev: 'agent', actor: 'copy-agent', label: 'copy-agent',
      editLabel: 'Edited the title and summary', fields: ['title', 'summary'] },
    { prevRev: 'placed', rev: 'bound', actor: PERSON, label: 'Bound title' },
    { prevRev: 'start', rev: 'placed', actor: PERSON, label: 'Moved lead' },
  ]);
  assert.deepEqual(session.undo(fence('agent', 'undo-agent')), success);
  const undone = equalDoc(session, bound, 'undo-agent');
  assert.deepEqual(undone.undo, [bindRow, placeRow]);
  assert.deepEqual(undone.redo, [agentRow]);
  assert.deepEqual(session.redo(fence('undo-agent', 'redo-agent')), success);
  assert.deepEqual(equalDoc(session, changed, 'redo-agent').undo, finished.undo);

  assert.deepEqual(session.undo(fence('redo-agent', 'back-agent')), success);
  assert.deepEqual(session.undo(fence('back-agent', 'back-binding')), success);
  equalDoc(session, placed, 'back-binding');
  assert.deepEqual(session.undo(fence('back-binding', 'back-placement')), success);
  const empty = equalDoc(session, initial, 'back-placement');
  assert.deepEqual(empty.undo, []);
  assert.deepEqual(empty.redo, [placeRow, bindRow, agentRow]);
  assert.deepEqual(session.undo(fence('back-placement', 'again')), { ok: false, reason: 'nothing-to-undo' });
});

test('stale fences in every write path leave the authoritative snapshot and both stacks intact', () => {
  const session = createSession(draft(), schema());
  assert.deepEqual(session.applyUserOp(move(), fence('start', 'placed')), success);
  assert.deepEqual(session.applyUserOp(bind, fence('placed', 'bound')), success);
  assert.deepEqual(session.undo(fence('bound', 'back')), success);
  const stable = session.getSnapshot();
  const latest = agent(stable.doc, { ...stable.doc, _rev: 'next', title: 'New title' });
  const attempts = [
    () => session.applyUserOp(bind, fence('placed', 'next')),
    () => session.applyUserOp([move(), { ...bind, ifRev: 'start' }], fence('back', 'next')),
    () => session.applyUserOp(bind, fence('back', 'bound')),
    () => session.applyAgentEdit({ ...latest, ifRev: 'placed' }),
    () => session.applyAgentEdit({ ...latest, prevRev: 'placed' }),
    () => session.applyAgentEdit({ ...latest, before: { ...latest.before, _rev: 'placed' } }),
    () => session.applyAgentEdit({ ...latest, after: { ...latest.after, _rev: 'placed' } }),
    () => session.applyAgentEdit({ ...latest, rev: 'start', after: { ...latest.after, _rev: 'start' } }),
    () => session.undo(fence('bound', 'next')),
    () => session.redo(fence('placed', 'next')),
    () => session.redo(fence('back', 'placed')),
  ];
  for (const attempt of attempts) {
    assert.deepEqual(attempt(), stale);
    assert.deepEqual(session.getSnapshot(), stable);
  }
  assert.equal(session.applyAgentEdit({ ...latest, actor: PERSON }).reason, 'invalid-edit');
  const wrong = { ...latest, before: { ...latest.before, title: 'Wrong image' } };
  assert.equal(session.applyAgentEdit(wrong).reason, 'invalid-edit');
  assert.deepEqual(session.getSnapshot(), stable);
  assert.deepEqual(session.applyAgentEdit(latest), success);
  assert.deepEqual(session.getSnapshot().redo, []);
  assert.deepEqual(session.applyAgentEdit(latest), stale);
});

test('a missing or wrong conversion ledger rolls back earlier ops and preserves redo', () => {
  const session = createSession(draft(), schema());
  assert.deepEqual(session.applyUserOp(move(), fence('start', 'placed')), success);
  assert.deepEqual(session.undo(fence('placed', 'back')), success);
  const stable = session.getSnapshot();
  const turn = {
    op: /** @type {const} */ ('turn-into'), id: 'card', type: 'cards', map: { title: 'slots.title' },
  };
  // The wire input omitted a required property.
  // @ts-expect-error Missing drops.
  const missing = session.applyUserOp([move(), bind, turn], fence('back', 'turned'));
  assert.equal(missing.code, 'drops');
  assert.deepEqual(session.getSnapshot(), stable);
  for (const drops of [[], ['subtitle', 'extras']]) {
    const result = session.applyUserOp([move(), bind, { ...turn, drops }], fence('back', 'turned'));
    assert.equal(result.reason, 'invalid-op');
    assert.equal(result.code, 'drops');
    assert.deepEqual(session.getSnapshot(), stable);
  }

  const bindCard = { ...bind, id: 'card' };
  const turnCard = { ...turn, drops: ['binding', 'extras', 'subtitle'] };
  assert.deepEqual(session.applyUserOp(bindCard, fence('back', 'bound')), success);
  const before = session.getSnapshot();
  assert.deepEqual(session.applyUserOp(turnCard, fence('bound', 'turned')), success);
  const after = session.getSnapshot();
  assert.deepEqual(after.doc.sections[0].blocks[1], { id: 'card', type: 'cards', slots: { title: 'Updates' } });
  assert.deepEqual(after.redo, []);
  assert.deepEqual(session.undo(fence('turned', 'restored')), success);
  equalDoc(session, before.doc, 'restored');
  assert.deepEqual(session.redo(fence('restored', 'converted')), success);
  equalDoc(session, after.doc, 'converted');
});

test('an op batch is one exact step and unbinding captures the current document field', () => {
  const initial = draft();
  const session = createSession(initial, schema());
  const badBinding = session.applyUserOp([move(), { ...bind, field: 'unknown' }], fence('start', 'gesture'));
  assert.equal(badBinding.code, 'binding-field');
  assert.deepEqual(equalDoc(session, initial, 'start').undo, []);

  assert.deepEqual(session.applyUserOp([move(), bind], fence('start', 'gesture')), success);
  const batched = session.getSnapshot();
  assert.equal(batched.undo.length, 1);
  assert.deepEqual(session.undo(fence('gesture', 'undo-batch')), success);
  equalDoc(session, initial, 'undo-batch');
  assert.deepEqual(session.redo(fence('undo-batch', 'redo-batch')), success);
  equalDoc(session, batched.doc, 'redo-batch');

  const beforeAgent = session.getSnapshot().doc;
  const updated = { ...beforeAgent, _rev: 'latest', title: 'Live title' };
  assert.deepEqual(session.applyAgentEdit(agent(beforeAgent, updated)), success);
  assert.deepEqual(session.applyUserOp(unbind, fence('latest', 'detached')), success);
  const detached = session.getSnapshot();
  assert.deepEqual(detached.doc.sections[0].blocks[0], {
    id: 'lead', type: 'heading', level: 1, heading: 'Live title', text: 'Live title', content: 'Live title',
  });
  assert.deepEqual(session.undo(fence('detached', 'attached')), success);
  equalDoc(session, updated, 'attached');
  assert.deepEqual(session.undo(fence('attached', 'undo-update')), success);
  equalDoc(session, beforeAgent, 'undo-update');
});

test('an agent revision with invalid field values or arrangement cannot advance the session', () => {
  const session = createSession(draft(), schema());
  assert.deepEqual(session.applyUserOp(bind, fence('start', 'bound')), success);
  const stable = session.getSnapshot();
  const malformed = { ...structuredClone(stable.doc), _rev: 'next' };
  malformed.sections[0].layout.frames.wide.places.lead.area = [2, 2, 5, 33];
  for (const after of [malformed, { ...stable.doc, _rev: 'next', title: 5 }]) {
    assert.equal(session.applyAgentEdit(agent(stable.doc, after)).reason, 'invalid-edit');
    assert.deepEqual(session.getSnapshot(), stable);
  }
  assert.deepEqual(session.applyAgentEdit(agent(stable.doc, { ...stable.doc, _rev: 'next', title: 'Fixed' })),
    success);
});

test('a shared block id requires explicit section targeting', () => {
  const initial = draft();
  initial.sections.push({ ...structuredClone(initial.sections[0]), id: 'aside' });
  const session = createSession(initial, schema());
  assert.equal(session.applyUserOp(move(), fence('start', 'next')).code, 'section');
  assert.deepEqual(session.applyUserOp({ ...bind, section: 'aside' }, fence('start', 'next')), success);
  const { sections } = session.getSnapshot().doc;
  assert.deepEqual(sections[0], initial.sections[0]);
  assert.equal(sections[1].blocks[0].binding['field'], 'title');
});

test('snapshots serialize exact draft contents and detached attribution', () => {
  const initial = draft(), fields = schema(), movement = move();
  const session = createSession(initial, fields);
  initial.title = 'Changed outside';
  fields.fields.pop();
  assert.deepEqual(session.applyUserOp([movement, bind], fence('start', 'gesture')), success);
  const before = session.getSnapshot().doc;
  const after = { ...structuredClone(before), _rev: 'agent', title: 'Accepted title' };
  const edit = agent(before, after);
  assert.deepEqual(session.applyAgentEdit(edit), success);

  const stable = session.getSnapshot();
  assert.deepEqual(JSON.parse(JSON.stringify(stable)), stable);
  movement.area[0] = 33;
  after.sections[0].blocks[0].binding = null;
  edit.fields.pop();
  const view = session.getSnapshot();
  view.doc.sections[0].blocks.length = 0;
  view.schema.fields.length = 0;
  view.undo[0].fields.push('Other field');
  assert.deepEqual(session.getSnapshot(), stable);
});
