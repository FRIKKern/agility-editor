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
