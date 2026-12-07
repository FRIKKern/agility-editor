import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBindingInvariants, compareBindingGraphs, summarizeBindingHealth } from './binding-invariants.mjs';

function graph(email = 'email') {
  return {
    fields: [
      { name: 'story.title', type: 'string', required: true },
      { name: 'story.summary', type: 'text' },
      { name: 'story.details', type: 'portableDoc' },
      { name: 'story.image', type: 'image' },
      { name: 'story.url', type: 'url' },
      { name: 'story.published', type: 'boolean' },
      { name: 'story.count', type: 'number' },
    ],
    surfaces: {
      web: [
        { blockId: 'story', slot: 'title', field: 'story.title', mode: 'text' },
        { blockId: 'story', slot: 'summary', field: 'story.summary', mode: 'text' },
        { blockId: 'story', slot: 'prose', field: 'story.details', mode: 'rich' },
        { blockId: 'hero', slot: 'artwork', field: 'story.image', mode: 'media' },
        { blockId: 'cta', slot: 'href', field: 'story.url', mode: 'link' },
        { blockId: 'meta', slot: 'visibility', field: 'story.published', mode: 'value' },
        { blockId: 'meta', slot: 'count', field: 'story.count', mode: 'value' },
      ],
      [email]: [
        { blockId: 'story', slot: 'headline', field: 'story.title', mode: 'text' },
        { blockId: 'story', slot: 'summary', field: 'story.summary', mode: 'text' },
      ],
      tui: [{ blockId: 'story', slot: 'label', field: 'story.title', mode: 'text' }],
    },
  };
}

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const member of Object.values(value)) freeze(member);
    Object.freeze(value);
  }
  return value;
}

test('preserves typed field and surface edges across order, alias and presentation changes', () => {
  const stage1 = graph();
  const stage2 = graph('mail');
  stage2.fields[1].required = false;
  stage2.fields.reverse();
  stage2.surfaces.web.reverse();
  stage2.surfaces.mail.reverse();
  Object.assign(stage2.surfaces.tui[0], { layout: { width: 80 } });
  const evidence = freeze({ stage1, stage2 });
  const before = structuredClone(evidence);
  const expected = { status: 'pass', failures: [] };
  assert.deepEqual(checkBindingInvariants(evidence), expected);
  assert.deepEqual(compareBindingGraphs(stage1, stage2), expected);
  assert.deepEqual(summarizeBindingHealth(evidence), {
    status: 'pass', failureCount: 0, bySurface: { web: 0, email: 0, tui: 0 }, byCode: {},
  });
  assert.deepEqual(evidence, before);
});

test('fails when a surface reference disappears even if the field remains bound on the other surfaces', () => {
  const stage1 = graph();
  const stage2 = graph('mail');
  stage2.surfaces.mail.shift();
  assert.deepEqual(compareBindingGraphs(stage1, stage2), {
    status: 'fail',
    failures: [{ code: 'missing-binding', path: 'stage2.surfaces.email', surface: 'email',
      blockId: 'story', slot: 'headline', field: 'story.title' }],
  });
});

test('detects an altered binding target, mode or field path', () => {
  const stage1 = graph();
  const stage2 = graph();
  stage2.surfaces.web[0].field = 'story.summary';
  stage2.surfaces.email[0].mode = 'link';
  stage2.surfaces.tui[0].slot = 'renamed-label';
  const report = compareBindingGraphs(stage1, stage2);
  assert.deepEqual(report.failures.map(({ code }) => code).sort(), [
    'changed-slot-mode', 'incompatible-slot', 'missing-binding', 'retargeted-binding', 'unexpected-binding',
  ]);
});

test('detects retyping between fields with the same mode and required flag changes in both directions', () => {
  const stage2 = graph();
  stage2.fields[0].type = 'text';
  stage2.fields[0].required = false;
  stage2.fields[1].required = true;
  stage2.fields[5].type = 'number';
  const { failures } = compareBindingGraphs(graph(), stage2);
  assert.deepEqual(failures.map(({ code, field, expected, actual }) => [code, field, expected, actual]), [
    ['retyped-field', 'story.published', 'boolean', 'number'],
    ['changed-required', 'story.summary', false, true],
    ['retyped-field', 'story.title', 'string', 'text'],
    ['changed-required', 'story.title', true, false],
  ]);
});

test('identifies missing declarations, dangling references and newly introduced unbound fields', () => {
  const stage2 = graph();
  stage2.fields.splice(3, 1, { name: 'story.credit', type: 'string' });
  assert.deepEqual(compareBindingGraphs(graph(), stage2).failures.map(({ code, field }) => [code, field]), [
    ['orphaned-binding', 'story.image'], ['unbound-field', 'story.credit'],
    ['unexpected-field', 'story.credit'], ['missing-field', 'story.image'],
  ]);
});

test('fails when both stages agree on an incompatible or orphaned binding', () => {
  const same = graph();
  same.surfaces.web[2].mode = 'text';
  same.surfaces.tui[0].field = 'story.missing';
  assert.deepEqual(compareBindingGraphs(same, same).failures.map(({ code, path }) => [code, path]), [
    ['incompatible-slot', 'stage1.surfaces.web'], ['orphaned-binding', 'stage1.surfaces.tui'],
    ['incompatible-slot', 'stage2.surfaces.web'], ['orphaned-binding', 'stage2.surfaces.tui'],
  ]);
});

