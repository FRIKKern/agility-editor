import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeSurfaceGrid, fitSurfaceGrid } from './surface-grid.js';

/** @param {ReturnType<typeof fitSurfaceGrid>} fit */
const shortfalls = (fit) => fit.findings.map(({ code, path, delta }) => [code, path, delta]);

const panels = Object.freeze([
  Object.freeze({ id: 'intro', span: 12, height: 80 }),
  Object.freeze({ id: 'notes', span: 6, height: 54 }),
  Object.freeze({ id: 'details', span: 6, height: 64 }),
]);

test('1280px Web fits all three panels in order on the 24-column grid', () => {
  const fit = fitSurfaceGrid({ surface: 'web', width: 1280, height: 800 }, panels);
  assert.equal(fit.cols, 24);
  assert.equal(fit.mode, 'grid');
  assert.equal(fit.unit, 'px');
  assert.equal(fit.sheet, null);
  assert.equal(fit.trackWidth, 1280 / 24);
  assert.deepEqual(fit.boxes, [
    { id: 'intro', span: 12, x: 0, y: 0, width: 640, height: 80 },
    { id: 'notes', span: 6, x: 640, y: 0, width: 320, height: 54 },
    { id: 'details', span: 6, x: 960, y: 0, width: 320, height: 64 },
  ]);
  assert.equal(fit.contentHeight, 80);
  assert.deepEqual(fit.findings, []);
});

test('768px Web moves the pair of smaller panels below the full-width intro', () => {
  const fit = fitSurfaceGrid({ surface: 'web', width: 768, height: 700 }, panels);
  assert.equal(fit.cols, 12);
  assert.equal(fit.trackWidth, 64);
  assert.deepEqual(fit.boxes, [
    { id: 'intro', span: 12, x: 0, y: 0, width: 768, height: 80 },
    { id: 'notes', span: 6, x: 0, y: 80, width: 384, height: 54 },
    { id: 'details', span: 6, x: 384, y: 80, width: 384, height: 64 },
  ]);
  assert.equal(fit.contentHeight, 144);
  assert.deepEqual(fit.findings, []);
});

test('375px Web clamps spans to eight tracks and lays the panels out on separate rows', () => {
  const fit = fitSurfaceGrid({ surface: 'web', width: 375, height: 667 }, panels);
  assert.equal(fit.cols, 8);
  assert.equal(fit.trackWidth, 46.875);
  assert.deepEqual(fit.boxes, [
    { id: 'intro', span: 8, x: 0, y: 0, width: 375, height: 80 },
    { id: 'notes', span: 6, x: 0, y: 80, width: 281.25, height: 54 },
    { id: 'details', span: 6, x: 0, y: 134, width: 281.25, height: 64 },
  ]);
  assert.equal(fit.contentHeight, 198);
  assert.deepEqual(fit.findings, []);
});

test('Web chooses columns from safe width at both breakpoint edges', () => {
  const cols = (width, right = 0) =>
    computeSurfaceGrid({ surface: 'web', width, height: 800, insets: { right } }).cols;
  assert.equal(cols(1024), 24);
  assert.equal(cols(1024, 0.5), 12);
  assert.equal(cols(768), 12);
  assert.equal(cols(768, 0.5), 8);
});

test('375px Web accounts for all insets and accepts exact fold and touch boundaries', () => {
  const fit = fitSurfaceGrid({ surface: 'web', width: 375, height: 667,
    insets: { left: 15, right: 8, top: 20, bottom: 17 } }, [
    { id: 'target', span: 1, height: 44, interactive: true },
    { id: 'short-target', span: 1, height: 43.5, interactive: true },
    { id: 'main', height: 586 },
    { id: 'next', height: 24 },
  ]);
  assert.deepEqual(fit.safeArea, { x: 15, y: 20, width: 352, height: 630 });
  assert.equal(fit.foldY, 650);
  assert.equal(fit.minTouchSize, 44);
  assert.deepEqual(fit.boxes.map(({ x, y, width, height }) => [x, y, width, height]), [
    [15, 20, 44, 44], [59, 20, 44, 43.5], [15, 64, 352, 586], [15, 650, 352, 24],
  ]);
  assert.deepEqual(shortfalls(fit), [['touch-height', 'items[1]', 0.5], ['below-fold', 'items[3]', 24]]);
});

test('Web reports both touch deficits for an interactive box and the part extending past the fold', () => {
  const fit = fitSurfaceGrid({ surface: 'web', width: 375, height: 38, insets: { right: 25 } }, [
    { id: 'label', span: 1, height: 32 },
    { id: 'target', span: 1, height: 40, interactive: true },
  ]);
  assert.deepEqual(shortfalls(fit), [
    ['below-fold', 'items[1]', 2], ['touch-width', 'items[1]', 0.25], ['touch-height', 'items[1]', 4],
  ]);
});

