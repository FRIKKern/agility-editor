import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PERSON } from '../history/stack.js';
import { createAgentSync } from './agent-sync.js';

const draft = (rev, heading = 'Welcome', body = 'First') => ({
  _rev: rev, type: 'page',
  sections: [{ id: 's1', blocks: [
    { id: 'h1', type: 'heading', content: heading },
    { id: 'p1', type: 'text', content: body },
  ] }],
  summary: 'Draft',
});
const edit = (before, after, actor = 'copy-agent', label = 'Edited heading', fields = ['h1.content']) =>
  ({ rev: after._rev, prevRev: before._rev, actor, label, before, after, fields });

test('A01: one accepted agent revision gives one named Undo and restores the heading', () => {
  const before = draft('start'), after = draft('agent', 'Hello');
  const sync = createAgentSync(before);

  assert.deepEqual(sync.record(edit(before, after)), { ok: true });
  assert.deepEqual(sync.snapshot, after);
  assert.deepEqual(sync.steps(), [{
    rev: 'agent', prevRev: 'start', actor: 'copy-agent', label: 'copy-agent',
    editLabel: 'Edited heading', fields: ['h1.content'],
  }]);
  assert.equal(sync.title(), 'Undo copy-agent');

  assert.deepEqual(sync.previewUndo(), { ok: true, targetRev: 'start', ifRev: 'agent' });
  assert.deepEqual(sync.undo({ ifRev: 'agent', rev: 'undone' }), { ok: true });
  assert.deepEqual(sync.snapshot, draft('undone'));
  assert.deepEqual(sync.steps(), []);
  assert.equal(sync.title(), 'Undo');
});

test('record rejects stale, replayed or inconsistent revisions without advancing history', () => {
  const start = draft('start'), agent = draft('agent', 'Hello');
  const sync = createAgentSync(start);
  assert.deepEqual(sync.record(edit(start, agent)), { ok: true });

  const next = draft('next', 'Hello again');
  const following = edit(agent, next);
  for (const bad of [
    edit(start, next),
    edit(start, agent),
    { ...following, prevRev: 'other' },
    { ...following, before: start },
    { ...following, after: { ...next, _rev: 'other' } },
    edit(agent, draft('agent', 'Same revision')),
    edit(agent, draft('start', 'Reused revision')),
  ]) {
    assert.deepEqual(sync.record(bad), { ok: false, reason: 'stale-revision' });
  }
  assert.deepEqual(sync.record({ ...following, before: draft('agent', 'Wrong content') }),
    { ok: false, reason: 'invalid-edit' });
  assert.deepEqual(sync.snapshot, agent);
  assert.deepEqual(sync.steps().map(({ rev }) => rev), ['agent']);
  const { _rev, ...content } = agent;
  assert.deepEqual(sync.record({ ...following, before: { ...content, _rev } }), { ok: true });
});

test('agent names survive multiple steps and each Undo must use the latest revision', () => {
  const start = draft('start'), first = draft('first', 'Hello'), second = draft('second', 'Greetings');
  const sync = createAgentSync(start);
  sync.record(edit(start, first));
  sync.record(edit(first, second, 'review-agent'));
  assert.deepEqual(sync.steps().map(({ label, actor }) => [label, actor]),
    [['review-agent', 'review-agent'], ['copy-agent', 'copy-agent']]);

  assert.deepEqual(sync.undo({ ifRev: 'second', rev: 'undo-second' }), { ok: true });
  assert.deepEqual(sync.snapshot, draft('undo-second', 'Hello'));
  assert.deepEqual(sync.undo({ ifRev: 'first', rev: 'undo-first' }), { ok: false, reason: 'stale-revision' });
  assert.equal(sync.title(), 'Undo copy-agent');
  assert.deepEqual(sync.previewUndo(), { ok: true, targetRev: 'start', ifRev: 'undo-second' });
  assert.deepEqual(sync.undo({ ifRev: 'undo-second', rev: 'undo-first' }), { ok: true });
  assert.deepEqual(sync.snapshot, draft('undo-first'));
  assert.deepEqual(sync.steps(), []);
});

test('a later human revision refuses Undo and exposes exactly the current human losses', () => {
  const before = draft('start'), agent = draft('agent', 'Hello');
  const human = { ...draft('human', 'Hello', 'Second'), summary: 'Temporary' };
  const latest = { ...draft('latest', 'Hello', 'Final'), summary: 'Temporary', note: 'Keep me' };
  const sync = createAgentSync(before);
  sync.record(edit(before, agent));
  sync.record(edit(agent, human, PERSON, 'Edited body', ['p1.content', 'summary']));
  sync.record(edit(human, latest, PERSON, 'Refined body', ['p1.content', 'summary', 'note']));
  // Return the summary to its pre-agent value.
  const end = { ...latest, _rev: 'end', summary: before.summary };
  sync.record(edit(latest, end, PERSON, 'Reset summary', ['summary']));

  const refusal = {
    ok: false, reason: 'human-edit-after-agent',
    restoreOffer: {
      targetRev: 'start', ifRev: 'end',
      lostHumanEdits: [
        { path: ['sections', 0, 'blocks', 1, 'content'], current: 'Final', restored: 'First' },
        { path: ['note'], current: 'Keep me' },
      ],
    },
  };
  assert.deepEqual(sync.previewUndo(), refusal);
  assert.deepEqual(sync.undo({ ifRev: 'end', rev: 'restore' }), refusal);
  assert.deepEqual(sync.snapshot, end);
  assert.equal(sync.steps().length, 1);

  assert.deepEqual(sync.applyRestore({ ...refusal.restoreOffer, rev: 'restore' }), { ok: true });
  assert.deepEqual(sync.snapshot, draft('restore'));
  assert.deepEqual(sync.steps(), []);
});

