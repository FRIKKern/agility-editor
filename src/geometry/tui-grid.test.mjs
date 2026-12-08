import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTuiGrid, TUI_GRID_VIEWPORTS, validateTuiPanes } from './tui-grid.js';

const viewport = TUI_GRID_VIEWPORTS[0];
const layout = { axis: 'cols', children: [
  { id: 'nav' }, { axis: 'rows', children: [{ id: 'editor' }, { id: 'output' }] },
] };

test('nested splits fill each canonical viewport to the last cell inside its frame', () => {
  const cases = [
    { cols: 80, rows: 24, widths: [39, 38], heights: [11, 10] },
    { cols: 100, rows: 30, widths: [49, 48], heights: [14, 13] },
    { cols: 120, rows: 40, widths: [59, 58], heights: [19, 18] },
    { cols: 160, rows: 50, widths: [79, 78], heights: [24, 23] },
  ];
  assert.deepEqual(TUI_GRID_VIEWPORTS, cases.map(({ cols, rows }) => ({ cols, rows })));
  for (const [index, { rows, widths: [left, right], heights: [top, bottom] }] of cases.entries()) {
    const size = TUI_GRID_VIEWPORTS[index];
    const grid = computeTuiGrid(size, layout);
    assert.deepEqual(grid, { mode: 'grid', collapsed: [], panes: [
      { id: 'nav', x: 1, y: 1, cols: left, rows: rows - 2 },
      { id: 'editor', x: left + 2, y: 1, cols: right, rows: top },
      { id: 'output', x: left + 2, y: top + 2, cols: right, rows: bottom },
    ] });
    assert.deepEqual(validateTuiPanes(size, grid.panes), []);
  }
});

test('repeated splits on the same axis give each second child the exact remainder', () => {
  const split = { axis: 'cols', ratio: 0.37, children: [
    { axis: 'cols', ratio: 0.75, children: [{ id: 'a' }, { id: 'b' }] },
    { axis: 'cols', ratio: 0.2, children: [{ id: 'c' }, { id: 'd' }] },
  ] };
  const { panes } = computeTuiGrid({ cols: 121, rows: 7 }, split);
  assert.deepEqual(panes.map(({ x, cols }) => [x, cols]), [[1, 32], [34, 11], [46, 15], [62, 58]]);
  assert(panes.every(({ y, rows }) => y === 1 && rows === 5));
});

test('ratios round exactly even at the safe integer limit and in exponential notation', () => {
  const cols = Number.MAX_SAFE_INTEGER;
  const children = [{ id: 'first' }, { id: 'second' }];
  for (const [ratio, first] of [[0.7, 6305039478318692], [1e-15, 9], [Number.MIN_VALUE, 1]]) {
    const { panes } = computeTuiGrid({ cols, rows: 3 }, { axis: 'cols', ratio, children });
    assert.deepEqual(panes.map(({ x, cols: width }) => [x, width]), [[1, first], [first + 2, cols - 3 - first]]);
    assert.deepEqual(validateTuiPanes({ cols, rows: 3 }, panes), []);
  }
  const { panes } = computeTuiGrid({ cols: 81, rows: 13 }, { axis: 'rows', ratio: 0.15, children });
  assert.deepEqual(panes.map(({ y, rows }) => [y, rows]), [[1, 2], [4, 8]]);
});

test('subtree minimums clamp a split from both ends along both axes', () => {
  const grid = computeTuiGrid({ cols: 100, rows: 30 }, { axis: 'cols', ratio: 0, children: [
    { axis: 'rows', ratio: 1, children: [
      { id: 'a', minCols: 27, minRows: 4 }, { id: 'b', minCols: 33, minRows: 9 },
    ] },
    { axis: 'cols', ratio: 0.93, children: [{ id: 'c', minCols: 20 }, { id: 'd', minCols: 25 }] },
  ] });
  assert.deepEqual(grid.panes, [
    { id: 'a', x: 1, y: 1, cols: 33, rows: 18 }, { id: 'b', x: 1, y: 20, cols: 33, rows: 9 },
    { id: 'c', x: 35, y: 1, cols: 38, rows: 28 }, { id: 'd', x: 74, y: 1, cols: 25, rows: 28 },
  ]);
  assert.throws(() => computeTuiGrid(viewport, { axis: 'cols', children: [
    { id: 'a', minCols: 40 }, { id: 'b', minCols: 38 },
  ] }), /minimums exceed/);
  assert.throws(() => computeTuiGrid(viewport, { id: 'a', minRows: 23 }), /minimums exceed/);
});

