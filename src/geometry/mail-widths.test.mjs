import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_VIEWPORT_WIDTHS, solveMailWidths } from './mail-widths.js';

const twoColumns = [{ id: 'intro' }, { id: 'detail' }];

test('Outlook ghost cells tile a bounded sheet with asymmetric padding and weighted columns', () => {
  const result = solveMailWidths({
    containerWidthPx: 599, paddingPx: { leftPx: 17, rightPx: 18 }, gutterPx: 11,
    columns: [{ id: 'intro', span: 2 }, { id: 'body', span: 3 }, { id: 'detail' }],
  });
  const { outlook } = result;
  assert.equal(result.surface, 'email');
  assert.equal(result.ok, true);
  assert.equal(outlook.widthPx, 599);
  assert.deepEqual(outlook.paddingPx, { leftPx: 17, rightPx: 18 });
  assert.deepEqual(outlook.gutterWidthsPx, [11, 11]);
  assert.deepEqual(outlook.ghostCellWidthsPx, [17, 180, 11, 271, 11, 91, 18]);
  assert.deepEqual(outlook.columns, [
    { id: 'intro', row: 0, xPx: 17, widthPx: 180 },
    { id: 'body', row: 0, xPx: 208, widthPx: 271 },
    { id: 'detail', row: 0, xPx: 490, widthPx: 91 },
  ]);
});

test('default hybrid stacking fills the padded sheet in column order at every mobile width', () => {
  const result = solveMailWidths({ columns: twoColumns, paddingPx: { leftPx: 8, rightPx: 12 }, gutterPx: 16 });
  assert.deepEqual(MAIL_VIEWPORT_WIDTHS, [320, 375, 480, 600]);
  assert.equal(result.containerWidthPx, 600);
  assert.deepEqual(result.viewports.map(({ viewportWidthPx }) => viewportWidthPx), MAIL_VIEWPORT_WIDTHS);
  for (const frame of result.viewports.slice(0, 3)) {
    assert.equal(frame.mode, 'stack');
    assert.deepEqual(frame.gutterWidthsPx, []);
    assert.deepEqual(frame.columns, twoColumns.map(({ id }, row) => ({
      id, row, xPx: 8, widthPx: frame.viewportWidthPx - 20,
    })));
    assert.equal(frame.ok, true);
  }
  assert.equal(result.viewports[3].mode, 'columns');
  assert.deepEqual(result.viewports[3].columns, result.outlook.columns);
  assert.deepEqual(result.outlook.ghostCellWidthsPx, [8, 282, 16, 282, 12]);
});

test('an explicit stack threshold keeps columns at the boundary and a smaller sheet stays centered', () => {
  const result = solveMailWidths({ columns: twoColumns, containerWidthPx: 500, stackBelowPx: 480, gutterPx: 9 });
  assert.deepEqual(result.viewports.map(({ mode, widthPx, sheetXPx }) => [mode, widthPx, sheetXPx]), [
    ['stack', 320, 0], ['stack', 375, 0], ['columns', 480, 0], ['columns', 500, 50],
  ]);
  assert.deepEqual(result.viewports[2].columns.map(({ widthPx }) => widthPx), [235, 236]);
  assert.deepEqual(result.outlook.ghostCellWidthsPx, [0, 245, 9, 246, 0]);
  const single = solveMailWidths({ columns: [{ id: 'intro' }], gutterPx: 50 });
  assert.ok(single.viewports.every(({ mode, gutterWidthsPx }) => mode === 'columns' && !gutterWidthsPx.length));
});

test('rounding preserves every pixel and leaves one pixel per column whenever space permits', () => {
  const columns = [{ id: 'a' }, { id: 'b', span: 600 }, { id: 'c' }, { id: 'd', span: 5 }];
  for (const containerWidthPx of [1, 3, 4, 19, 321, 599, 600]) {
    const { outlook, viewports } = solveMailWidths({ columns, containerWidthPx, stackBelowPx: 0 });
    assert.equal(outlook.ghostCellWidthsPx.reduce((sum, width) => sum + width, 0), containerWidthPx);
    assert.ok(outlook.ghostCellWidthsPx.every(Number.isSafeInteger));
    for (const frame of [outlook, ...viewports]) {
      const minimum = frame.widthPx >= columns.length ? 1 : 0;
      let edge = 0;
      for (const { xPx, widthPx } of frame.columns) {
        assert.equal(xPx, edge);
        assert.ok(widthPx >= minimum);
        edge += widthPx;
      }
      assert.equal(edge, frame.widthPx);
    }
  }
});

