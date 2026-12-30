import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { areaToRect, gridSnapshot, selectFrame } from './breakpoints.js';
import { fitSurfaceGrid } from './surface-grid.js';
import { analyzeReadingOutline, TIER1_READING_WIDTHS } from './reading-outline.js';

const body = (id) => ({ id, type: 'paragraph' });
const heading = (id, level) => ({ id, type: 'heading', level, heading: 'Guide' });
const box = (id, x, y, width = 10, height = 10) => ({ id, x, y, width, height });
const stack = (...ids) => ids.map((id, index) => box(id, 0, index * 10));
const at = (blockId, visualIndex, logicalIndex) => ({ blockId, visualIndex, logicalIndex });

/** @param {ReturnType<typeof box>[]} boxes
 * @param {Partial<import('./reading-outline.js').Layout>} [opts]
 */
const web = (boxes, opts) => ({ surface: /** @type {const} */ ('web'), width: 768, boxes, ...opts });

/** @template T @param {T} value @returns {T} */
function freezeTree(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}

test('checks all eight Tier-1 sizes using pinned Web geometry and fitted Mail and TUI stacks', () => {
  const doc = freezeTree(createM1Page());
  const sizes = [360, 768, 1280, 375, 600, 80, 100, 160];
  const webLayouts = TIER1_READING_WIDTHS.web.map((width) => {
    const { cols, places } = doc.layout.frames[selectFrame(width)];
    const grid = gridSnapshot({ width, cols, rowHeight: 24, columnGap: 4, rowGap: 4 });
    return web(Object.entries(places).map(([id, { area }]) => ({ id, ...areaToRect(grid, area) })), { width });
  });
  const projected = TIER1_READING_WIDTHS.mail.map((width) => ({
    surface: width === 375 ? /** @type {const} */ ('email') : /** @type {const} */ ('mail'), width,
    boxes: fitSurfaceGrid({ surface: 'mail', width }, doc.blocks.map(({ id }) => ({ id, height: 24 }))).boxes,
  }));
  const terminal = TIER1_READING_WIDTHS.tui.map((width) => ({
    surface: /** @type {const} */ ('tui'), width,
    boxes: fitSurfaceGrid({ surface: 'tui', width, height: 24 },
      doc.blocks.map(({ id }) => ({ id, height: 2 }))).boxes,
  }));
  const layouts = [...terminal, ...projected, ...webLayouts].reverse();
  const expected = ['h1', 'p1', 'img', 'a1'];
  const before = structuredClone(layouts);
  const report = analyzeReadingOutline(doc, freezeTree(layouts));
  assert.equal(report.safe, true);
  assert.deepEqual(report.logicalOrder, expected);
  assert.deepEqual(report.layouts.map(({ width }) => width), sizes);
  assert.deepEqual(report.layouts.map(({ surface }) => surface),
    ['web', 'web', 'web', 'mail', 'mail', 'tui', 'tui', 'tui']);
  for (const frame of report.layouts) {
    assert.deepEqual(frame.visualOrder, expected);
    assert.equal(frame.inversionScore, 0);
    assert.equal(frame.kendallTau, 1);
    assert.equal(frame.headingOutline.orderMatches, true);
    assert.deepEqual(frame.blockers, []);
  }
  assert.deepEqual(layouts, before);
  assert.deepEqual(doc, createM1Page());
  assert.deepEqual(analyzeReadingOutline(doc, [...layouts].reverse()), report);

  const changed = layouts.map((layout) => layout.width === 100
    ? { ...layout, boxes: layout.boxes.map((box) => box.id === 'a1' ? { ...box, y: -2 } : box) } : layout);
  const drift = analyzeReadingOutline(doc, changed);
  assert.equal(drift.safe, false);
  assert.deepEqual(drift.layouts.filter(({ blockers }) => blockers.length).map(({ width }) => width), [100]);
  assert.deepEqual(drift.layouts.find(({ width }) => width === 100).blockers.map(({ code }) => code),
    ['reading-order-drift', 'primary-order']);
});

test('reads overlapping bands by inline start edge and preserves authored ties in both directions', () => {
  const doc = { blocks: ['wide', 'narrow', 'tie', 'taller', 'bridge', 'next-row'].map(body) };
  const boxes = [box('tie', 20, 3), box('next-row', -10, 20), box('bridge', 40, 10),
    box('wide', 0, 0, 60), box('narrow', 20, 3), box('taller', 20, 2)];
  const report = analyzeReadingOutline(doc, [web(boxes, { direction: 'rtl' }), web(boxes)]);
  assert.deepEqual(report.layouts.map(({ direction, visualOrder }) => [direction, visualOrder]), [
    ['ltr', ['wide', 'taller', 'narrow', 'tie', 'bridge', 'next-row']],
    ['rtl', ['wide', 'bridge', 'taller', 'narrow', 'tie', 'next-row']],
  ]);
  assert.deepEqual(analyzeReadingOutline(doc, [web([...boxes].reverse())]).layouts[0], report.layouts[0]);
});

test('an inversion at the limit passes unless it crosses a primary heading or CTA', () => {
  const layout = web(stack('lead', 'focus', 'context', 'details', 'tail'));
  const byFocus = (focus, maxInversionScore = 0.1) => analyzeReadingOutline({ blocks: [
    body('lead'), body('context'), focus, body('details'), body('tail'),
  ] }, [layout], { maxInversionScore });
  for (const focus of [body('focus'), { id: 'focus', type: 'action', priority: 'secondary' }]) {
    const report = byFocus(focus);
    assert.equal(report.layouts[0].inversionScore, 0.1);
    assert.equal(report.safe, true);
  }
  for (const focus of [heading('focus', 1), { ...heading('focus', 2), intent: { emphasis: 'primary' } },
    { id: 'focus', type: 'action' }, { id: 'focus', type: 'link', intent: { role: 'cta' } }]) {
    const report = byFocus(focus);
    assert.equal(report.safe, false);
    assert.deepEqual(report.layouts[0].blockers, [{ code: 'primary-order', inversions: [
      { first: at('focus', 1, 2), second: at('context', 2, 1) },
    ] }]);
  }
  assert.deepEqual(byFocus(heading('focus', 1), 0).layouts[0].blockers.map(({ code }) => code),
    ['reading-order-drift', 'primary-order']);
});
