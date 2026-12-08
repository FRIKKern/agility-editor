import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { replayGestureRecording, replayTraceCorpus } from './replay.mjs';

const here = import.meta.dirname;

function withRoot(check, copy = true) {
  const root = mkdtempSync(join(tmpdir(), 'feel-replay-'));
  try {
    if (copy) cpSync(join(here, 'corpus'), join(root, 'corpus'), { recursive: true });
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function edit(root, path, update) {
  const file = join(root, 'corpus', path);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  update(data);
  writeFileSync(file, JSON.stringify(data));
}

function cli(root) {
  const result = spawnSync(process.execPath, [join(here, 'replay.mjs'), root], { encoding: 'utf8' });
  assert.ifError(result.error);
  return { status: result.status, summary: JSON.parse(result.stdout) };
}

test('replays the checked-in corpus deterministically through all four laws', () => {
  const summary = replayTraceCorpus(here);
  assert.equal(summary.ok, true, JSON.stringify(summary.failures));
  assert.ok(summary.count > 0);
  assert.equal(summary.count, summary.results.length);
  assert.deepEqual(new Set(summary.results.map((r) => r.law)), new Set(['GRAB-1', 'KEY-1', 'SNAP-1', 'UNDO-1']));
  for (const replay of summary.results) {
    assert.equal(replay.ok, true);
    assert.deepEqual(replay.undo, replay.before);
    assert.deepEqual(replay.redo, replay.after);
    assert.ok(Object.isFrozen(replay.landing));
    assert.ok(Object.isFrozen(replay.after.blocks));
  }
  for (const value of [summary, summary.results, summary.failures]) assert.ok(Object.isFrozen(value));
  assert.deepEqual(replayTraceCorpus(here), summary);
  assert.deepEqual(cli(here), { status: 0, summary: JSON.parse(JSON.stringify(summary)) });
});

test('an empty corpus fails the API and CLI', () => withRoot((root) => {
  const summary = replayTraceCorpus(root);
  assert.equal(summary.ok, false);
  assert.equal(summary.count, 0);
  assert.equal(summary.failures.length, 4);
  assert.ok(summary.failures.every((f) => f.code === 'empty-corpus'));
  assert.deepEqual(cli(root), { status: 1, summary });
}, false));

test('corrupt JSON, an empty recording list, and a malformed trace all fail', () => withRoot((root) => {
  writeFileSync(join(root, 'corpus', 'SNAP-1', 'replays.json'), '{');
  edit(root, 'UNDO-1/layout-edits.json', (data) => { data.gestures = []; });
  edit(root, 'GRAB-1/drag.json', (data) => { data.drags[0].samples = []; });
  const summary = replayTraceCorpus(root);
  assert.equal(summary.ok, false);
  assert.ok(summary.count > 0);
  assert.deepEqual(summary.failures.map(({ law, code }) => [law, code]), [
    ['UNDO-1', 'empty-corpus'], ['SNAP-1', 'invalid-corpus'], ['GRAB-1', 'invalid-recording'],
  ]);
}));

test('drift fails even when the stored SNAP replay agrees with the recorded outcome', () => withRoot((root) => {
  edit(root, 'SNAP-1/replays.json', ({ replays }) => {
    replays[0].recorded = replays[0].replayed = { area: '1 / 3 / 3 / 6', z: 4, rows: 5 };
  });
  edit(root, 'GRAB-1/drag.json', ({ drags }) => { drags[0].samples[2].block_x += 6; });
  const summary = replayTraceCorpus(root);
  assert.equal(summary.ok, false);
  assert.deepEqual(summary.failures.map(({ law, field }) => [law, field]), [
    ['SNAP-1', 'area'], ['SNAP-1', 'z'], ['SNAP-1', 'rows'], ['GRAB-1', 'ghost[2]'],
  ]);
  assert.ok(summary.failures.every(Object.isFrozen));
}));

test('engine results must match recorded history and have real keyboard twins', () => withRoot((root) => {
  edit(root, 'UNDO-1/layout-edits.json', ({ gestures }) => { gestures[0].undo.a.col = 2; });
  edit(root, 'KEY-1/move-and-resize.json', (data) => {
    data.gestures = data.gestures.filter((g) => g.name !== 'shift-arrow-right');
  });
  const summary = replayTraceCorpus(root);
  assert.equal(summary.ok, false);
  assert.deepEqual(summary.failures.map(({ law, name, code, field }) => [law, name, code, field]), [
    ['UNDO-1', 'drag-card', 'drift', 'undo'], ['KEY-1', 'drag-edge', 'keyboard-twin', undefined],
  ]);
}));

/** @type {Parameters<typeof replayGestureRecording>[0]} */
const synthetic = {
  name: 'move-a',
  before: { id: 'trace', type: 'section', blocks: [{ id: 'a', type: 'text' }],
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 6, ref: true, places: { a: { area: [1, 1, 2, 2], z: 1 } } } } } },
  id: 'a', action: { kind: 'move', points: [{ x: 10, y: 10 }, { x: 70, y: 10 }] },
  recorded: { area: '1 / 3 / 2 / 4', z: 2, rows: 2 },
};

test('a synthetic recording reports observed values and stays pure', () => {
  const input = structuredClone(synthetic);
  const replay = replayGestureRecording(input);
  assert.equal(replay.ok, false);
  assert.deepEqual(replay.failures.map((f) => [f.code, f.field, f.actual, f.expected]), [
    ['drift', 'area', '1 / 2 / 2 / 3', '1 / 3 / 2 / 4'], ['drift', 'z', 1, 2], ['drift', 'rows', 1, 2],
  ]);
  assert.deepEqual(input, synthetic);
  assert.equal(Object.isFrozen(input.before), false);
  assert.deepEqual(replay.undo, input.before);
  assert.deepEqual(replay.redo, replay.after);
});

test('multi-key movement has one history step only when lifted and dropped as one gesture', () => {
  const keys = [{ key: 'ArrowRight' }, { key: 'ArrowDown' }];
  const recorded = { area: '2 / 2 / 3 / 3', z: 1, rows: 2 };
  const unlifted = replayGestureRecording({ ...synthetic, recorded, action: { kind: 'keyboard', keys } });
  assert.equal(unlifted.ok, false);
  assert.ok(unlifted.failures.some((f) => f.field === 'undo.steps' && f.actual === 2));
  const lifted = replayGestureRecording({
    ...synthetic, recorded, action: { kind: 'keyboard', keys: [{ key: ' ' }, ...keys, { key: 'Enter' }] },
  });
  assert.equal(lifted.ok, true, JSON.stringify(lifted.failures));
  assert.deepEqual(lifted.undo, synthetic.before);
  assert.deepEqual(lifted.redo, lifted.after);
});
