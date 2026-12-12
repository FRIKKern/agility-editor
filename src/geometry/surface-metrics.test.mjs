import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditSpineTypographyBudget, compareSurfaceDensity, measureSurfaceMetrics } from './surface-metrics.js';

const block = (fields = {}) => ({ id: 'copy', type: 'paragraph', x: 0, y: 0, width: 80, height: 20, ...fields });
const projection = (...blocks) => ({ blocks });
const spine = () => ({
  surfaces: {
    tui: projection(block({ text: 'Some copy', height: 2 })),
    mail: projection(block({ text: 'Some copy' })),
    web: projection(block({ text: 'Some copy' })),
  },
});
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} vs ${expected}`);

test('Web measures text and overlapping layout', () => {
  const metrics = measureSurfaceMetrics(projection(
    block({ text: 'ab cd', height: 30 }),
    block({ id: 'image', type: 'image', x: 40, y: 10, width: 40 }),
    block({ id: 'later', type: 'image', y: 100 }),
    block({ id: 'hidden', text: 'q'.repeat(100), visible: false, width: 200 }),
  ), { surface: 'web', width: 100, height: 100 });
  assert.equal(metrics.maxColumns, 5);
  near(metrics.columnOccupancy, 0.4);
  near(metrics.foldUtilization, 0.24);
  near(metrics.textDensity, 0.08);
  near(metrics.whitespaceDensity, 0.92);
  assert.deepEqual(metrics.blocks.map(({ id }) => id), ['copy', 'image', 'later']);
  assert.equal(metrics.verticalOverflow, true);
});

test('text footprints union overlaps and clip against block and viewport bounds', () => {
  const metrics = measureSurfaceMetrics(projection(
    block({ id: 'origin', x: -4, width: 16, text: 'ab' }),
    block({ id: 'overlap', x: 8, width: 16, height: 10, text: 'cd' }),
  ), { width: 40, height: 20 });
  near(metrics.foldUtilization, 0.45);
  near(metrics.textDensity, 0.45);
  assert.equal(metrics.horizontalOverflow, true);
  assert.equal(metrics.textClipping, true);
  assert.equal(metrics.blocks[0].textClipping, false);
});

test('heading advances wrap at block width and can clip vertically', () => {
  const title = block({ heading: 'aa bb', text: 'fallback', width: 24, height: 55 });
  assert.deepEqual(measureSurfaceMetrics(projection(title)).blocks[0], {
    id: 'copy', columns: 2, lineCount: 2, horizontalOverflow: false, verticalOverflow: false, textClipping: true,
  });
});

test('Email normalizes mail and applies the 600px budget inside a centered sheet', () => {
  const state = { surfaces: { mail: projection(block({ x: 100, width: 600, text: 'q'.repeat(75) })) } };
  const email = measureSurfaceMetrics(state, { surface: 'email', width: 800, height: 100 });
  assert.deepEqual(email, measureSurfaceMetrics(state, { surface: 'mail', width: 800, height: 100 }));
  assert.deepEqual(email.widthBudgets, [{ limit: 600, overflow: false }]);
  near(email.textDensity, 0.2);

  state.surfaces.mail.blocks[0] = block({ x: 100, width: 600, text: 'q'.repeat(76) });
  const past = measureSurfaceMetrics(state, { surface: 'email', width: 800 });
  assert.deepEqual(past.widthBudgets, [{ limit: 600, overflow: true }]);
  assert.equal(email.maxColumns, 75);

  const narrow = measureSurfaceMetrics(projection(block({ width: 401 })), { surface: 'mail', width: 400 });
  assert.equal(narrow.horizontalOverflow, true);
  assert.deepEqual(narrow.widthBudgets, [{ limit: 600, overflow: false }]);
});

test('TUI checks both column budgets and counts wide glyphs', () => {
  for (const [width, narrow, wide] of [[80, false, false], [81, true, false], [120, true, false], [121, true, true]]) {
    const result = measureSurfaceMetrics(projection(block({ width, height: 1 })), { surface: 'tui', width: 160 });
    assert.deepEqual(result.widthBudgets, [{ limit: 80, overflow: narrow }, { limit: 120, overflow: wide }]);
    assert.equal(result.horizontalOverflow, false);
  }
  const result = measureSurfaceMetrics(projection(block({ height: 1, text: '界'.repeat(41) })), { surface: 'tui' });
  assert.equal(result.maxColumns, 82);
  assert.equal(result.columnOccupancy, 1);
  assert.equal(result.horizontalOverflow, true);
  assert.equal(result.textClipping, true);
  assert.deepEqual(result.widthBudgets.map(({ overflow }) => overflow), [true, false]);
  near(result.textDensity, 1 / 24);
});

test('density deltas are signed with an inclusive tolerance', () => {
  const web = measureSurfaceMetrics(projection(block({ text: 'ab' })), { width: 80, height: 40 });
  const tui = measureSurfaceMetrics(projection(block({ width: 16, height: 2, text: 'ab' })),
    { surface: 'tui', width: 16, height: 4 });
  const comparison = compareSurfaceDensity(web, tui);
  assert.equal(comparison.surface, 'tui');
  near(comparison.deltas.columnOccupancy, -0.075);
  near(comparison.deltas.foldUtilization, 0);
  near(comparison.deltas.textDensity, -0.06875);
  assert.equal(comparison.withinTolerance, true);
  assert.equal(compareSurfaceDensity(web, tui, { tolerance: 0.075 }).withinTolerance, true);
  assert.equal(compareSurfaceDensity(web, tui, { tolerance: 0.07 }).withinTolerance, false);
  const mail = { ...web, surface: 'mail', textDensity: 0.25 };
  assert.equal(compareSurfaceDensity(web, mail).surface, 'email');
});

test('audit orders findings and preserves inputs', () => {
  const input = spine();
  assert.equal(auditSpineTypographyBudget(input).ok, true);
  input.surfaces.mail.blocks[0] = block({ width: 601, text: 'q'.repeat(76) });
  input.surfaces.tui.blocks[0] = block({ width: 121, height: 0, text: 't' });
  const before = structuredClone(input);
  const options = { surfaces: { mail: { maxLineLength: 70 }, tui: { width: 120 } }, tolerance: 0 };
  const report = auditSpineTypographyBudget(input, options);
  assert.equal(report.ok, false);
  assert.deepEqual(Object.keys(report.surfaces), ['web', 'email', 'tui']);
  assert.deepEqual(report.comparisons.map(({ surface }) => surface), ['email', 'tui']);
  assert.deepEqual(report.findings.map(({ surface, code, blockId }) => [surface, code, blockId]), [
    ['email', 'line-length', 'copy'], ['email', 'horizontal-overflow', 'copy'], ['email', 'text-clipping', 'copy'],
    ['email', 'width-budget', undefined], ['tui', 'horizontal-overflow', 'copy'], ['tui', 'text-clipping', 'copy'],
    ['tui', 'width-budget', undefined], ['tui', 'width-budget', undefined],
  ]);
  assert.deepEqual(report, auditSpineTypographyBudget(input, options));
  assert.deepEqual(input, before);
});

test('invalid surface IDs, duplicate aliases and missing projections throw', () => {
  for (const value of [null, 'print', 'WEB', 1, Symbol('surface')]) {
    assert.throws(() => measureSurfaceMetrics(projection(), { surface: value }), RangeError);
  }
  const input = spine();
  const both = { surfaces: { ...input.surfaces, email: projection() } };
  assert.throws(() => measureSurfaceMetrics(both), /conflicting mail and email/);
  assert.throws(() => auditSpineTypographyBudget(input, { surfaces: { email: {}, mail: {} } }), RangeError);
  assert.throws(() => auditSpineTypographyBudget(input, { surfaces: { print: {} } }), RangeError);
  assert.throws(() => auditSpineTypographyBudget(input, { surfaces: { web: null } }), TypeError);
  assert.throws(() => auditSpineTypographyBudget({ surfaces: { web: projection() } }), /missing email projection/);
});

test('malformed viewport specs, block dimensions and ratio inputs throw', () => {
  for (const value of [NaN, Infinity, -1, '80', null, 0, Number.MAX_VALUE]) {
    assert.throws(() => measureSurfaceMetrics(projection(), { width: value }), RangeError);
    assert.throws(() => measureSurfaceMetrics(projection(), { height: value }), RangeError);
    assert.throws(() => measureSurfaceMetrics(projection(), { maxLineLength: value }), RangeError);
    if (value !== 0) assert.throws(() => measureSurfaceMetrics(projection(block({ width: value }))), RangeError);
  }
  assert.throws(() => measureSurfaceMetrics(projection(block({ x: Infinity }))), RangeError);
  assert.throws(() => measureSurfaceMetrics(projection(), { surface: 'tui', width: 80.5 }), RangeError);
  assert.throws(() => measureSurfaceMetrics(projection(block({ x: 0.5 })), { surface: 'tui' }), RangeError);
  for (const fields of [{ id: '' }, { type: false }, { heading: {} }, { text: 5 }, { visible: 'yes' }]) {
    assert.throws(() => measureSurfaceMetrics(projection(block(fields))), TypeError);
  }
  assert.throws(() => measureSurfaceMetrics(projection(block(), block())), /unique/);
  const web = measureSurfaceMetrics(projection());
  const tui = measureSurfaceMetrics(projection(), { surface: 'tui' });
  assert.equal(web.textDensity, 0);
  for (const value of [NaN, Infinity, -1, 1.1, '0.1', null, {}]) {
    assert.throws(() => compareSurfaceDensity(web, tui, { tolerance: value }), RangeError);
    assert.throws(() => compareSurfaceDensity(web, { ...tui, textDensity: value }), RangeError);
  }
  assert.throws(() => compareSurfaceDensity(web, web), RangeError);
});

test('rejects accessor inputs without invoking them', () => {
  let reads = 0;
  const accessor = (obj, key) => Object.defineProperty(obj, key, { get() { reads++; throw new Error('accessed'); } });
  const web = measureSurfaceMetrics(projection());
  const tui = measureSurfaceMetrics(projection(), { surface: 'tui' });
  const checks = [
    () => measureSurfaceMetrics(accessor({}, 'surfaces')),
    () => measureSurfaceMetrics({ surfaces: accessor({}, 'web') }),
    () => measureSurfaceMetrics(accessor({}, 'blocks')),
    () => measureSurfaceMetrics({ blocks: [accessor(block(), 'content')] }),
    () => measureSurfaceMetrics({ blocks: accessor([block()], 0) }),
    () => measureSurfaceMetrics(projection(), accessor({}, 'width')),
    () => compareSurfaceDensity(accessor({ ...web }, 'textDensity'), tui),
    () => compareSurfaceDensity(web, tui, accessor({}, 'tolerance')),
    () => auditSpineTypographyBudget(spine(), { surfaces: { mail: accessor({}, 'maxLineLength') } }),
  ];
  for (const check of checks) assert.throws(check, /own data property/);
  assert.equal(reads, 0);
});

test('accepts plain records and ignores inherited fields', () => {
  const exotic = Object.create({ blocks: [] });
  assert.throws(() => measureSurfaceMetrics(exotic), /plain object/);
  assert.throws(() => measureSurfaceMetrics(projection(Object.create(block()))), /plain object/);
  assert.throws(() => measureSurfaceMetrics(projection(), new Date()), /plain object/);
  const nullRecord = (fields) => Object.assign(Object.create(null), fields);
  assert.equal(measureSurfaceMetrics(nullRecord({ blocks: [nullRecord(block())] }), nullRecord({})).surface, 'web');
  let reads = 0;
  Object.defineProperty(Object.prototype, 'text', { get() { reads++; return 'inherited'; }, configurable: true });
  try {
    assert.equal(measureSurfaceMetrics(projection(block())).maxColumns, 0);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'text');
  }
  assert.equal(reads, 0);
});

test('rejects sparse arrays, disguised holes and Array subclasses', () => {
  class Blocks extends Array {}
  const huge = new Array(1e6);
  huge[0] = block();
  const gap = Object.assign([block(), , block({ id: 'last' })], { extra: block() });
  for (const blocks of [huge, Array(2), gap, new Blocks(block()), { 0: block(), length: 1 }]) {
    assert.throws(() => measureSurfaceMetrics({ blocks }), /dense|standard array|plain object/);
  }
});

test('all output objects and arrays are frozen', () => {
  const report = auditSpineTypographyBudget(spine(), { surfaces: { mail: { maxLineLength: 2 } } });
  const metrics = measureSurfaceMetrics(spine());
  const comparison = compareSurfaceDensity(metrics, report.surfaces.tui);
  const check = (entry) => {
    if (entry && typeof entry === 'object') {
      assert.ok(Object.isFrozen(entry));
      Object.values(entry).forEach(check);
    }
  };
  [report, metrics, comparison].forEach(check);
  assert.throws(() => { metrics.blocks[0].columns = 0; }, TypeError);
  assert.throws(() => { report.findings.pop(); }, TypeError);
  assert.throws(() => { comparison.deltas.textDensity = 1; }, TypeError);
});