test('reports over-budget spacing and crushed columns while keeping all geometry in bounds', () => {
  const result = solveMailWidths({
    columns: twoColumns, paddingPx: { leftPx: 300, rightPx: 50 }, gutterPx: 300, minColumnWidthPx: 100,
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.outlook.ghostCellWidthsPx, [300, 0, 250, 0, 50]);
  const { findings, columns } = result.viewports[0];
  assert.deepEqual(findings.map(({ code, path, delta }) => [code, path, delta]), [
    ['horizontal-overflow', 'spacing', 30],
    ['column-starvation', 'columns[0]', 100],
    ['column-starvation', 'columns[1]', 100],
  ]);
  assert.ok(columns.every(({ xPx, widthPx }) => xPx === 300 && widthPx === 0));
  assert.equal(result.viewports[2].ok, true);
  assert.equal(result.outlook.findings[0].delta, 50);
});

test('touch findings use the effective target width and measured height across the stack transition', () => {
  const result = solveMailWidths({
    columns: [
      { id: 'intro', span: 1, slots: [{ type: 'cta', heightPx: 44 }, { type: 'image', widthPx: 45 }] },
      { id: 'detail', span: 19, slots: [
        { type: 'button', widthPx: 44, heightPx: 44 },
        { type: 'button', widthPx: 42, heightPx: 43.5 },
        { type: 'button', interactive: false },
      ] },
    ],
    minColumnWidthPx: 30,
  });
  const findings = (frame) => frame.findings.map(({ code, path, delta }) => [code, path, delta]);
  const narrowButton = [
    ['touch-width', 'columns[1].slots[1]', 2],
    ['touch-height', 'columns[1].slots[1]', 0.5],
  ];
  assert.equal(result.minTouchTargetPx, 44);
  assert.deepEqual(findings(result.outlook), [
    ['touch-width', 'columns[0].slots[0]', 14],
    ['horizontal-overflow', 'columns[0].slots[1]', 15],
    ...narrowButton,
  ]);
  for (const frame of result.viewports.slice(0, 3)) assert.deepEqual(findings(frame), narrowButton);
});

test('a custom touch minimum is honored and explicit targets need a height measurement', () => {
  const columns = [{ id: 'intro', slots: [{ interactive: true, widthPx: 44, heightPx: 48 }] }];
  const { outlook } = solveMailWidths({ columns, minTouchTargetPx: 48 });
  assert.deepEqual(outlook.findings.map(({ code, delta }) => [code, delta]), [['touch-width', 4]]);
  assert.throws(() => solveMailWidths({ columns: [{ id: 'intro', slots: [{ type: 'cta' }] }] }), /heightPx/);
});

test('rejects unsafe values and malformed layouts without coercing sizes', () => {
  for (const invalid of [
    { columns: [] }, { columns: [{ id: 'intro' }, { id: 'intro' }] }, { columns: [{ id: ' ' }] },
    { columns: [{ id: 'intro', span: 0 }] }, { columns: [{ id: 'intro', span: null }] },
    { containerWidthPx: 601 }, { containerWidthPx: null }, { gutterPx: Infinity }, { gutterPx: '12' },
    { paddingPx: { leftPx: -1 } }, { stackBelowPx: 601 }, { minColumnWidthPx: 0 },
    { minTouchTargetPx: 43 }, { minTouchTargetPx: 44.5 }, { minTouchTargetPx: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.throws(() => solveMailWidths({ columns: twoColumns, ...invalid }));
  }
  const value = { valueOf() { assert.fail('size coercion'); } };
  assert.throws(() => solveMailWidths({ columns: twoColumns, gutterPx: value }), RangeError);
});

test('rejects own accessors on records and list entries without invoking them', () => {
  let calls = 0;
  const get = () => { calls++; };
  const accessor = (target, key) => Object.defineProperty(target, key, { get });
  for (const input of [
    accessor({ columns: twoColumns }, 'gutterPx'),
    accessor({}, 'columns'),
    { columns: twoColumns, paddingPx: accessor({}, 'rightPx') },
    { columns: [accessor({ id: 'intro' }, 'span')] },
    { columns: [accessor({ id: 'intro' }, 'extra')] },
    { columns: [accessor({ id: 'intro' }, Symbol('extra'))] },
    { columns: accessor([{ id: 'intro' }], 0) },
    { columns: [{ id: 'intro', slots: [accessor({ type: 'button', heightPx: 44 }, 'widthPx')] }] },
    { columns: [{ id: 'intro', slots: accessor([{}], 0) }] },
  ]) {
    assert.throws(() => solveMailWidths(input), /own data properties/);
  }
  assert.equal(calls, 0);
});

test('rejects custom prototypes and sparse arrays without reading inherited entries', () => {
  const inherited = Object.defineProperty({}, 'span', { get() { assert.fail('inherited span'); } });
  const column = Object.assign(Object.create(inherited), { id: 'intro' });
  const wrappedArray = Object.setPrototypeOf([{ id: 'intro' }], Object.create(Array.prototype));
  for (const input of [
    new (class { columns = twoColumns; })(),
    Object.create({ columns: twoColumns }),
    { columns: [column] },
    { columns: twoColumns, paddingPx: Object.create({ leftPx: 8 }) },
    { columns: [{ id: 'intro', slots: [Object.create({ heightPx: 44 })] }] },
    { columns: wrappedArray },
    { columns: new Array(1) },
  ]) {
    assert.throws(() => solveMailWidths(input), /plain object|standard prototype|dense array/);
  }
});

test('accepts null-prototype data and ignores inherited properties on Object.prototype', () => {
  const record = (fields) => Object.assign(Object.create(null), fields);
  const fromNull = record({ columns: [record({ id: 'intro', slots: [record({ type: 'cta', heightPx: 44 })] })],
    paddingPx: record({ leftPx: 9 }) });
  assert.equal(solveMailWidths(fromNull).outlook.columns[0].widthPx, 591);

  let result;
  Object.defineProperty(Object.prototype, 'leftPx', {
    configurable: true,
    get() { assert.fail('inherited padding'); },
  });
  try {
    result = solveMailWidths({ columns: twoColumns });
  } finally {
    Reflect.deleteProperty(Object.prototype, 'leftPx');
  }
  assert.equal(result.outlook.paddingPx.leftPx, 0);
});

test('geometry is deterministic and deeply frozen, including unsuccessful findings', () => {
  const input = { columns: [{ id: 'intro', slots: [{ type: 'cta', widthPx: 30, heightPx: 30 }] }] };
  const first = solveMailWidths(input);
  assert.deepEqual(first, solveMailWidths(input));
  assert.equal(first.ok, false);
  const checkFrozen = (value) => {
    if (value === null || typeof value !== 'object') return;
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) checkFrozen(child);
  };
  checkFrozen(MAIL_VIEWPORT_WIDTHS);
  checkFrozen(first);
  input.columns[0].id = 'changed';
  assert.equal(first.outlook.columns[0].id, 'intro');
});
