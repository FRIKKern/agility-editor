import assert from 'node:assert/strict';
import test from 'node:test';
import { auditTextMeasure, solveTextColumns } from './text-columns.js';

test('Web solves desktop, tablet and mobile columns', () => {
  for (const [width, count, gutter, track, start] of [
    [1440, 3, 24, 464, 0],
    [1280, 3, 24, 1232 / 3, 0],
    [1024, 2, 24, 500, 0],
    [768, 2, 16, 376, 0],
    [767.5, 1, 0, 600, 83.75],
    [360, 1, 0, 360, 0],
  ]) {
    const layout = solveTextColumns({ surface: 'web', width });
    assert.equal(layout.unit, 'px');
    assert.equal(layout.gutter, gutter);
    assert.deepEqual(layout.columns, Array.from({ length: count }, (_, i) => ({
      x: start + i * (track + gutter), width: track, measureCh: track / 8,
    })));
    assert.deepEqual(auditTextMeasure(layout).findings, []);
  }
});

test('Email stacks and caps the sheet, with mail as an alias', () => {
  for (const [width, sheetWidth, x] of [[800, 600, 100], [600, 600, 0], [320, 320, 0]]) {
    const layout = solveTextColumns({ surface: 'email', width, maxColumns: 3 });
    assert.deepEqual(solveTextColumns({ surface: 'mail', width }), layout);
    assert.equal(layout.surface, 'email');
    assert.deepEqual(layout.container, { x, width: sheetWidth });
    assert.deepEqual(layout.columns, [{ x, width: sheetWidth, measureCh: sheetWidth / 8 }]);
    assert.deepEqual(auditTextMeasure(layout).findings.map(({ code }) => code),
      width === 320 ? ['measure-too-narrow'] : []);
  }
});

test('terminal widths, offsets and gutters have no cell drift', () => {
  const cases = /** @type {const} */ ([
    [161, [52, 52, 51], [0, 55, 110], 3],
    [160, [52, 51, 51], [0, 55, 109], 3],
    [159, [51, 51, 51], [0, 54, 108], 3],
    [100, [49, 48], [0, 52], 3],
    [80, [75], [2], 0],
  ]);
  for (const [width, tracks, positions, gap] of cases) {
    const layout = solveTextColumns({ surface: 'tui', width });
    assert.equal(layout.unit, 'cell');
    assert.equal(layout.gutter, gap);
    assert.deepEqual(layout.columns, tracks.map((track, i) => ({ x: positions[i], width: track, measureCh: track })));
    const last = layout.columns.at(-1);
    const right = width - (last.x + last.width);
    assert.ok(Math.abs(right - positions[0]) <= 1);
    assert.deepEqual(auditTextMeasure(layout).findings, []);
  }
});

test('terminal splits stay exact at the safe integer limit', () => {
  const width = Number.MAX_SAFE_INTEGER;
  const layout = solveTextColumns({ surface: 'tui', width, targetCh: width / 3, maxCh: width });
  assert.equal(layout.columns.length, 3);
  let x = 0;
  for (const column of layout.columns) {
    assert.equal(column.x, x);
    assert.ok(Number.isSafeInteger(column.width));
    x += column.width;
    if (column !== layout.columns.at(-1)) x += layout.gutter;
  }
  assert.equal(x, width);
});

test('custom measure and gutter settings constrain the plan', () => {
  const layout = solveTextColumns({
    surface: 'web', width: 1440, chWidth: 7.5, minCh: 50, targetCh: 90, maxCh: 70, maxColumns: 2, gutter: 30,
  });
  assert.equal(layout.targetCh, 70);
  assert.equal(layout.gutter, 30);
  assert.deepEqual(layout.columns, [{ x: 180, width: 525, measureCh: 70 }, { x: 735, width: 525, measureCh: 70 }]);
  const constrained = solveTextColumns({ surface: 'web', width: 1440, gutter: 1440 });
  assert.deepEqual(constrained.columns, [{ x: 420, width: 600, measureCh: 75 }]);
  const capped = solveTextColumns({ surface: 'web', width: 700, chWidth: 8.1, maxCh: 61.3 });
  assert.deepEqual(auditTextMeasure(capped).findings, []);
});

