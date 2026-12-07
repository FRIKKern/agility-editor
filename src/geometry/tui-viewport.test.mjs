import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWebToTui } from '../ops/tui-transform.js';
import { computeTuiViewport, end, home, pageDown, pageUp, scrollIntoView } from './tui-viewport.js';

/** @param {string} id @param {number} start @param {number} end @param {number} [left] */
function block(id, start, end, left = 1) {
  /** @type {import('../model/types.js').Area} */
  const area = [start + 1, left, end + 1, left + 24];
  return Object.freeze({ id, area: Object.freeze(area) });
}

const terminals = [
  { cols: 80, rows: 24, bodyHeight: 18, maxScroll: 102, size: 2, offset: 2 },
  { cols: 100, rows: 32, bodyHeight: 26, maxScroll: 94, size: 5, offset: 3 },
  { cols: 160, rows: 48, bodyHeight: 42, maxScroll: 78, size: 14, offset: 4 },
];

for (const { cols, rows, bodyHeight, maxScroll, size, offset } of terminals) {
  test(`${cols}x${rows} sticky chrome, visible row slices and thumb geometry`, () => {
    const bodyEnd = 12 + bodyHeight;
    const nodes = Object.freeze([
      block('prior', 0, 12),
      block('inside', 16, 19, 25),
      block('upper', 10, 16),
      block('spanning', 9, 60, 49),
      block('lower', bodyEnd - 2, bodyEnd + 5),
      block('following', bodyEnd, 120, 25),
    ]);
    const content = Object.freeze({ cols, rows: 120, nodes });
    const options = Object.freeze({ rows, headerRows: 2, footerRows: 3, scrollTop: 12 });
    const viewport = computeTuiViewport(content, options);
    assert.deepEqual(viewport, {
      cols, rows, headerRows: 2, footerRows: 3, statusRows: 1, bodyHeight, contentRows: 120, scrollTop: 12, maxScroll,
      visibleBlocks: [
        { id: 'inside', startRow: 6, endRow: 9, clipTopRows: 0, clipBottomRows: 0, completelyVisible: true },
        { id: 'upper', startRow: 2, endRow: 6, clipTopRows: 2, clipBottomRows: 0, completelyVisible: false },
        { id: 'spanning', startRow: 2, endRow: bodyHeight + 2, clipTopRows: 3, clipBottomRows: 60 - bodyEnd,
          completelyVisible: false },
        { id: 'lower', startRow: bodyHeight, endRow: bodyHeight + 2, clipTopRows: 0, clipBottomRows: 5,
          completelyVisible: false },
      ],
      scrollbar: { offset, size, visible: true },
    });
    assert.deepEqual(computeTuiViewport(content, options), viewport);

    const first = computeTuiViewport(content, { ...options, scrollTop: -10 });
    const last = computeTuiViewport(content, { ...options, scrollTop: Number.MAX_SAFE_INTEGER });
    assert.equal(first.scrollTop, 0);
    assert.equal(last.scrollTop, maxScroll);
    assert.deepEqual(first.scrollbar, { offset: 0, size, visible: true });
    assert.deepEqual(last.scrollbar, { offset: bodyHeight - size, size, visible: true });
    assert.equal(last.visibleBlocks.at(-1).endRow, rows - 4);
    assert.equal(last.visibleBlocks.at(-1).clipBottomRows, 0);

    assert.equal(pageDown(viewport), 12 + bodyHeight);
    assert.equal(pageUp(viewport), 0);
    assert.equal(pageUp(last), maxScroll - bodyHeight);
    const nearEnd = computeTuiViewport(content, { ...options, scrollTop: maxScroll - 1 });
    assert.equal(pageDown(nearEnd), maxScroll);
    assert.equal(pageDown(last), maxScroll);
    assert.equal(home(), first.scrollTop);
    assert.equal(end(viewport), last.scrollTop);

    const lower = nodes[4];
    const delta = scrollIntoView(viewport, lower);
    assert.equal(delta, 5);
    const focused = computeTuiViewport(content, { ...options, scrollTop: viewport.scrollTop + delta });
    assert.equal(focused.visibleBlocks.find(({ id }) => id === lower.id).completelyVisible, true);
    assert.equal(scrollIntoView(focused, lower), 0);
  });
}

test('nearest focus aligns the clipped edge with the smallest fitting movement', () => {
  const upper = block('upper', 18, 23);
  const inside = block('inside', 20, 40, 25);
  const lower = block('lower', 37, 41);
  const next = block('next', 40, 46, 25);
  const tall = block('tall', 15, 70, 49);
  const content = { cols: 80, rows: 100, nodes: [upper, inside, lower, next, tall] };
  const viewport = computeTuiViewport(content, { rows: 24, headerRows: 2, footerRows: 1, scrollTop: 20 });
  assert.equal(scrollIntoView(viewport, upper), -2);
  assert.equal(scrollIntoView(viewport, inside), 0);
  assert.equal(scrollIntoView(viewport, lower), 1);
  assert.equal(scrollIntoView(viewport, next), 6);
  assert.equal(scrollIntoView(viewport, tall), -5);
});

