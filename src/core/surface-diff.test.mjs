import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceDiff } from './surface-diff.js';
const IDS = ['intro', 'details', 'visit'];

/** @param {number} unit */
function capture(unit) {
  /** @type {import('./surface-diff.js').Binding[][]} */
  const [surface, intro, details, visit] = [
    [{ field: 'event.number', value: 0 }],
    [],
    [{ field: 'event.summary', mode: 'rich' }, { field: 'event.name', mode: 'text' }],
    [{ field: 'visit.url', mode: 'link', fallback: '/visit' }],
  ];
  return {
    visual: { spacing: { gap: unit }, layout: 'stack' },
    bindings: surface,
    blocks: [
      { id: 'intro', prose: 'Workshop', visual: { framing: { x: 0, y: 0, w: 10 * unit } }, bindings: intro },
      { id: 'details', prose: { heading: 'Plan your visit', body: [{ text: 'Bring a notebook.' }] },
        visual: { framing: { x: 0, y: unit, w: 10 * unit } }, bindings: details },
      { id: 'visit', prose: null, visual: {}, bindings: visit },
    ],
  };
}

const stage = () => ({ tui: capture(1), web: capture(16), email: capture(12) });
const statuses = (comparison) => Object.fromEntries(comparison.approvalChecklist.map(({ check, status }) =>
  [check, status]));
const findings = (comparison) => comparison.violations.map(({ code, blockId, field }) => [code, blockId, field]);

test('uses explicit reading order when present and detects authored moves without geometry changes', () => {
  const checkpoint = stage();
  const candidate = stage();
  const [intro, details, visit] = candidate.email.blocks;
  candidate.email.blocks = [details, visit, intro];
  Object.assign(candidate.email, { readingOrder: IDS });
  const [, same] = buildSurfaceDiff(checkpoint, candidate).comparisons;
  assert.deepEqual(same.violations, []);
  assert.deepEqual(same.blocks.map(({ id }) => id), IDS);

  Object.assign(candidate.email, { readingOrder: ['details', 'visit', 'intro'] });
  const { decision, comparisons: [web, email, tui] } = buildSurfaceDiff(checkpoint, candidate);
  assert.equal(decision, 'rollback-to-stage-1');
  assert.equal(email.decision, 'rollback-to-stage-1');
  assert.equal(web.decision, 'review-stage-2');
  assert.equal(tui.decision, 'review-stage-2');
  assert.deepEqual(email.visualDeltas, []);
  assert.deepEqual(email.blocks.map(({ id }) => id), IDS);
  assert.deepEqual(findings(email), ['details', 'visit', 'intro'].map((id) => ['changed-order', id, undefined]));
  assert.equal(statuses(email)['reading-order'], 'failed');
  assert.equal(statuses(email)['visual-review'], 'blocked');
  assert.deepEqual(email.rollbackChecklist, [
    { action: 'restore-checkpoint', status: 'required' }, { action: 'verify-restored-checkpoint', status: 'required' },
  ]);
  Reflect.deleteProperty(candidate.email, 'readingOrder');
  assert.deepEqual(findings(buildSurfaceDiff(checkpoint, candidate).comparisons[1]), findings(email));
});

test('blocks exact prose edits, additions and erasure alongside legitimate visual changes', () => {
  const candidate = stage();
  const [intro, details, visit] = candidate.web.blocks;
  intro.prose += ' today';
  details.prose.body[0].text = '';
  visit.prose = 'Book  a place';
  candidate.web.visual.spacing.gap = 24;
  const checkpoint = stage();
  checkpoint.web.blocks[2].prose = 'Book a place';
  const [web] = buildSurfaceDiff(checkpoint, candidate).comparisons;
  assert.equal(web.decision, 'rollback-to-stage-1');
  assert.deepEqual(findings(web), IDS.map((id) => ['changed-prose', id, undefined]));
  assert.deepEqual(web.blocks[1].candidate.prose, details.prose);
  assert.deepEqual(web.visualDeltas, [{ kind: 'spacing', checkpoint: { gap: 16 }, candidate: { gap: 24 } }]);
  assert.equal(statuses(web)['canonical-prose'], 'failed');
  assert.equal(statuses(web)['visual-review'], 'blocked');
  checkpoint.web.blocks[2].prose = null;
  assert.deepEqual(findings(buildSurfaceDiff(checkpoint, candidate).comparisons[0]), findings(web));
});

test('checks binding additions, removals, changes and ownership at block and surface level', () => {
  const candidate = stage();
  const [intro, details, visit] = candidate.email.blocks;
  intro.bindings.push(details.bindings.shift());
  details.bindings[0].mode = 'rich';
  visit.bindings[0].field = 'visit.directions';
  candidate.email.bindings[0] = { field: 'event.number', value: false };
  candidate.tui.blocks[2].bindings[0].fallback = '/welcome';
  const [, email, tui] = buildSurfaceDiff(stage(), candidate).comparisons;
  assert.deepEqual(findings(email), [
    ['changed-binding', undefined, 'event.number'], ['added-binding', 'intro', 'event.summary'],
    ['changed-binding', 'details', 'event.name'], ['missing-binding', 'details', 'event.summary'],
    ['added-binding', 'visit', 'visit.directions'], ['missing-binding', 'visit', 'visit.url'],
  ]);
  assert.deepEqual(findings(tui), [['changed-binding', 'visit', 'visit.url']]);
  assert.equal(statuses(email).bindings, 'failed');
  assert.equal(statuses(email)['canonical-prose'], 'passed');
  assert.equal(tui.decision, 'rollback-to-stage-1');
});

test('refuses an absent checkpoint and rolls back a surface with an invalid candidate', () => {
  const checkpoint = stage();
  const candidate = stage();
  delete checkpoint.web;
  candidate.email.blocks = [];
  const { decision, comparisons: [web, email, tui] } = buildSurfaceDiff(checkpoint, candidate);
  assert.equal(decision, 'checkpoint-unavailable');
  assert.equal(web.decision, 'checkpoint-unavailable');
  assert.equal(web.checkpoint, null);
  assert.deepEqual(web.blocks.map(({ id }) => id), IDS);
  assert.equal(web.violations[0].side, 'checkpoint');
  assert.deepEqual(web.rollbackChecklist[0], { action: 'rebuild-checkpoint', status: 'required' });
  assert.equal(email.candidate, null);
  assert.deepEqual(statuses(email), { snapshot: 'failed', 'block-identity': 'blocked', 'reading-order': 'blocked',
    'canonical-prose': 'blocked', bindings: 'blocked', 'visual-review': 'blocked' });
  assert.equal(tui.decision, 'review-stage-2');
});
