import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { judge, loadSnapshot } from '../judge.mjs';
import { formatM1ProofReport } from './m1-report.mjs';

const widths = [320, 375, 768, 1024, 1280];
const law = (id, status = 'pass') => ({ id, status, measured: 0, threshold: 0 });
const proof = () => ({
  rev: 12, status: 'pass', laws: [law('overlap'), law('contrast')],
  diffs: widths.map((width) => ({ frame: 'wide', width, changed_px: 0 })),
});
const cleanLine = 'Clean at all 5 widths. The page holds; Publish request is unlocked.';
const faultLine = 'Blocked: 1 fault found. Fix it and check again.';
const holdsLine = '1px parity holds across all 5 widths.';

test('checking takes priority, and missing or stale proof keeps publishing locked', () => {
  const bundle = proof();
  const empty = {
    badge: 'Unchecked', line: '', parityLine: '', canPublish: false,
    failedLaws: [], failedFeelLaws: [], maxDriftPx: 0, measuredWidths: 0,
  };
  assert.deepEqual(formatM1ProofReport({ bundle, rev: 13, running: true }), {
    ...empty, badge: 'Checking', line: 'Checking the page at 5 widths…',
  });
  assert.deepEqual(formatM1ProofReport({}), {
    ...empty, line: 'Not checked yet. Run Check page; publish stays locked until the proof is clean.',
  });
  assert.deepEqual(formatM1ProofReport({ bundle, rev: 13 }), {
    ...empty, line: 'Draft changed since the last check. Run Check page again.',
  });
});

test('the real judge bundle unlocks publishing at zero drift', () => {
  const snapshot = fileURLToPath(new URL('../mutations/clean/snapshot.json', import.meta.url));
  const bundle = judge(loadSnapshot(snapshot));
  assert.deepEqual(formatM1ProofReport({ bundle, rev: bundle.rev }), {
    badge: 'Clean', line: cleanLine, parityLine: holdsLine, canPublish: true,
    failedLaws: [], failedFeelLaws: [], maxDriftPx: 0, measuredWidths: 5,
  });
});

test('matching string and number revisions accept fractional drift through the 1px limit', () => {
  const bundle = proof();
  for (const drift of [0.75, 1]) {
    bundle.diffs[1].changed_px = drift;
    assert.deepEqual(formatM1ProofReport({ bundle, rev: '12', feelVerdicts: [law('UNDO-1')] }), {
      badge: 'Clean', line: cleanLine, parityLine: `1px parity holds across all 5 widths (max drift ${drift}px).`,
      canPublish: true, failedLaws: [], failedFeelLaws: [], maxDriftPx: drift, measuredWidths: 5,
    });
  }
});

test('one and multiple named page faults use the approved copy', () => {
  const bundle = proof();
  bundle.laws[0].status = 'fail';
  assert.deepEqual(formatM1ProofReport({ bundle }), {
    badge: 'Blocked', line: faultLine, parityLine: holdsLine, canPublish: false,
    failedLaws: ['overlap'], failedFeelLaws: [], maxDriftPx: 0, measuredWidths: 5,
  });
  bundle.laws[1].status = 'unknown';
  const result = formatM1ProofReport({ bundle });
  assert.equal(result.line, 'Blocked: 2 faults found. Fix them and check again.');
  assert.deepEqual(result.failedLaws, ['overlap', 'contrast']);
  assert.equal(result.canPublish, false);
});

test('an accepted page law needs a named human and a passing bundle', () => {
  const bundle = proof();
  const accepted = { ...law('overlap', 'accepted'), accepted_by: 'site owner' };
  bundle.laws[0] = accepted;
  assert.equal(formatM1ProofReport({ bundle }).canPublish, true);
  bundle.status = 'fail';
  assert.equal(formatM1ProofReport({ bundle }).canPublish, false);
  bundle.status = 'pass';
  for (const acceptedBy of [undefined, '', '  ']) {
    accepted.accepted_by = acceptedBy;
    const result = formatM1ProofReport({ bundle });
    assert.deepEqual(result.failedLaws, ['overlap']);
    assert.equal(result.canPublish, false);
  }
});

test('a failed bundle with no named faults stays blocked', () => {
  const result = formatM1ProofReport({ bundle: { ...proof(), status: 'fail' } });
  assert.equal(result.badge, 'Blocked');
  assert.equal(result.line, faultLine);
  assert.equal(result.canPublish, false);
  assert.deepEqual(result.failedLaws, []);
});

test('parity-only drift reports the worst width across frames', () => {
  const bundle = proof();
  bundle.diffs[0].changed_px = 1.25;
  bundle.diffs.push({ frame: 'compact', width: 768, changed_px: 2.5 });
  assert.deepEqual(formatM1ProofReport({ bundle }), {
    badge: 'Blocked', line: 'Blocked: canvas and live page drifted past 1px.',
    parityLine: '1px parity failed: 2.5px drift at 768px (limit 1px).',
    canPublish: false, failedLaws: [], failedFeelLaws: [], maxDriftPx: 2.5, measuredWidths: 5,
  });
});

test('parity requires five distinct valid widths and complete evidence', () => {
  const bundle = proof();
  const diff = bundle.diffs.pop();
  bundle.diffs.push({ ...bundle.diffs[0], frame: 'compact' });
  assert.deepEqual(formatM1ProofReport({ bundle }), {
    badge: 'Blocked', line: faultLine, parityLine: '1px parity incomplete: measured 4 of 5 widths.',
    canPublish: false, failedLaws: [], failedFeelLaws: [], maxDriftPx: 0, measuredWidths: 4,
  });
  bundle.diffs.push(diff);
  for (const input of [
    { ...bundle, complete: false },
    { ...bundle, diffs: Object.assign([...bundle.diffs], { complete: false }) },
    { ...bundle, diffs: [...bundle.diffs, { ...diff, changed_px: NaN }] },
  ]) {
    const result = formatM1ProofReport({ bundle: input });
    assert.equal(result.parityLine, '1px parity incomplete: measured 5 of 5 widths.');
    assert.equal(result.canPublish, false);
  }
});

