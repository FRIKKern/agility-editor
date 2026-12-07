import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiFrame } from '../ops/tui-render.js';
import { applyTuiPatch, diffTuiFrames, summarizeTuiDiff } from './tui-diff.js';

/** @typedef {import('./tui-diff.js').Cell} Cell */
/** @typedef {import('./tui-diff.js').TuiFrame} TuiFrame */
/** @typedef {import('./tui-diff.js').TuiPatch} TuiPatch */

/** @param {number} cols @param {number} rows */
function blank(cols, rows) {
  /** @type {Cell[][]} */ const cells = Array.from({ length: rows }, () => Array(cols).fill(' '));
  return { viewport: { cols, rows }, cells };
}

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

for (const [cols, rows] of [[80, 24], [120, 40], [37, 11]]) {
  test(`replays a Stage 2 refinement of a Stage 1 TUI frame at ${cols}x${rows}`, () => {
    const grid = blank(cols, rows);
    const text = renderTuiFrame([{ id: 'feature', title: 'Feature' }], { cols });
    text.split('\n').forEach((line, row) => { grid.cells[row] = Array.from(line); });
    const stage1 = freeze({ ...grid, surface: /** @type {const} */ ('tui'), stage: 1, focus: { row: 1, col: 2 } });
    const stage2 = structuredClone(stage1);
    stage2.stage = 2;
    stage2.cells[0][2] = '╍';
    stage2.cells[0][3] = '╍';
    stage2.cells[0][5] = '╍';
    stage2.cells[rows - 1][cols - 1] = { glyph: '▀', style: { foreground: 'accent', background: 'panel' } };
    freeze(stage2);

    const patch = freeze(diffTuiFrames(stage1, stage2));
    assert.deepEqual(diffTuiFrames(stage1, stage2), patch);
    assert.deepEqual(patch.runs, [
      { row: 0, col: 2, cells: ['╍', '╍'] },
      { row: 0, col: 5, cells: ['╍'] },
      { row: rows - 1, col: cols - 1, cells: [stage2.cells[rows - 1][cols - 1]] },
    ]);
    assert.deepEqual(summarizeTuiDiff(patch), {
      totalCells: cols * rows, changedCells: 4, changedRows: 2, runCount: 3, metadataChanged: true, empty: false,
    });

    const applied = applyTuiPatch(stage1, JSON.parse(JSON.stringify(patch)));
    assert.deepEqual(applied, stage2);
    assert.deepEqual(applyTuiPatch(applied, patch), stage2);
    assert.deepEqual(diffTuiFrames(applied, stage2), { viewport: grid.viewport, runs: [] });
    assert.deepEqual(applyTuiPatch(applied, diffTuiFrames(stage2, stage1)), stage1);
  });
}

test('all small grid masks write only changed cells with the fewest row runs', () => {
  const base = freeze(blank(4, 2));
  for (let mask = 0; mask < 256; mask++) {
    const target = blank(4, 2);
    const changed = new Set();
    let expectedRuns = 0;
    for (let i = 0; i < 8; i++) {
      if (!(mask & (1 << i))) continue;
      const row = Math.floor(i / 4), col = i % 4;
      target.cells[row][col] = 'x';
      changed.add(i);
      if (col === 0 || !changed.has(i - 1)) expectedRuns++;
    }
    const patch = diffTuiFrames(base, target);
    const writes = patch.runs.flatMap(({ row, col, cells }) => cells.map((_, i) => row * 4 + col + i));
    assert.deepEqual(writes, [...changed], `mask ${mask}`);
    assert.equal(patch.runs.length, expectedRuns, `mask ${mask}`);
    assert.deepEqual(applyTuiPatch(base, patch), target, `mask ${mask}`);
  }
});

test('compares cell styling structurally, redraws style-only changes, and clears cells with spaces', () => {
  const prev = { ...blank(3, 1), cells: [[
    { glyph: 'e\u0301', style: { emphasis: 'strong', tone: 'accent' } }, { glyph: '▀', tone: 'muted' }, 'x',
  ]] };
  const next = { ...blank(3, 1), cells: [[
    { style: { tone: 'accent', emphasis: 'strong' }, glyph: 'e\u0301' }, { tone: 'accent', glyph: '▀' }, ' ',
  ]] };
  const patch = diffTuiFrames(prev, next);
  assert.deepEqual(patch.runs, [{ row: 0, col: 1, cells: [{ glyph: '▀', tone: 'accent' }, ' '] }]);
  assert.deepEqual(applyTuiPatch(prev, patch), next);
});

test('identical frames produce an empty patch and summary, regardless of record key order', () => {
  const base = { ...blank(1, 1), focus: { row: 0, col: 0 }, note: { a: true, b: false } };
  const same = { note: { b: false, a: true }, focus: { col: 0, row: 0 }, ...blank(1, 1) };
  const patch = diffTuiFrames(base, same);
  assert.deepEqual(patch, { viewport: { cols: 1, rows: 1 }, runs: [] });
  assert.deepEqual(summarizeTuiDiff(patch), {
    totalCells: 1, changedCells: 0, changedRows: 0, runCount: 0, metadataChanged: false, empty: true,
  });
  assert.deepEqual(applyTuiPatch(base, patch), same);
});