test('audits measure limits and spill in surface units', () => {
  const report = auditTextMeasure({
    surface: 'tui', width: 130, columns: [
      { x: 0, width: 45, lines: [{ ch: 45, words: 8 }] },
      { x: 45, width: 75, lines: [{ ch: 76, words: 8 }] },
      { x: 121, width: 44 },
    ],
  });
  assert.deepEqual(report.findings.map(({ code, path, delta }) => [code, path, delta]), [
    ['measure-too-wide', 'columns[1].lines[0]', undefined],
    ['column-overflow', 'columns[1].lines[0]', 1],
    ['measure-too-narrow', 'columns[2]', undefined],
    ['horizontal-overflow', 'columns[2]', 35],
  ]);
  const overflow = auditTextMeasure({
    surface: 'web', width: 600, columns: [{ x: 0, width: 600, lines: ['x'.repeat(76)] }],
  });
  assert.deepEqual(overflow.findings.map(({ code, delta }) => [code, delta]),
    [['measure-too-wide', undefined], ['column-overflow', 8], ['horizontal-overflow', 8]]);
  const wide = auditTextMeasure({ surface: 'web', width: 800, columns: [{ x: 0, width: 601 }] });
  assert.deepEqual(wide.findings.map(({ code }) => code), ['measure-too-wide']);
});

test('Email audit checks both edges of the centered sheet', () => {
  const report = auditTextMeasure({
    surface: 'mail', width: 800, columns: [{ x: 99.5, width: 600 }, { x: 101, width: 600 }],
  });
  assert.equal(report.surface, 'email');
  assert.deepEqual(report.findings.map(({ code, delta }) => [code, delta]),
    [['horizontal-overflow', 0.5], ['horizontal-overflow', 1]]);
});

test('composed lines preserve graphemes and nonbreaking words', () => {
  const lines = ['漢字   👩🏽‍💻 e\u0301', 'one\u00a0two', ''];
  const report = auditTextMeasure({
    surface: 'tui', width: 80, columns: [{ x: 0, width: 60, lines }],
  });
  assert.deepEqual(report.columns[0].lines, [{ ch: 9, words: 3 }, { ch: 7, words: 1 }, { ch: 0, words: 0 }]);
  assert.deepEqual(report.findings.map(({ code, path }) => [code, path]),
    [['orphan-word', 'columns[0].lines[1]']]);
});

test('audits one-word lines and trailing columns when content is supplied', () => {
  const report = auditTextMeasure({
    surface: 'web', width: 1600, columns: [
      { x: 0, width: 400, lines: ['a pair', 'another pair', 'last'] },
      { x: 400, width: 400, lines: ['a short line'] },
      { x: 800, width: 400, lines: [] },
      { x: 1200, width: 400 },
    ],
  });
  assert.deepEqual(report.findings.map(({ code, path }) => [code, path]), [
    ['orphan-word', 'columns[0].lines[2]'],
    ['orphan-column', 'columns[1]'],
    ['orphan-column', 'columns[2]'],
  ]);
  const first = { x: 0, width: 400, lines: ['short text'] };
  const second = { x: 400, width: 400, lines: ['solo'] };
  const paired = auditTextMeasure({ surface: 'web', width: 800, columns: [first, second] });
  assert.deepEqual(paired.findings.map(({ code }) => code), ['orphan-word', 'orphan-column']);
  assert.deepEqual(auditTextMeasure({ surface: 'web', width: 400, columns: [{ ...second, x: 0 }] }).findings, []);
});

/** @param {unknown} value */
function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('reports are deterministic, deeply frozen, and independent of the mutable source', () => {
  const request = { surface: 'web', width: 400, columns: [{ x: 0, width: 400, lines: [{ ch: 80, words: 1 }] }] };
  const layout = solveTextColumns(request);
  const report = auditTextMeasure(request);
  assert.deepEqual(solveTextColumns(request), layout);
  assert.deepEqual(auditTextMeasure(request), report);
  assertFrozen(layout);
  assertFrozen(report);
  request.columns[0].lines[0].ch = 20;
  assert.equal(report.columns[0].lines[0].ch, 80);
});