test('79 columns stacks every split and 80 columns retains the original axes', () => {
  const narrow = { cols: 79, rows: 24 };
  assert.deepEqual(computeTuiGrid(narrow, layout), { mode: 'stacked', collapsed: [], panes: [
    { id: 'nav', x: 1, y: 1, cols: 77, rows: 11 },
    { id: 'editor', x: 1, y: 13, cols: 77, rows: 5 },
    { id: 'output', x: 1, y: 19, cols: 77, rows: 4 },
  ] });
  assert.equal(computeTuiGrid(viewport, layout).mode, 'grid');
});

test('a narrow viewport collapses panes that cannot meet their minimums and reclaims their gaps', () => {
  const size = { cols: 40, rows: 14 };
  const grid = computeTuiGrid(size, { axis: 'cols', ratio: 0.3, children: [
    { axis: 'rows', ratio: 0.2, children: [{ id: 'too-wide', minCols: 39 }, { id: 'first', minRows: 5 }] },
    { axis: 'cols', ratio: 0.25, children: [{ id: 'too-tall', minRows: 7 }, { id: 'later', minRows: 4 }] },
  ] });
  assert.deepEqual(grid, { mode: 'collapsed', collapsed: ['too-wide', 'too-tall'], panes: [
    { id: 'first', x: 1, y: 1, cols: 38, rows: 5 }, { id: 'later', x: 1, y: 7, cols: 38, rows: 6 },
  ] });
  assert.deepEqual(validateTuiPanes(size, grid.panes), []);
  assert.deepEqual(computeTuiGrid({ cols: 3, rows: 3 }, { id: 'hidden', minRows: 2 }), {
    mode: 'collapsed', panes: [], collapsed: ['hidden'],
  });
});

test('deep nesting fits one pane and collapses its siblings without recursion', () => {
  /** @type {unknown} */ let tree = { id: 'first' };
  for (let i = 0; i < 12000; i++) tree = { axis: 'cols', children: [tree, { id: `pane-${i}` }] };
  const grid = computeTuiGrid({ cols: 3, rows: 3 }, tree);
  assert.deepEqual(grid.panes, [{ id: 'first', x: 1, y: 1, cols: 1, rows: 1 }]);
  assert.equal(grid.collapsed.length, 12000);
  assert.equal(grid.collapsed[0], 'pane-0');
  assert.equal(grid.collapsed.at(-1), 'pane-11999');
});

test('validation finds each overlapping pair and all four overflow directions', () => {
  const findings = validateTuiPanes({ cols: 8, rows: 8 }, [
    { x: 1, y: 1, cols: 3, rows: 3 }, { x: 4, y: 1, cols: 2, rows: 3 },
    { x: 4, y: 4, cols: 2, rows: 2 }, { x: 3, y: 3, cols: 2, rows: 2 },
    { x: 0, y: 6, cols: 3, rows: 1 }, { x: 6, y: -1, cols: 1, rows: 2 },
    { x: 7, y: 6, cols: 1, rows: 1 }, { x: 6, y: 7, cols: 1, rows: 1 },
  ]);
  assert.deepEqual(findings, [
    { code: 'pane-overlap', pane: 3, otherPane: 0 }, { code: 'pane-overlap', pane: 3, otherPane: 1 },
    { code: 'pane-overlap', pane: 3, otherPane: 2 }, { code: 'cell-overflow', pane: 4 },
    { code: 'cell-overflow', pane: 5 }, { code: 'cell-overflow', pane: 6 }, { code: 'cell-overflow', pane: 7 },
  ]);
});

test('every exposed grid, viewport and finding is frozen', () => {
  assert(Object.isFrozen(TUI_GRID_VIEWPORTS));
  assert(TUI_GRID_VIEWPORTS.every(Object.isFrozen));
  const grid = computeTuiGrid({ cols: 40, rows: 4 }, layout);
  assert.equal(grid.mode, 'collapsed');
  assert.deepEqual(grid.collapsed, ['editor', 'output']);
  assert(Object.isFrozen(grid) && Object.isFrozen(grid.panes) && Object.isFrozen(grid.collapsed));
  assert(grid.panes.every(Object.isFrozen));
  const findings = validateTuiPanes(viewport, [{ x: 0, y: 0, cols: 1, rows: 1 }]);
  assert(Object.isFrozen(findings) && findings.every(Object.isFrozen));
});

