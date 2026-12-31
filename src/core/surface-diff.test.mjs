import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceDiff } from './surface-diff.js';

const SURFACES = ['web', 'email', 'tui'];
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

function freeze(value) {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

test('pairs the canonical blocks within each surface in a fixed order', () => {
  const checkpoint = freeze(stage());
  const candidate = freeze(stage());
  const result = buildSurfaceDiff(checkpoint, candidate);
  assert.equal(result.decision, 'review-stage-2');
  assert.deepEqual(result.comparisons.map(({ surface }) => surface), SURFACES);
  for (const comparison of result.comparisons) {
    assert.deepEqual(comparison.checkpoint.readingOrder, IDS);
    assert.deepEqual(comparison.candidate.readingOrder, IDS);
    assert.deepEqual(comparison.blocks.map((pair) => [pair.id, pair.checkpoint.id, pair.candidate.id]),
      IDS.map((id) => [id, id, id]));
    assert.deepEqual(comparison.visualDeltas, []);
    assert.deepEqual(comparison.violations, []);
    assert.deepEqual(statuses(comparison), { snapshot: 'passed', 'block-identity': 'passed', 'reading-order': 'passed',
      'canonical-prose': 'passed', bindings: 'passed', 'visual-review': 'clear' });
    assert.deepEqual(comparison.rollbackChecklist, [
      { action: 'restore-checkpoint', status: 'available' },
      { action: 'verify-restored-checkpoint', status: 'available' },
    ]);
  }
});

test('reports spacing, framing and layout in the same native units on both sides', () => {
  const checkpoint = stage();
  const candidate = stage();
  for (const surface of SURFACES) {
    const { visual, blocks: [intro, details, visit] } = candidate[surface];
    visual.spacing.gap *= 2;
    visual.layout = 'split';
    [intro.visual.framing, details.visual.framing] = [details.visual.framing, intro.visual.framing];
    Object.assign(visit.visual, { spacing: 0, framing: null });
  }
  const result = buildSurfaceDiff(checkpoint, candidate);
  assert.equal(result.decision, 'review-stage-2');
  for (const comparison of result.comparisons) {
    const unit = checkpoint[comparison.surface].visual.spacing.gap;
    assert.deepEqual(comparison.visualDeltas, [
      { kind: 'spacing', checkpoint: { gap: unit }, candidate: { gap: 2 * unit } },
      { kind: 'layout', checkpoint: 'stack', candidate: 'split' },
      { kind: 'framing', blockId: 'intro', checkpoint: { x: 0, y: 0, w: 10 * unit },
        candidate: { x: 0, y: unit, w: 10 * unit } },
      { kind: 'framing', blockId: 'details', checkpoint: { x: 0, y: unit, w: 10 * unit },
        candidate: { x: 0, y: 0, w: 10 * unit } },
      { kind: 'spacing', blockId: 'visit', candidate: 0 },
      { kind: 'framing', blockId: 'visit', candidate: null },
    ]);
    assert.deepEqual(comparison.violations, []);
    assert.equal(statuses(comparison)['visual-review'], 'pending');
  }
  const [reverse] = buildSurfaceDiff(candidate, checkpoint).comparisons;
  assert.deepEqual(reverse.visualDeltas.at(-1), { kind: 'framing', blockId: 'visit', checkpoint: null });
});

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

test('keeps additions and removals visible without calling a shift of shared blocks a reorder', () => {
  const candidate = stage();
  candidate.tui.blocks.splice(0, 1, { id: 'arrival', prose: 'Doors open soon.', bindings: [], visual: {} });
  const [, , tui] = buildSurfaceDiff(stage(), candidate).comparisons;
  assert.deepEqual(tui.blocks.map(({ id, checkpoint, candidate }) => [id, checkpoint?.id, candidate?.id]), [
    ['intro', 'intro', undefined], ['details', 'details', 'details'], ['visit', 'visit', 'visit'],
    ['arrival', undefined, 'arrival'],
  ]);
  assert.equal(tui.blocks[0].candidate, null);
  assert.equal(tui.blocks[3].checkpoint, null);
  assert.deepEqual(findings(tui), [['missing-block', 'intro', undefined], ['added-block', 'arrival', undefined]]);
  assert.equal(statuses(tui)['block-identity'], 'failed');
  assert.equal(statuses(tui)['reading-order'], 'passed');
  assert.deepEqual(tui.visualDeltas, []);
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

test('is deterministic across key and binding insertion order and returns detached data', () => {
  const checkpoint = stage();
  const candidate = stage();
  const details = candidate.tui.blocks[1];
  const same = JSON.stringify(buildSurfaceDiff(checkpoint, candidate));
  details.bindings.reverse();
  details.prose = { body: details.prose.body, heading: details.prose.heading };
  details.visual.framing = { w: 10, y: 1, x: 0 };
  const result = buildSurfaceDiff(checkpoint, { email: candidate.email, tui: candidate.tui, web: candidate.web });
  assert.equal(JSON.stringify(result), same);
  details.prose.body[0].text = 'Bring a pencil.';
  checkpoint.tui.blocks[1].visual.framing.w = 15;
  assert.equal(JSON.stringify(result), same);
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

test('rejects ambiguous IDs, malformed reading order and unsafe or repeated field bindings', () => {
  const candidate = stage();
  candidate.web.blocks[2].id = candidate.web.blocks[0].id;
  Object.assign(candidate.email, { readingOrder: ['intro', 'details', 'details'] });
  candidate.tui.blocks[0].bindings.push({ field: 'event.__proto__' });
  const paths = (candidate) => buildSurfaceDiff(stage(), candidate).comparisons.map(({ violations }) =>
    violations.map(({ path }) => path));
  assert.deepEqual(paths(candidate), [
    ['snapshot.blocks[2]'], ['snapshot.readingOrder'], ['snapshot.blocks[0].bindings[0]'],
  ]);
  candidate.tui.blocks[0].bindings = [{ field: 'event.name' }, { field: 'event.name' }];
  assert.deepEqual(paths(candidate)[2], ['snapshot.blocks[0].bindings[1]']);
});

test('requires canonical evidence and rejects non-JSON data without invoking accessors', () => {
  const candidate = stage();
  delete candidate.web.blocks[0].prose;
  Object.defineProperty(candidate.email.blocks[0], 'prose', {
    get() { assert.fail('The snapshot accessor ran'); },
  });
  const cyclic = { area: null };
  cyclic.area = cyclic;
  Object.assign(candidate.tui.visual, { framing: cyclic });
  const { decision, comparisons } = buildSurfaceDiff(stage(), candidate);
  assert.equal(decision, 'rollback-to-stage-1');
  assert.deepEqual(comparisons.map(({ violations }) => violations.map(({ path }) => path)), [
    ['snapshot.blocks[0].prose'], ['snapshot.blocks.0'], ['snapshot.visual.framing.area'],
  ]);
});
