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