test('rejects invalid surfaces, numeric parameters, geometry and line metrics without coercion', () => {
  for (const patch of [
    { surface: 'print' }, { width: Infinity }, { width: 0 }, { width: '600' }, { width: 600.1, surface: 'tui' },
    { gutter: -1 }, { gutter: 1.2, surface: 'tui' }, { maxColumns: 0 }, { maxColumns: 1.5 },
    { minCh: 76 }, { minCh: null }, { maxCh: NaN }, { targetCh: 0 },
    { chWidth: 0 }, { chWidth: 2, surface: 'tui' },
  ]) assert.throws(() => solveTextColumns({ surface: 'web', width: 600, ...patch }), RangeError);
  for (const patch of [
    { x: 0.5 }, { width: 0 }, { width: 45.5 }, { lines: [{ ch: 1.5, words: 1 }] },
    { lines: [{ ch: 0, words: 1 }] }, { lines: [{ ch: 20, words: -1 }] },
  ]) assert.throws(() => auditTextMeasure({
    surface: 'tui', width: 80, columns: [{ x: 0, width: 60, ...patch }],
  }), RangeError);
  for (const columns of [[], null, [{ x: 0, width: 60, lines: null }], [{ x: 0, width: 60, lines: ['a\nb'] }]]) {
    assert.throws(() => auditTextMeasure({ surface: 'tui', width: 80, columns }), TypeError);
  }
});

test('rejects accessors without invoking getters', () => {
  let reads = 0;
  const get = () => { reads += 1; throw new Error('getter ran'); };
  const options = { surface: 'web', width: 600 };
  const column = { x: 0, width: 500, lines: [{ ch: 55, words: 2 }] };
  for (const key of ['surface', 'width', 'chWidth', 'minCh', 'maxCh', 'targetCh', 'gutter', 'maxColumns']) {
    assert.throws(() => solveTextColumns(Object.defineProperty({ ...options }, key, { get })), TypeError);
  }
  const input = { ...options, columns: [column] };
  assert.throws(() => auditTextMeasure(Object.defineProperty(input, 'columns', { get })), TypeError);
  for (const key of ['x', 'width', 'lines']) {
    const columns = [Object.defineProperty({ ...column }, key, { get })];
    assert.throws(() => auditTextMeasure({ ...options, columns }), TypeError);
  }
  for (const key of ['ch', 'words']) {
    const line = Object.defineProperty({ ...column.lines[0] }, key, { get });
    assert.throws(() => auditTextMeasure({ ...options, columns: [{ ...column, lines: [line] }] }), TypeError);
  }
  const columns = Object.defineProperty([column], '0', { get });
  const lines = Object.defineProperty(column.lines, '0', { get });
  assert.throws(() => auditTextMeasure({ ...options, columns }), TypeError);
  assert.throws(() => auditTextMeasure({ ...options, columns: [{ ...column, lines }] }), TypeError);
  assert.equal(reads, 0);
});

test('accepts plain and null prototypes only', () => {
  class ForeignList extends Array {}
  const options = { surface: 'web', width: 600 };
  const column = { x: 0, width: 500, lines: [{ ch: 55, words: 2 }] };
  assert.throws(() => solveTextColumns(Object.create(options)), TypeError);
  assert.throws(() => solveTextColumns(Object.assign(Object.setPrototypeOf([], null), options)), TypeError);
  for (const columns of [
    new ForeignList(column),
    [Object.create(column)],
    [{ ...column, lines: [Object.create(column.lines[0])] }],
  ]) assert.throws(() => auditTextMeasure({ ...options, columns }), TypeError);
  const plain = (value) => Object.assign(Object.create(null), value);
  const columns = [plain({ ...column, lines: column.lines.map(plain) })];
  const report = auditTextMeasure(plain({ ...options, columns }));
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.columns[0].lines, column.lines);
});

test('ignores inherited options and rejects sparse lists', () => {
  let reads = 0;
  const get = () => { reads += 1; return 30; };
  const options = { surface: 'web', width: 600 };
  const column = { x: 0, width: 500 };
  Object.defineProperty(Object.prototype, 'maxCh', { configurable: true, get });
  try {
    assert.equal(solveTextColumns(options).maxCh, 75);
    assert.equal(auditTextMeasure({ ...options, columns: [column] }).maxCh, 75);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'maxCh');
  }
  const columns = [column];
  columns.length = 2;
  const lines = ['some text'];
  lines.length = 2;
  let columnError, lineError;
  Object.defineProperty(Array.prototype, '1', { configurable: true, get });
  try {
    try { auditTextMeasure({ ...options, columns }); } catch (error) { columnError = error; }
    try { auditTextMeasure({ ...options, columns: [{ ...column, lines }] }); } catch (error) { lineError = error; }
  } finally {
    Reflect.deleteProperty(Array.prototype, '1');
  }
  assert.match(columnError?.message, /columns\[1\] must be an own data value/);
  assert.match(lineError?.message, /lines\[1\] must be an own data value/);
  assert.equal(reads, 0);
});