test('restore previews identify human fields inside an agent addition and preserve deletions', () => {
  const before = { ...draft('start'), note: 'Remove me' };
  const agent = { ...before, _rev: 'agent', metadata: { style: 'Wide', description: 'Agent copy' } };
  const human = { ...draft('human'), metadata: { ...agent.metadata, description: 'Human copy' } };
  const sync = createAgentSync(before);
  sync.record(edit(before, agent, 'copy-agent', 'Added metadata', ['metadata']));
  sync.record(edit(agent, human, PERSON, 'Edited details', ['metadata.description', 'note']));

  assert.deepEqual(sync.previewUndo(), {
    ok: false, reason: 'human-edit-after-agent',
    restoreOffer: {
      targetRev: 'start', ifRev: 'human',
      lostHumanEdits: [
        { path: ['metadata', 'description'], current: 'Human copy' },
        { path: ['note'], restored: 'Remove me' },
      ],
    },
  });
});

test('a fresh preview is required after anyone advances the draft', () => {
  const before = draft('start'), agent = draft('agent', 'Hello'), human = draft('human', 'Hey');
  const sync = createAgentSync(before);
  sync.record(edit(before, agent));
  sync.record(edit(agent, human, PERSON));
  const blocked = sync.previewUndo();
  if (blocked.ok !== false || blocked.reason !== 'human-edit-after-agent') assert.fail('expected a restore offer');
  const { restoreOffer } = blocked;

  const current = draft('current', 'Hey', 'Second');
  sync.record(edit(human, current, PERSON));
  assert.deepEqual(sync.applyRestore({ ...restoreOffer, rev: 'restored' }),
    { ok: false, reason: 'stale-revision' });
  assert.deepEqual(sync.applyRestore({ ifRev: 'current', targetRev: 'agent', rev: 'restored' }),
    { ok: false, reason: 'restore-unavailable' });
  assert.deepEqual(sync.applyRestore({ ifRev: 'current', targetRev: 'start', rev: 'human' }),
    { ok: false, reason: 'stale-revision' });
  assert.deepEqual(sync.snapshot, current);
  assert.equal(sync.steps().length, 1);
});

test('undoing a newer agent leaves the intervening human revision protected', () => {
  const before = draft('start'), first = draft('first', 'Hello'), human = draft('human', 'Hello', 'Second');
  const second = draft('second', 'Greetings', 'Second');
  const sync = createAgentSync(before);
  sync.record(edit(before, first));
  sync.record(edit(first, human, PERSON));
  sync.record(edit(human, second, 'review-agent'));

  assert.deepEqual(sync.undo({ ifRev: 'second', rev: 'undo-second' }), { ok: true });
  const blocked = sync.previewUndo();
  assert.deepEqual(blocked, {
    ok: false, reason: 'human-edit-after-agent',
    restoreOffer: {
      targetRev: 'start', ifRev: 'undo-second',
      lostHumanEdits: [{ path: ['sections', 0, 'blocks', 1, 'content'], current: 'Second', restored: 'First' }],
    },
  });
});

test('a human revision still blocks Undo when its content already matches the restore target', () => {
  const before = draft('start'), agent = draft('agent', 'Hello'), human = draft('human');
  const sync = createAgentSync(before);
  sync.record(edit(before, agent));
  sync.record(edit(agent, human, PERSON));
  assert.deepEqual(sync.previewUndo(), {
    ok: false, reason: 'human-edit-after-agent',
    restoreOffer: { targetRev: 'start', ifRev: 'human', lostHumanEdits: [] },
  });
});

test('callers cannot mutate stored snapshots, field lists or restore previews', () => {
  const before = draft('start'), agent = draft('agent', 'Hello'), human = draft('human', 'Hey');
  const sync = createAgentSync(before);
  const change = edit(before, agent);
  sync.record(change);
  before.sections[0].blocks[0].content = 'Mutated start';
  agent.sections[0].blocks[0].content = 'Mutated agent';
  change.fields.push('unexpected');
  sync.snapshot.sections[0].blocks[0].content = 'Mutated snapshot';
  sync.steps()[0].fields.push('unexpected again');
  assert.deepEqual(sync.steps()[0].fields, ['h1.content']);
  assert.deepEqual(sync.snapshot, draft('agent', 'Hello'));

  sync.record(edit(draft('agent', 'Hello'), human, PERSON));
  const blocked = sync.previewUndo();
  if (blocked.ok !== false || blocked.reason !== 'human-edit-after-agent') assert.fail('expected a restore offer');
  blocked.restoreOffer.lostHumanEdits[0].path[0] = 'mutated';
  assert.deepEqual(sync.previewUndo(), {
    ok: false, reason: 'human-edit-after-agent',
    restoreOffer: {
      targetRev: 'start', ifRev: 'human',
      lostHumanEdits: [{ path: ['sections', 0, 'blocks', 0, 'content'], current: 'Hey', restored: 'Welcome' }],
    },
  });
});