test('malformed sizes, ratios, trees and rectangles fail explicitly', () => {
  for (const value of [null, NaN, Infinity, -1, 0, 1.5, '80', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => computeTuiGrid({ cols: value, rows: 24 }, layout), RangeError);
    assert.throws(() => computeTuiGrid(viewport, { id: 'pane', minCols: value }), RangeError);
    assert.throws(() => validateTuiPanes(viewport, [{ x: 1, y: 1, cols: 1, rows: value }]), RangeError);
  }
  for (const ratio of [null, NaN, Infinity, -0.1, 1.1, '0.5']) {
    assert.throws(() => computeTuiGrid(viewport, { ...layout, ratio }), /split ratio/);
  }
  assert.throws(() => computeTuiGrid({ cols: 80, rows: 2 }, layout), /rows/);
  assert.throws(() => computeTuiGrid(viewport, { ...layout, axis: 'diagonal' }), /split axis/);
  assert.throws(() => computeTuiGrid(viewport, { ...layout, children: [] }), /two children/);
  assert.throws(() => computeTuiGrid(viewport, { ...layout, children: [{ id: 'a' }, { id: 'a' }] }), /unique/);
  assert.throws(() => computeTuiGrid(viewport, { id: '  ' }), /nonempty/);
  /** @type {unknown[]} */ const children = [{ id: 'a' }];
  const cycle = { axis: 'cols', children };
  children.push(cycle);
  assert.throws(() => computeTuiGrid(viewport, cycle), /must be a tree/);
});

/** @param {object} target @param {string | number} key */
function accessor(target, key) {
  return Object.defineProperty(target, key, { get() { assert.fail(`ran getter for ${key}`); } });
}

test('known object fields and array entries reject accessors without invoking them', () => {
  for (const key of ['cols', 'rows']) {
    assert.throws(() => computeTuiGrid(accessor({ ...viewport }, key), layout), /own data property/);
  }
  for (const key of ['id', 'minCols', 'minRows', 'axis']) {
    assert.throws(() => computeTuiGrid(viewport, accessor({ id: 'a' }, key)), /own data property/);
  }
  for (const key of ['children', 'ratio']) {
    assert.throws(() => computeTuiGrid(viewport, accessor({ ...layout }, key)), /own data property/);
  }
  const children = accessor([{ id: 'a' }, { id: 'b' }], 1);
  assert.throws(() => computeTuiGrid(viewport, { ...layout, children }), /own data property/);
  const rect = { x: 1, y: 1, cols: 1, rows: 1 };
  assert.throws(() => validateTuiPanes(viewport, accessor([rect], 0)), /own data property/);
  for (const key of ['x', 'y', 'cols', 'rows']) {
    assert.throws(() => validateTuiPanes(viewport, [accessor({ ...rect }, key)]), /own data property/);
  }
  assert.equal(computeTuiGrid(viewport, accessor({ id: 'a' }, 'ignored')).panes[0].id, 'a');
});

test('custom prototypes are rejected and null-prototype data is accepted', () => {
  const proto = accessor({ rows: 24, id: 'a' }, 'cols');
  const inherited = Object.create(proto);
  assert.throws(() => computeTuiGrid(inherited, layout), /plain object/);
  assert.throws(() => computeTuiGrid(viewport, inherited), /plain object/);
  assert.throws(() => validateTuiPanes(viewport, [inherited]), /plain object/);
  const children = Object.setPrototypeOf([{ id: 'a' }, { id: 'b' }], accessor(Object.create(Array.prototype), 1));
  assert.throws(() => computeTuiGrid(viewport, { ...layout, children }), /plain array/);
  assert.throws(() => validateTuiPanes(viewport, children), /plain array/);

  const size = Object.assign(Object.create(null), viewport);
  const pane = Object.create(null, { id: { value: 'own' } });
  const split = Object.assign(Object.create(null), { axis: 'cols', children: Object.setPrototypeOf([
    Object.freeze(pane), Object.freeze({ id: 'second' }),
  ], null) });
  const { panes } = computeTuiGrid(Object.freeze(size), Object.freeze(split));
  assert.deepEqual(panes.map(({ id, cols }) => [id, cols]), [['own', 39], ['second', 38]]);
});

test('getters on Object.prototype never supply pane minima or descriptor data', () => {
  const blocked = { get() { assert.fail('ran inherited getter'); }, configurable: true };
  const getId = accessor({}, 'id');
  let grid, thrown;
  Object.defineProperty(Object.prototype, 'minRows', blocked);
  Object.defineProperty(Object.prototype, 'value', blocked);
  try {
    grid = computeTuiGrid(viewport, { id: 'own' });
    try { computeTuiGrid(viewport, getId); } catch (error) { thrown = error; }
  } finally {
    Reflect.deleteProperty(Object.prototype, 'value');
    Reflect.deleteProperty(Object.prototype, 'minRows');
  }
  assert.equal(grid.panes[0].rows, 22);
  assert(thrown instanceof TypeError && /own data property/.test(thrown.message));
});

test('holes in split children or positioned panes are rejected', () => {
  const children = new Array(2);
  children[1] = { id: 'second' };
  assert.throws(() => computeTuiGrid(viewport, { ...layout, children }), /layout node must be a plain object/);
  const panes = [{ x: 1, y: 1, cols: 1, rows: 1 }];
  panes.length = 2;
  assert.throws(() => validateTuiPanes(viewport, panes), /pane must be a plain object/);
});