test('center focus handles half-row ties, tall blocks and both scroll limits', () => {
  const first = block('first', 0, 1);
  const inside = block('inside', 30, 35);
  const tall = block('tall', 20, 71, 25);
  const last = block('last', 99, 100);
  const options = { rows: 24, headerRows: 2, footerRows: 1, scrollTop: 20 };
  const content = { cols: 80, rows: 100, nodes: [first, inside, tall, last] };
  const viewport = computeTuiViewport(content, options);
  assert.equal(scrollIntoView(viewport, first, 'center'), -20);
  assert.equal(scrollIntoView(viewport, inside, 'center'), 2);
  assert.equal(scrollIntoView(viewport, tall, 'center'), 15);
  assert.equal(scrollIntoView(viewport, last, 'center'), 60);
  const centered = computeTuiViewport(content, { ...options, scrollTop: 22 });
  assert.equal(scrollIntoView(centered, inside, 'center'), 0);
  assert.deepEqual(centered.visibleBlocks[0], {
    id: 'inside', startRow: 10, endRow: 15, clipTopRows: 0, clipBottomRows: 0, completelyVisible: true,
  });
});

test('empty, short and exactly fitting bodies keep scroll at zero and hide the scrollbar', () => {
  for (const contentRows of [0, 3, 23]) {
    const nodes = contentRows ? [block('pane', 0, contentRows)] : [];
    const viewport = computeTuiViewport({ cols: 80, rows: contentRows, nodes }, { rows: 24, scrollTop: 9 });
    assert.equal(viewport.bodyHeight, 23);
    assert.equal(viewport.scrollTop, 0);
    assert.equal(viewport.maxScroll, 0);
    assert.deepEqual(viewport.scrollbar, { offset: 0, size: 0, visible: false });
    assert.equal(pageUp(viewport), 0);
    assert.equal(pageDown(viewport), 0);
    assert.equal(end(viewport), 0);
    if (nodes.length) {
      assert.equal(scrollIntoView(viewport, nodes[0], 'center'), 0);
      assert.deepEqual(viewport.visibleBlocks, [
        { id: 'pane', startRow: 0, endRow: contentRows, clipTopRows: 0, clipBottomRows: 0, completelyVisible: true },
      ]);
    } else assert.deepEqual(viewport.visibleBlocks, []);
  }
});

test('a one-row body keeps a one-row thumb and displays the final row above the status line', () => {
  const pane = block('pane', 0, 10);
  const viewport = computeTuiViewport({ cols: 80, rows: 10, nodes: [pane] }, { rows: 2, scrollTop: 30 });
  assert.equal(viewport.scrollTop, 9);
  assert.deepEqual(viewport.scrollbar, { offset: 0, size: 1, visible: true });
  assert.deepEqual(viewport.visibleBlocks, [
    { id: 'pane', startRow: 0, endRow: 1, clipTopRows: 9, clipBottomRows: 0, completelyVisible: false },
  ]);
});

test('large safe row counts preserve exact scrollbar size and travel', () => {
  const terminalRows = Number.MAX_SAFE_INTEGER;
  const content = { cols: 80, rows: terminalRows - 1, nodes: [block('pane', 0, terminalRows - 1)] };
  const options = { rows: terminalRows, footerRows: 1, scrollTop: 1 };
  const viewport = computeTuiViewport(content, options);
  assert.equal(viewport.maxScroll, 1);
  assert.deepEqual(viewport.scrollbar, { offset: 1, size: terminalRows - 3, visible: true });
  assert.equal(viewport.visibleBlocks[0].endRow, terminalRows - 2);
});

test('the viewport consumes projected TUI nodes and their row extent directly', () => {
  const blocks = Array.from({ length: 25 }, (_, index) => ({ type: 'text', id: `pane-${index}`, text: 'Item' }));
  const content = transformWebToTui({ type: 'section', id: 'section', blocks }, { cols: 80 });
  const options = { rows: 24, headerRows: 1, footerRows: 2 };
  const viewport = computeTuiViewport(content, options);
  assert.equal(viewport.contentRows, 25);
  assert.equal(viewport.maxScroll, 5);
  assert.equal(viewport.visibleBlocks.at(-1).id, 'pane-19');
  const target = content.nodes.at(-1);
  const scrollTop = viewport.scrollTop + scrollIntoView(viewport, target);
  assert.equal(scrollTop, 5);
  const focused = computeTuiViewport(content, { ...options, scrollTop });
  assert.deepEqual(focused.visibleBlocks.at(-1), {
    id: target.id, startRow: 20, endRow: 21, clipTopRows: 0, clipBottomRows: 0, completelyVisible: true,
  });
});

test('invalid row geometry is rejected before returning a viewport', () => {
  const pane = block('pane', 0, 20);
  const content = { cols: 80, rows: 20, nodes: [pane] };
  for (const options of [
    { rows: 24.5 }, { rows: 24, footerRows: -1 }, { rows: 24, headerRows: -1 },
    { rows: 24, headerRows: 21, footerRows: 2 }, { rows: 24, scrollTop: 1.5 }, { rows: 24, scrollTop: NaN },
  ]) assert.throws(() => computeTuiViewport(content, options), RangeError);
  assert.throws(() => computeTuiViewport({ ...content, rows: 19 }, { rows: 24 }), RangeError);
  assert.throws(() => computeTuiViewport({ ...content, nodes: [block('empty', 1, 1)] }, { rows: 24 }), RangeError);
  assert.throws(() => computeTuiViewport({ ...content, nodes: [pane, pane] }, { rows: 24 }), TypeError);
});