test('parity rejects invalid widths and drift without polluting the reported maximum', () => {
  const bundle = proof();
  for (const invalid of [
    { width: 0 }, { width: -1 }, { width: 320.5 }, { width: '320' }, { width: Infinity },
    { changed_px: Infinity }, { changed_px: -1 }, { changed_px: '0' }, { frame: null },
  ]) {
    const diffs = [{ ...bundle.diffs[0], ...invalid }, ...bundle.diffs.slice(1)];
    const result = formatM1ProofReport({ bundle: { ...bundle, diffs } });
    assert.equal(result.parityLine, '1px parity incomplete: measured 4 of 5 widths.');
    assert.equal(result.maxDriftPx, 0);
    assert.equal(result.canPublish, false);
  }
});

test('feel laws require pass and count with page faults', () => {
  const bundle = proof();
  const feelVerdicts = [law('LAT-1'), law('KEY-1', 'fail')];
  let result = formatM1ProofReport({ bundle, feelVerdicts });
  assert.equal(result.line, faultLine);
  assert.deepEqual(result.failedFeelLaws, ['KEY-1']);
  assert.equal(result.canPublish, false);
  bundle.laws[0].status = 'fail';
  feelVerdicts.push({ ...law('UNDO-1', 'accepted'), accepted_by: 'site owner' });
  result = formatM1ProofReport({ bundle, feelVerdicts });
  assert.equal(result.line, 'Blocked: 3 faults found. Fix them and check again.');
  assert.deepEqual(result.failedLaws, ['overlap']);
  assert.deepEqual(result.failedFeelLaws, ['KEY-1', 'UNDO-1']);
});

test('missing, malformed and sparse evidence fail closed', () => {
  const sparse = new Array(0xffffffff);
  const sparseWithTail = new Array(0xffffffff);
  sparseWithTail[0] = law('overlap');
  sparseWithTail[sparseWithTail.length - 1] = law('contrast');
  const bundle = proof();
  for (const evidence of [undefined, null, {}, [], [null], [law('')], sparse, sparseWithTail]) {
    assert.equal(formatM1ProofReport({ bundle: { ...bundle, laws: evidence } }).canPublish, false);
    assert.equal(formatM1ProofReport({ bundle: { ...bundle, diffs: evidence } }).canPublish, false);
  }
  for (const feelVerdicts of [null, {}, [null], sparse, sparseWithTail]) {
    assert.equal(formatM1ProofReport({ bundle, feelVerdicts }).canPublish, false);
  }
});

test('data fields and array slots are read without calling accessors or coercing objects', () => {
  let reads = 0;
  const get = () => { reads++; throw new Error('unexpected read'); };
  const getter = (target, key) => Object.defineProperty(target, key, { get });
  const bundle = proof();
  const rev = { toString: get, valueOf: get };
  for (const input of [
    getter({ bundle }, 'running'),
    getter({ bundle }, 'rev'),
    getter({ bundle }, 'feelVerdicts'),
    { bundle, rev },
    { bundle: getter(proof(), 'rev'), rev: 12 },
    { bundle: getter(proof(), 'status') },
    { bundle: getter(proof(), 'complete') },
    { bundle: { ...proof(), diffs: getter(proof().diffs, 'complete') } },
    { bundle: { ...proof(), laws: [getter(law('contrast'), 'status')] } },
    { bundle: { ...proof(), laws: [getter(law('contrast', 'accepted'), 'accepted_by')] } },
    { bundle: { ...proof(), laws: getter(proof().laws, 0) } },
    { bundle: { ...proof(), diffs: getter(proof().diffs, 0) } },
    { bundle: { ...proof(), diffs: [...proof().diffs, getter(proof().diffs[0], 'changed_px')] } },
  ]) {
    assert.equal(formatM1ProofReport(input).canPublish, false);
  }
  assert.equal(reads, 0);
});

test('plain records can have null prototypes and inherited proof fields cannot unlock publishing', () => {
  const bundle = proof();
  const bare = (value) => Object.assign(Object.create(null), value);
  assert.equal(formatM1ProofReport(bare({ bundle: bare(bundle) })).canPublish, true);
  assert.equal(formatM1ProofReport({ bundle: Object.create(bundle) }).canPublish, false);
  assert.equal(formatM1ProofReport({ bundle: { ...bundle, laws: [Object.create(law('overlap'))] } }).canPublish,
    false);
  const inheritedRow = Object.setPrototypeOf(new Array(1), { 0: law('overlap') });
  assert.equal(formatM1ProofReport({ bundle: { ...bundle, laws: inheritedRow } }).canPublish, false);
});

test('the report and its failure lists are frozen and detached from the inputs', () => {
  const bundle = proof();
  bundle.laws[0].status = 'fail';
  const feelVerdicts = [law('KEY-1', 'fail')];
  const result = formatM1ProofReport({ bundle, feelVerdicts });
  for (const report of [result, formatM1ProofReport({})]) {
    assert.ok(Object.isFrozen(report));
    assert.ok(Object.isFrozen(report.failedLaws));
    assert.ok(Object.isFrozen(report.failedFeelLaws));
  }
  bundle.laws[0].id = 'changed';
  feelVerdicts[0].id = 'changed';
  assert.deepEqual(result.failedLaws, ['overlap']);
  assert.deepEqual(result.failedFeelLaws, ['KEY-1']);
});
