import assert from 'node:assert/strict';
import test from 'node:test';
import { auditUniversalA11y } from './a11y-audit.js';
import { auditSurfaceParity } from './surface-parity.js';
import { buildStageMatrix, canPromoteSurface, planStageRollback } from './stage-matrix.js';

const surfaces = ['web', 'email', 'tui'];
const pass = () => ({ ok: true, issues: [] });
const evidence = (surface, hex, revision) => ({
  checkpoint: { digest: `sha256:${hex.repeat(64)}`, revision },
  checks: { parity: { ...pass(), surface }, accessibility: { ...pass(), surface }, bindings: pass() },
});
const tier1 = () => ({
  tui: evidence('tui', 'c', '3'), mail: evidence('mail', 'b', '2'), web: evidence('web', 'a', '1'),
});

test('aggregates independent checkpoints and labels results with canonical surface IDs', () => {
  const input = tier1();
  const matrix = buildStageMatrix(input);
  assert.deepEqual(Object.keys(matrix.surfaces), surfaces);
  assert.equal(matrix.ready, true);
  assert.deepEqual(matrix.surfaces.email, {
    checkpoint: input.mail.checkpoint,
    checks: { parity: true, accessibility: true, bindings: true },
    blockers: [],
  });
  for (const id of [...surfaces, 'mail']) assert.equal(canPromoteSurface(matrix, id), true);
  const { mail, ...rest } = input;
  assert.deepEqual(buildStageMatrix({ ...rest, email: mail }), matrix);
  assert.equal(canPromoteSurface(JSON.parse(JSON.stringify(matrix)), 'email'), true);
});

test('uses actual parity and accessibility reports and holds the entire Tier-1 proposal on regression', () => {
  const input = tier1();
  const web = { blocks: [{ id: 'title', type: 'heading', level: 1, text: 'Overview' }] };
  input.mail.checks.parity = auditSurfaceParity(web, 'mail', web);
  input.mail.checks.accessibility = auditUniversalA11y(web, { surface: 'mail', requireH1: true });
  assert.equal(buildStageMatrix(input).ready, true);

  const projection = { blocks: [{ id: 'title', type: 'heading', level: 3, text: 'Overview' }] };
  input.mail.checks.accessibility = auditUniversalA11y(projection, { surface: 'mail', requireH1: true });
  const matrix = buildStageMatrix(input);
  assert.deepEqual(matrix.surfaces.email.blockers, ['accessibility']);
  assert.equal(matrix.ready, false);
  for (const id of surfaces) assert.equal(canPromoteSurface(matrix, id), false);
});

test('requires every checkpoint and a consistent, explicit pass from every audit', () => {
  const badReports = [undefined, true, { ok: true }, { ok: 1, issues: [] }, { ok: false, issues: [] },
    { ok: true, issues: {} }, { ok: true, issues: [{ code: 'binding-field' }] }, { ...pass(), surface: 'web' }];
  const missing = tier1();
  delete missing.tui;
  assert.deepEqual(buildStageMatrix(missing).surfaces.tui.blockers,
    ['checkpoint-missing', 'parity', 'accessibility', 'bindings']);
  assert.equal(canPromoteSurface(buildStageMatrix(missing), 'web'), false);

  for (const checkpoint of [null, {}, { digest: ' ', revision: '1' }, { digest: 'digest', revision: 1 }]) {
    const valid = tier1();
    const input = { ...valid, tui: { ...valid.tui, checkpoint } };
    assert.deepEqual(buildStageMatrix(input).surfaces.tui.blockers, ['checkpoint-invalid']);
    assert.equal(canPromoteSurface(buildStageMatrix(input), 'email'), false);
  }
  for (const check of ['parity', 'accessibility', 'bindings']) {
    for (const report of badReports) {
      const input = tier1();
      input.mail.checks[check] = report;
      const matrix = buildStageMatrix(input);
      assert.deepEqual(matrix.surfaces.email.blockers, [check]);
      assert.equal(matrix.ready, false);
      for (const id of [...surfaces, 'mail']) assert.equal(canPromoteSurface(matrix, id), false);
    }
  }
});

test('rejects ambiguous or unsupported surface tokens without coercion', () => {
  const input = tier1();
  const conflicted = buildStageMatrix({ ...input, email: input.mail });
  assert.equal(conflicted.surfaces.email.checkpoint, null);
  assert.equal(conflicted.surfaces.email.blockers[0], 'surface-alias-conflict');
  assert.equal(canPromoteSurface(conflicted, 'tui'), false);
  const matrix = buildStageMatrix(input);
  const invalid = { toString() { assert.fail('surface was coerced'); } };
  for (const id of ['all', 'markdown', 'Web', ' email ', '__proto__', null, invalid]) {
    assert.equal(canPromoteSurface(matrix, id), false);
    if (id !== 'all') {
      assert.deepEqual(planStageRollback(matrix, id), {
        ok: false, steps: [], blockers: [{ surface: null, code: 'unsupported-surface' }],
      });
    }
  }
});