for (const width of [600, 375]) {
  test(`${width}px mail collapses every span to its sheet width in source order`, () => {
    const fit = fitSurfaceGrid({ surface: 'mail', width }, panels);
    assert.equal(fit.mode, 'safe-stack');
    assert.equal(fit.cols, 1);
    assert.equal(fit.trackWidth, width);
    assert.equal(fit.foldY, null);
    assert.equal(fit.minTouchSize, null);
    assert.deepEqual(fit.sheet, { x: 0, y: 0, width, height: null });
    assert.deepEqual(fit.boxes, [
      { id: 'intro', span: 1, x: 0, y: 0, width, height: 80 },
      { id: 'notes', span: 1, x: 0, y: 80, width, height: 54 },
      { id: 'details', span: 1, x: 0, y: 134, width, height: 64 },
    ]);
    assert.equal(fit.contentHeight, 198);
    assert.deepEqual(fit.findings, []);
  });
}

test('mail caps the centered sheet within asymmetric safe insets and reports bounded overflow', () => {
  const fit = fitSurfaceGrid({ surface: 'mail', width: 720, height: 220,
    insets: { left: 16, right: 24, top: 12, bottom: 16 } }, panels);
  assert.deepEqual(fit.safeArea, { x: 16, y: 12, width: 680, height: 192 });
  assert.deepEqual(fit.sheet, { x: 56, y: 12, width: 600, height: 192 });
  assert.deepEqual(fit.boxes.map(({ x, y, width }) => [x, y, width]), [
    [56, 12, 600], [56, 92, 600], [56, 146, 600],
  ]);
  assert.deepEqual(shortfalls(fit), [['vertical-overflow', 'items[2]', 6]]);
});

test('375px mail shrinks to inset-adjusted width and fits a short action without a Web touch budget', () => {
  const fit = fitSurfaceGrid({ surface: 'mail', width: 375, insets: { left: 12, right: 8, top: 6 } },
    [{ id: 'action', height: 20, text: 'Open', interactive: true }]);
  assert.deepEqual(fit.sheet, { x: 12, y: 6, width: 355, height: null });
  assert.deepEqual(fit.boxes, [{ id: 'action', span: 1, x: 12, y: 6, width: 355, height: 20 }]);
  assert.deepEqual(fit.findings, []);
});

test('mail reports text clipping in pixels at the inset-adjusted sheet width', () => {
  const fit = fitSurfaceGrid({ surface: 'mail', width: 375, insets: { right: 20 } }, [
    { id: 'token', height: 18, text: 'a'.repeat(45) },
  ]);
  assert.deepEqual(shortfalls(fit), [
    ['text-horizontal-overflow', 'items[0]', 5], ['text-vertical-overflow', 'items[0]', 2],
  ]);
});

for (const [width, height, cols] of [[80, 24, 75], [100, 32, 95], [160, 48, 155]]) {
  test(`${width}x${height} TUI fits whole cell tracks and ends exactly at the safe bottom`, () => {
    const fit = fitSurfaceGrid({ surface: 'tui', width, height, insets: { left: 3, right: 2, top: 1, bottom: 2 } }, [
      { id: 'nav', span: 28, height: 4, interactive: true, text: 'Open item' },
      { id: 'detail', span: 42, height: 3 },
      { id: 'status', height: height - 7 },
    ]);
    assert.equal(fit.unit, 'cell');
    assert.equal(fit.cols, cols);
    assert.equal(fit.trackWidth, 1);
    assert.equal(fit.minTouchSize, null);
    assert.deepEqual(fit.safeArea, { x: 3, y: 1, width: cols, height: height - 3 });
    assert.deepEqual(fit.boxes, [
      { id: 'nav', span: 28, x: 3, y: 1, width: 28, height: 4 },
      { id: 'detail', span: 42, x: 31, y: 1, width: 42, height: 3 },
      { id: 'status', span: cols, x: 3, y: 5, width: cols, height: height - 7 },
    ]);
    assert.equal(fit.contentHeight, height - 3);
    assert.deepEqual(fit.findings, []);
  });
}

test('TUI distinguishes soft wrapping, explicit line breaks and unbreakable wide tokens', () => {
  const fit = fitSurfaceGrid({ surface: 'tui', width: 80, height: 24 }, [
    { id: 'wrap', span: 8, height: 2, text: 'open item next' },
    { id: 'explicit', span: 8, height: 2, text: 'one\ntwo' },
    { id: 'long-token', span: 12, height: 1, text: '界'.repeat(8) },
    { id: 'fits', span: 9, height: 1, text: 'open item' },
    { id: 'wrapped-fit', span: 8, height: 3, text: 'open item next' },
  ]);
  assert.deepEqual(shortfalls(fit), [
    ['text-vertical-overflow', 'items[0]', 1], ['text-wrap', 'items[0]', 2],
    ['text-horizontal-overflow', 'items[2]', 4], ['text-wrap', 'items[4]', 2],
  ]);
});