test('metadata-only patches keep selection direction and support both email surface spellings', () => {
  const viewport = blank(4, 2);
  const first = { row: 0, col: 0 }, last = { row: 1, col: 3 };
  const legacy = freeze({ ...viewport, surface: /** @type {const} */ ('mail'), focus: first,
    selection: { anchor: last, focus: first } });
  const canonical = freeze({ ...viewport, surface: /** @type {const} */ ('email'), focus: last,
    selection: { anchor: first, focus: last } });
  for (const [before, after] of [[legacy, canonical], [canonical, legacy]]) {
    const patch = diffTuiFrames(before, after);
    assert.deepEqual(patch.runs, []);
    assert.deepEqual(summarizeTuiDiff(patch), {
      totalCells: 8, changedCells: 0, changedRows: 0, runCount: 0, metadataChanged: true, empty: false,
    });
    assert.deepEqual(applyTuiPatch(before, patch), after);
  }
  const cleared = { ...viewport, focus: null, selection: null };
  assert.deepEqual(applyTuiPatch(legacy, diffTuiFrames(legacy, cleared)), cleared);
  assert.deepEqual(applyTuiPatch(cleared, diffTuiFrames(cleared, viewport)), viewport);
});

test('patches and applied frames are detached from both input grids and metadata', () => {
  const same = { glyph: 'A', style: { tone: 'muted' } };
  const changed = { glyph: 'B', style: { tone: 'accent' } };
  const before = { ...blank(2, 1), cells: [[same, ' ']], focus: { row: 0, col: 0 } };
  const after = { ...before, cells: [[same, changed]], focus: { row: 0, col: 1 } };
  const patch = diffTuiFrames(before, after);
  const applied = applyTuiPatch(before, patch);
  assert.deepEqual(applied, after);
  assert.notStrictEqual(patch.runs[0].cells[0], changed);
  assert.notStrictEqual(patch.metadata.focus, after.focus);
  assert.notStrictEqual(applied.cells[0][0], same);
  assert.notStrictEqual(applied.cells[0][1], patch.runs[0].cells[0]);
  assert.notStrictEqual(applied.focus, patch.metadata.focus);
  same.style.tone = 'changed';
  changed.style.tone = 'changed';
  after.focus.col = 0;
  assert.deepEqual(applied.cells, [[
    { glyph: 'A', style: { tone: 'muted' } }, { glyph: 'B', style: { tone: 'accent' } },
  ]]);
  assert.deepEqual(applied.focus, { row: 0, col: 1 });
});

test('rejects invalid dimensions, mismatched viewports and malformed grids', () => {
  const base = blank(3, 2);
  for (const frame of [blank(2, 3), blank(3, 1), blank(4, 2)]) {
    assert.throws(() => diffTuiFrames(base, frame), /viewport dimensions differ/);
    assert.throws(() => applyTuiPatch(base, diffTuiFrames(frame, frame)), /viewport dimensions differ/);
  }
  for (const viewport of [{ cols: 0, rows: 2 }, { cols: 3, rows: 1.5 }, { cols: 3, rows: -1 }]) {
    assert.throws(() => diffTuiFrames(base, { ...base, viewport }), /positive integer viewport dimensions/);
  }
  for (const cells of [[['a']], [['a'], ['b']], [Array(3), base.cells[1]], [[{}, ' ', ' '], base.cells[1]]]) {
    const frame = /** @type {TuiFrame} */ ({ ...base, cells });
    assert.throws(() => diffTuiFrames(base, frame), /nextFrame\.cells/);
  }
});

test('rejects invalid focus and selection coordinates in input frames and patches', () => {
  const base = blank(3, 2);
  const first = { row: 0, col: 0 };
  for (const point of [{ row: 2, col: 0 }, { row: 0, col: 3 }, { row: -1, col: 0 }, { row: 0, col: 0.5 }]) {
    const badFocus = { ...base, focus: point };
    assert.throws(() => diffTuiFrames(badFocus, base), /prevFrame\.focus.*outside the viewport/);
    assert.throws(() => diffTuiFrames(base, badFocus), /nextFrame\.focus.*outside the viewport/);
    assert.throws(() => diffTuiFrames(base, { ...base, selection: { anchor: point, focus: first } }),
      /nextFrame\.selection\.anchor.*outside the viewport/);
    assert.throws(() => applyTuiPatch(base, {
      ...diffTuiFrames(base, base), metadata: { selection: { anchor: first, focus: point } },
    }), /patch\.metadata\.selection\.focus.*outside the viewport/);
  }
  const missingFocus = /** @type {unknown} */ ({ ...base, selection: { anchor: first } });
  assert.throws(() => diffTuiFrames(base, /** @type {TuiFrame} */ (missingFocus)),
    /selection\.focus.*expected a cell coordinate/);
});

test('rejects malformed runs before applying or summarizing them', () => {
  const base = freeze(blank(4, 2));
  const first = { row: 0, col: 0, cells: ['x', 'y'] };
  const cases = [
    { runs: [{ ...first, col: 3 }], error: /run is outside the viewport/ },
    { runs: [{ ...first, row: 2 }], error: /run is outside the viewport/ },
    { runs: [{ ...first, cells: [] }], error: /nonempty cell run/ },
    { runs: [first, { ...first, col: 1 }], error: /runs must be in row order/ },
    { runs: [first, { ...first, col: 2 }], error: /runs must be in row order/ },
    { runs: [{ ...first, row: 1 }, first], error: /runs must be in row order/ },
  ];
  for (const { runs, error } of cases) {
    /** @type {TuiPatch} */ const patch = { viewport: base.viewport, runs };
    assert.throws(() => applyTuiPatch(base, patch), error);
    assert.throws(() => summarizeTuiDiff(patch), error);
  }
  assert.deepEqual(base, blank(4, 2));
});