test('rejects repeated targets even when the fields differ, and rejects duplicate declarations and aliases', () => {
  const stage1 = graph();
  stage1.surfaces.web.push({ ...stage1.surfaces.web[0], field: 'story.summary' });
  const stage2 = graph('mail');
  stage2.surfaces.email = stage2.surfaces.mail;
  stage2.fields.push({ ...stage2.fields[0] });
  assert.deepEqual(compareBindingGraphs(stage1, stage2).failures.map(({ code, path }) => [code, path]), [
    ['duplicate-binding-target', 'stage1.surfaces.web[7]'],
    ['duplicate-field', 'stage2.fields[7]'],
    ['duplicate-surface', 'stage2.surfaces.email'],
  ]);
});

test('requires both stages and explicit evidence for all Tier-1 surfaces', () => {
  const stage1 = graph();
  assert.deepEqual(checkBindingInvariants({ stage2: graph() }).failures, [
    { code: 'missing-baseline', path: 'stage1' },
  ]);
  assert.deepEqual(checkBindingInvariants({ stage1 }).failures, [{ code: 'missing-candidate', path: 'stage2' }]);
  assert.equal(checkBindingInvariants(null).status, 'fail');
  assert.equal(compareBindingGraphs([], graph()).failures[0].code, 'invalid-graph');
  assert.equal(compareBindingGraphs({ fields: [], surfaces: { web: [], email: [], tui: [] } }, graph()).status, 'fail');
  const stage2 = graph();
  delete stage2.surfaces.tui;
  stage2.surfaces.print = [];
  assert.deepEqual(compareBindingGraphs(stage1, stage2).failures.map(({ code }) => code), [
    'unknown-surface', 'missing-or-invalid-surface',
  ]);
});

test('rejects invalid field types, required flags, paths and slot modes', () => {
  const stage2 = graph();
  stage2.fields[0].type = 'object';
  Object.defineProperty(stage2.fields[1], 'required', { value: 'false' });
  stage2.fields[2].name = 'story.constructor';
  stage2.surfaces.email[0].field = 'story..title';
  stage2.surfaces.tui[0].mode = 'markup';
  assert.deepEqual(compareBindingGraphs(graph(), stage2).failures.map(({ path }) => path), [
    'stage2.fields[0]', 'stage2.fields[1]', 'stage2.fields[2]', 'stage2.surfaces.email[0]', 'stage2.surfaces.tui[0]',
  ]);
});

test('does not read accessors, inherited values or custom array iterators', () => {
  let reads = 0;
  const get = () => { reads++; throw new Error('unexpected read'); };
  const stage2 = graph();
  Object.defineProperty(stage2.fields[1], 'required', { get });
  Object.defineProperty(stage2.surfaces.email, '0', { get });
  stage2.surfaces.tui[0] = Object.create(stage2.surfaces.tui[0]);
  assert.deepEqual(compareBindingGraphs(graph(), stage2).failures.map(({ code }) => code), [
    'invalid-field', 'missing-or-invalid-surface', 'invalid-binding',
  ]);
  assert.equal(checkBindingInvariants({ get stage1() { return get(); }, stage2: graph() }).status, 'fail');
  const valid = graph();
  Object.defineProperty(valid.surfaces.tui, Symbol.iterator, { get });
  Object.defineProperty(valid.surfaces.tui[0], 'layout', { get });
  const evidence = Object.assign(Object.create(null), { stage1: graph(), stage2: valid });
  assert.equal(checkBindingInvariants(evidence).status, 'pass');
  delete valid.surfaces.tui[0];
  assert.equal(checkBindingInvariants(evidence).status, 'fail');
  assert.equal(reads, 0);
});

test('returns a failed verdict for unreadable evidence', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.deepEqual(checkBindingInvariants(proxy).failures, [{ code: 'invalid-evidence', path: 'evidence' }]);
  assert.deepEqual(compareBindingGraphs(graph(), proxy).failures, [{ code: 'invalid-graph', path: 'stage2' }]);
});

test('returns deeply frozen and deterministic verdicts and surface health counts', () => {
  const stage1 = graph();
  const stage2 = graph('mail');
  stage2.surfaces.mail = [];
  stage2.fields[0].type = 'text';
  const evidence = { stage1, stage2 };
  const report = checkBindingInvariants(evidence);
  const expected = {
    status: 'fail', failureCount: 3,
    bySurface: { web: 0, email: 2, tui: 0 }, byCode: { 'missing-binding': 2, 'retyped-field': 1 },
  };
  const health = summarizeBindingHealth(evidence);
  stage1.surfaces.email.reverse();
  stage2.fields.reverse();
  assert.equal(JSON.stringify(checkBindingInvariants(evidence)), JSON.stringify(report));
  assert.deepEqual(health, expected);
  assert.deepEqual(summarizeBindingHealth(evidence), expected);
  for (const value of [report, report.failures, ...report.failures, health, health.bySurface, health.byCode]) {
    assert.equal(Object.isFrozen(value), true);
  }
});