test('TUI reclamps a full-width pane after insets and reports overflow in cell rows', () => {
  const fit = fitSurfaceGrid({ surface: 'tui', width: 80, height: 24, insets: { right: 2, bottom: 1 } }, [
    { id: 'pane', span: 80, height: 21 },
    { id: 'status', height: 4 },
  ]);
  assert.deepEqual(fit.boxes, [
    { id: 'pane', span: 78, x: 0, y: 0, width: 78, height: 21 },
    { id: 'status', span: 78, x: 0, y: 21, width: 78, height: 4 },
  ]);
  assert.deepEqual(shortfalls(fit), [['vertical-overflow', 'items[1]', 2]]);
});

test('a short pane cannot backfill space on an earlier row', () => {
  const fit = fitSurfaceGrid({ surface: 'tui', width: 80, height: 24 }, [
    { id: 'first', span: 60, height: 5 },
    { id: 'second', span: 70, height: 1 },
    { id: 'third', span: 15, height: 1 },
  ]);
  assert.deepEqual(fit.boxes.map(({ id, x, y }) => [id, x, y]), [
    ['first', 0, 0], ['second', 0, 5], ['third', 0, 6],
  ]);
});

test('fitting does not mutate inputs or reuse result objects between calls', () => {
  const viewport = Object.freeze({ surface: 'web', width: 768, height: 750, insets: Object.freeze({ left: 2 }) });
  const first = fitSurfaceGrid(viewport, panels);
  const second = fitSurfaceGrid(viewport, panels);
  assert.deepEqual(first, second);
  first.safeArea.x = 8;
  first.boxes[0].height = 300;
  assert.equal(second.safeArea.x, 2);
  assert.equal(second.boxes[0].height, 80);
  assert.equal(panels[0].height, 80);
});

test('invalid viewport sizes and insets fail before layout', () => {
  assert.throws(() => computeSurfaceGrid({ surface: 'web', width: 0, height: 667 }), /viewport width/);
  assert.throws(() => computeSurfaceGrid({ surface: 'web', width: 375, height: NaN }), /viewport height/);
  assert.throws(() => computeSurfaceGrid({ surface: 'tui', width: 80.5, height: 24 }), /whole cells/);
  assert.throws(() => computeSurfaceGrid({ surface: 'tui', width: 80, height: 24.5 }), /whole cells/);
  assert.throws(() => computeSurfaceGrid({ surface: 'tui', width: 80, height: 24, insets: { top: 0.5 } }),
    /top inset/);
  assert.throws(() => computeSurfaceGrid({ surface: 'tui', width: 80, height: 24, insets: { left: 80 } }),
    /leave room/);
  assert.throws(() => computeSurfaceGrid({ surface: 'mail', width: 375, height: 100, insets: { bottom: 101 } }),
    /leave room/);
  assert.throws(() => computeSurfaceGrid({ surface: 'mail', width: 375, insets: { bottom: 1 } }), /needs a viewport/);
  assert.throws(() => computeSurfaceGrid({ surface: 'mail', width: 600, insets: { right: -1 } }), /right inset/);
  assert.throws(() => computeSurfaceGrid(/** @type {any} */ ({ surface: 'unknown', width: 600 })), /surface must be/);
});

test('empty, ambiguous and invalid items fail before returning a fit', () => {
  const viewport = /** @type {const} */ ({ surface: 'tui', width: 80, height: 24 });
  assert.throws(() => fitSurfaceGrid(viewport, []), /at least one/);
  assert.throws(() => fitSurfaceGrid(viewport, [{ id: ' ', height: 1 }]), /nonempty ids/);
  assert.throws(() => fitSurfaceGrid(viewport, [panels[0], panels[0]]), /unique/);
  assert.throws(() => fitSurfaceGrid(viewport, [{ id: 'pane', height: 1.5 }]), /item height/);
  assert.throws(() => fitSurfaceGrid(viewport, [{ id: 'pane', height: 1, span: 0 }]), /item span/);
  assert.throws(() => fitSurfaceGrid(viewport, [{ id: 'pane', height: 1, span: 2.5 }]), /item span/);
  const pane = { id: 'pane', height: 1 };
  assert.throws(() => fitSurfaceGrid(viewport, [{ ...pane, text: /** @type {any} */ (1) }]), /item text/);
  assert.throws(() => fitSurfaceGrid(viewport, [{ ...pane, interactive: /** @type {any} */ (1) }]),
    /interactive/);
});