test('rolls back one surface or all surfaces in registry order, even after a failed Stage 2 check', () => {
  const input = tier1();
  input.mail.checks.bindings = { ok: false, issues: [{ code: 'binding-field' }] };
  const matrix = buildStageMatrix(input);
  assert.equal(matrix.ready, false);
  const steps = surfaces.map((surface) => ({
    action: 'restore-checkpoint', surface, stage: 1, ...input[surface === 'email' ? 'mail' : surface].checkpoint,
  }));
  assert.deepEqual(planStageRollback(matrix, 'mail'), { ok: true, steps: [steps[1]], blockers: [] });
  assert.deepEqual(planStageRollback(matrix, 'email'), planStageRollback(matrix, 'mail'));
  assert.deepEqual(planStageRollback(matrix, 'all'), { ok: true, steps, blockers: [] });
  assert.deepEqual(planStageRollback(matrix), planStageRollback(matrix, 'all'));
});

test('reports missing rollback checkpoints and emits no partial all-surface recipe', () => {
  const { web } = tier1();
  const matrix = buildStageMatrix({ web });
  const unavailable = (surface) => ({ surface, code: 'checkpoint-unavailable' });
  assert.deepEqual(planStageRollback(matrix, 'mail'), { ok: false, steps: [], blockers: [unavailable('email')] });
  assert.deepEqual(planStageRollback(matrix), {
    ok: false, steps: [], blockers: [unavailable('email'), unavailable('tui')],
  });
  assert.equal(planStageRollback(matrix, 'web').ok, true);
});

test('detaches the matrix and every recipe from caller-owned data', () => {
  const input = tier1();
  const original = structuredClone(input);
  const matrix = buildStageMatrix(input);
  assert.deepEqual(input, original);
  const first = planStageRollback(matrix);
  input.web.checkpoint.digest = 'changed';
  input.mail.checks.accessibility.issues.push({ code: 'missing-alt' });
  first.steps[0] = first.steps[1];
  assert.equal(matrix.surfaces.web.checkpoint.digest, original.web.checkpoint.digest);
  assert.equal(canPromoteSurface(matrix, 'mail'), true);
  assert.equal(planStageRollback(matrix).steps[0].surface, 'web');
  assert.ok(Object.isFrozen(matrix.surfaces.web.checkpoint));
  assert.ok(Object.isFrozen(matrix.surfaces.email.checks));
});

test('disregards inherited data and never invokes evidence accessors', () => {
  let calls = 0;
  const getter = (record, key) => Object.defineProperty(record, key, {
    configurable: true, get() { calls++; throw new Error('unexpected accessor'); },
  });

  const { web, mail, tui } = tier1();
  const inherited = Object.assign(Object.create({ web }), { mail, tui });
  assert.equal(buildStageMatrix(inherited).ready, false);
  assert.equal(buildStageMatrix(Object.assign(Object.create(null), { web, mail, tui })).ready, true);

  const alias = getter({ web, email: mail, tui }, 'mail');
  assert.equal(buildStageMatrix(alias).ready, false);
  assert.equal(planStageRollback(buildStageMatrix(alias), 'email').ok, false);

  const input = tier1();
  getter(input.web.checkpoint, 'revision');
  getter(input.mail.checks.parity, 'surface');
  getter(input.tui.checks.accessibility, 'ok');
  getter(input.tui.checks.bindings, 'issues');
  const matrix = buildStageMatrix(input);
  assert.deepEqual(matrix.surfaces.web.blockers, ['checkpoint-invalid']);
  assert.deepEqual(matrix.surfaces.email.blockers, ['parity']);
  assert.deepEqual(matrix.surfaces.tui.blockers, ['accessibility', 'bindings']);
  assert.equal(calls, 0);
});

test('matrix readers reject incomplete or accessor-backed data even with a cached ready flag', () => {
  const matrix = buildStageMatrix(tier1());
  const incomplete = { ready: true, surfaces: { web: matrix.surfaces.web } };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  let calls = 0;
  const unreadable = {
    ready: true,
    surfaces: { ...matrix.surfaces, get email() { calls++; return matrix.surfaces.email; } },
  };
  for (const invalid of [null, incomplete, unreadable, revoked.proxy, { surfaces: revoked.proxy }]) {
    assert.equal(canPromoteSurface(invalid, 'web'), false);
    assert.equal(planStageRollback(invalid).ok, false);
  }
  assert.equal(buildStageMatrix(revoked.proxy).ready, false);
  assert.equal(calls, 0);
});
