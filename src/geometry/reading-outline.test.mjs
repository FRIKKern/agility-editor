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

test('returns every inverted pair with full indices and normalized scores', () => {
  const doc = { blocks: ['a', 'b', 'c', 'd'].map(body) };
  const { safe, layouts: [result] } = analyzeReadingOutline(doc, [web(stack('c', 'a', 'd', 'b'))]);
  assert.equal(safe, false);
  assert.deepEqual(result.visualOrder, ['c', 'a', 'd', 'b']);
  assert.deepEqual(result.inversions, [
    { first: at('c', 0, 2), second: at('a', 1, 0) },
    { first: at('c', 0, 2), second: at('b', 3, 1) },
    { first: at('d', 2, 3), second: at('b', 3, 1) },
  ]);
  assert.equal(result.inversionCount, 3);
  assert.equal(result.pairCount, 6);
  assert.equal(result.inversionScore, 0.5);
  assert.equal(result.kendallTau, 0);
  assert.deepEqual(result.blockers, [{ code: 'reading-order-drift', inversionScore: 0.5, maxInversionScore: 0.1 }]);
  const reversed = analyzeReadingOutline(doc, [web(stack('d', 'c', 'b', 'a'))]).layouts[0];
  assert.equal(reversed.inversions.length, 6);
  assert.equal(reversed.inversionScore, 1);
  assert.equal(reversed.kendallTau, -1);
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

test('vertical tolerance bridges sub-tolerance gaps and keeps its boundary exclusive', () => {
  const doc = { blocks: ['first', 'second'].map(body) };
  const boxes = [box('first', 30, 0), box('second', 0, 10.5)];
  const reading = (verticalTolerance) =>
    analyzeReadingOutline(doc, [web(boxes, { verticalTolerance })]).layouts[0].visualOrder;
  assert.deepEqual(reading(0), ['first', 'second']);
  assert.deepEqual(reading(0.5), ['first', 'second']);
  assert.deepEqual(reading(0.75), ['second', 'first']);
  const touching = analyzeReadingOutline(doc, [web(stack('second', 'first'), { verticalTolerance: 1 })]);
  assert.deepEqual(touching.layouts[0].visualOrder, ['second', 'first']);
});

test('headings retain authored levels and report changed parents across section boundaries', () => {
  const doc = freezeTree({ sections: [
    { id: 'intro', blocks: [heading('title', 1), { id: 'topic', type: 'quote', heading: 'Topic' }] },
    { id: 'body', blocks: [{ id: 'subsection', type: 'section', blocks: [heading('detail', 3), body('copy')] }] },
  ] });
  const { layouts: [{ headingOutline, blockers }] } = analyzeReadingOutline(doc,
    [web(stack('title', 'detail', 'topic', 'copy'))], { maxInversionScore: 1 });
  assert.deepEqual(headingOutline, {
    logical: [
      { blockId: 'title', level: 1, parentBlockId: null },
      { blockId: 'topic', level: 2, parentBlockId: 'title' },
      { blockId: 'detail', level: 3, parentBlockId: 'topic' },
    ],
    visual: [
      { blockId: 'title', level: 1, parentBlockId: null },
      { blockId: 'detail', level: 3, parentBlockId: 'title' },
      { blockId: 'topic', level: 2, parentBlockId: 'title' },
    ],
    orderMatches: false,
    parentChanges: [{ blockId: 'detail', logicalParentId: 'topic', visualParentId: 'title' }],
  });
  assert.deepEqual(blockers, []);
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

test('missing and unexpected boxes block Stage 1 and keep exact indices for comparable pairs', () => {
  const doc = { blocks: [body('a'), heading('missing-title', 1), body('c')] };
  const report = analyzeReadingOutline(doc, [web(stack('c', 'extra-z', 'extra-a', 'a'))], { maxInversionScore: 1 });
  const [result] = report.layouts;
  assert.equal(report.safe, false);
  assert.equal(result.pairCount, 1);
  assert.equal(result.inversionScore, 1);
  assert.deepEqual(result.inversions, [{ first: at('c', 0, 2), second: at('a', 3, 0) }]);
  assert.deepEqual(result.blockers, [{
    code: 'box-coverage', missingBlockIds: ['missing-title'], unexpectedBlockIds: ['extra-a', 'extra-z'],
  }]);
  assert.deepEqual(result.headingOutline.visual, []);
  assert.equal(result.headingOutline.orderMatches, false);
});

test('opaque IDs and zero comparable pairs have stable results', () => {
  const doc = { blocks: [body('__proto__'), body('constructor')] };
  const cases = [
    { doc: { blocks: [] }, boxes: [], safe: true },
    { doc, boxes: stack('__proto__'), safe: false },
    { doc, boxes: [], safe: false },
  ];
  for (const { doc, boxes, safe } of cases) {
    const result = analyzeReadingOutline(doc, [web(boxes)]);
    assert.equal(result.safe, safe);
    assert.equal(result.layouts[0].pairCount, 0);
    assert.equal(result.layouts[0].inversionScore, 0);
    assert.equal(result.layouts[0].kendallTau, 1);
  }
  assert.deepEqual(analyzeReadingOutline(doc, [web(stack('__proto__', 'constructor'))]).layouts[0].visualOrder,
    ['__proto__', 'constructor']);
});

test('mail aliases produce identical reports and share the same layout identity', () => {
  const doc = { blocks: [body('copy')] };
  const mail = web(stack('copy'), { surface: 'mail', width: 375 });
  const email = { ...mail, surface: /** @type {const} */ ('email') };
  assert.deepEqual(analyzeReadingOutline(doc, [mail]), analyzeReadingOutline(doc, [email]));
  assert.throws(() => analyzeReadingOutline(doc, [mail, email]), /duplicate surface/);
});

test('rejects ambiguous identities and invalid measurement limits', () => {
  const doc = { blocks: [body('a')] };
  const layout = web(stack('a'));
  assert.throws(() => analyzeReadingOutline(doc, []), /at least one/);
  assert.throws(() => analyzeReadingOutline({ blocks: [body('a'), body('a')] }, [layout]), /authored blocks/);
  assert.throws(() => analyzeReadingOutline(doc, [web(stack('a', 'a'))]), /measured boxes/);
  assert.throws(() => analyzeReadingOutline(doc, [web([box('a', 0, 0, 0)])]), /positive extents/);
  assert.throws(() => analyzeReadingOutline(doc, [web([box('a', 0, Infinity)])]), /finite box coordinates/);
  assert.throws(() => analyzeReadingOutline(doc, [{ ...layout, verticalTolerance: -1 }]), /vertical tolerance/);
  assert.throws(() => analyzeReadingOutline(doc, [{ ...layout, surface: 'tui', width: 80.5 }]), /viewport width/);
  assert.throws(() => analyzeReadingOutline(doc, [layout], { maxInversionScore: NaN }), /inversion limit/);
});
