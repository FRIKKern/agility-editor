import assert from 'node:assert/strict';
import test from 'node:test';
import { planTuiTable } from './tui-table.js';

test('reflows the same table at 80, 100, and 160 columns', () => {
  const table = {
    columns: [
      { header: 'Task', minWidth: 10, maxWidth: 40, priority: 2 },
      { header: 'Detail', minWidth: 10, maxWidth: 50 },
      { header: 'Notes', minWidth: 10, maxWidth: 55 },
    ],
    rows: [['a'.repeat(44), 'b'.repeat(50), 'c'.repeat(55)]],
  };
  const compact = planTuiTable(table, { cols: 80 });
  assert.equal(compact.mode, 'cards');
  assert.equal(compact.boxWidth, 80);
  assert.deepEqual(compact.columnWidths, []);
  assert.deepEqual(compact.rowHeights, [6]);
  assert.equal(compact.totalHeight, 8);
  assert.equal(compact.truncatedCells, 0);

  const medium = planTuiTable(table, { cols: 100 });
  assert.equal(medium.mode, 'table');
  assert.equal(medium.boxWidth, 100);
  assert.deepEqual(medium.columnWidths, [40, 25, 25]);
  assert.equal(medium.truncatedCells, 3);

  const wide = planTuiTable(table, { cols: 160 });
  assert.equal(wide.mode, 'table');
  assert.equal(wide.boxWidth, 155);
  assert.deepEqual(wide.columnWidths, [40, 50, 55]);
  assert.equal(wide.truncatedCells, 1);
  assert.deepEqual(planTuiTable(table, { cols: 160 }), wide);
});

test('measures CJK, emoji clusters, combining marks, and exact spacing in cells and headers', () => {
  const plan = planTuiTable({
    columns: [{ header: '界　e\u0301' }, { header: '👩🏽‍💻🇳🇴1️⃣' }, { header: '字' }],
    rows: [['𗀀𠀀あＡ', '·©©️❤︎‧', '  e\u0301\u2003\t']],
  });
  assert.equal(plan.mode, 'table');
  assert.deepEqual(plan.header.cells.map(({ textWidth }) => textWidth), [5, 6, 2]);
  assert.deepEqual(plan.rows[0].cells.map(({ textWidth }) => textWidth), [8, 6, 8]);
  assert.deepEqual(plan.columnWidths, [8, 6, 8]);
  assert.deepEqual(plan.rows[0].cells[2].lines, ['  e\u0301\u2003    ']);
  assert.equal(plan.boxWidth, 32);
});

test('satisfies higher priorities before sharing remaining growth by weight within a priority', () => {
  const plan = planTuiTable({
    columns: [
      { header: 'A', minWidth: 6, weight: 12 },
      { header: 'B', minWidth: 5, priority: 4 },
      { header: 'C', minWidth: 8, weight: 2, priority: 4 },
      { header: 'D', minWidth: 4, maxWidth: 6, priority: 4 },
    ],
    rows: [['a'.repeat(100), 'b'.repeat(100), 'c'.repeat(100), 'd'.repeat(100)]],
  }, { cols: 100 });
  assert.equal(plan.mode, 'table');
  assert.deepEqual(plan.columnWidths, [6, 26, 49, 6]);
  assert.equal(plan.boxWidth, 100);
});

test('clips lower priority headers and cells on grapheme boundaries and preserves hard lines', () => {
  const first = 'e\u0301👩‍💻界z';
  const second = '👩‍💻👩‍💻x';
  const plan = planTuiTable({
    columns: [{ header: '構成項', minWidth: 4 }, { header: 'Task', priority: 1 }],
    rows: [[first + '\n' + second, 'q'.repeat(89)], ['', 'Open']],
  }, { cols: 100 });
  assert.equal(plan.mode, 'table');
  assert.deepEqual(plan.columnWidths, [4, 89]);
  assert.equal(plan.boxWidth, 100);
  assert.deepEqual(plan.header.cells[0].lines, ['構…']);
  assert.equal(plan.header.height, 1);
  assert.equal(plan.rows[0].cells[0].text, first + '\n' + second);
  assert.deepEqual(plan.rows[0].cells[0].lines, ['e\u0301👩‍💻…', '👩‍💻…']);
  assert.deepEqual(plan.rows[0].cells[1].lines, ['q'.repeat(89)]);
  assert.deepEqual(plan.rows[1].cells[0].lines, ['']);
  assert.deepEqual(plan.rowHeights, [2, 1]);
  assert.equal(plan.totalHeight, 8);
  assert.equal(plan.truncatedCells, 2);
});

test('stacked cards wrap whole graphemes and retain source order and field provenance', () => {
  const binding = Object.freeze({ field: 'task.title', mode: 'text' });
  const header = Object.freeze({ text: 'Task', field: 'task.label' });
  const bound = Object.freeze({ text: 't'.repeat(75) + '👩‍💻\r\n', binding, field: 'task.title' });
  const pending = Object.freeze({ text: 'Pending', binding: { field: 'task.state', mode: 'text' } });
  const table = Object.freeze({
    columns: Object.freeze([{ header }, { header: 'Task', priority: 10 }, { header: 'Notes' }]),
    rows: Object.freeze([Object.freeze([bound, pending, '1']), Object.freeze(['Next', 'Open', '2'])]),
  });
  const plan = planTuiTable(table);
  assert.equal(plan.mode, 'cards');
  const [first, second] = plan.cards;
  assert.deepEqual(plan.cards.map(({ entries }) => entries.map(({ key, value }) => [key.text, value.text])), [
    [['Task', bound.text], ['Task', pending.text], ['Notes', '1']],
    [['Task', 'Next'], ['Task', 'Open'], ['Notes', '2']],
  ]);
  assert.equal(first.entries[0].key.field, header.field);
  assert.equal(second.entries[0].key.field, header.field);
  assert.equal(first.entries[0].value.field, bound.field);
  assert.deepEqual(first.entries[0].value.binding, binding);
  assert.deepEqual(first.entries[1].value.binding, pending.binding);
  assert.equal(first.entries[1].value.textWidth, 7);
  assert.deepEqual(first.entries[0].value.lines, ['t'.repeat(75), '👩‍💻', '']);
  assert.equal(plan.boxWidth, 2 + 2 * plan.padding + 76);
  assert.deepEqual(plan.rowHeights, [8, 6]);
  assert.equal(plan.totalHeight, 18);
  assert.equal(plan.truncatedCells, 0);
});

test('includes padding and borders in the minimum fit threshold at any budget', () => {
  for (const cols of [80, 100, 160]) {
    const columns = [{ header: 'Task', minWidth: 35 }, { header: 'Notes', minWidth: cols - 46 }];
    const rows = [['A', 'B']];
    const exact = planTuiTable({ columns, rows }, { cols, padding: 2 });
    assert.equal(exact.mode, 'table');
    assert.equal(exact.boxWidth, cols);
    assert.deepEqual(exact.columnWidths, [35, cols - 46]);
    assert.deepEqual(exact.rowHeights, [1]);
    assert.equal(exact.totalHeight, 5);
    columns[1].minWidth++;
    const overflow = planTuiTable({ columns, rows }, { cols, padding: 2 });
    assert.equal(overflow.mode, 'cards');
    assert.equal(overflow.boxWidth, cols);
    assert.deepEqual(overflow.rowHeights, [4]);
    assert.equal(overflow.totalHeight, 6);
  }
});

test('fits a one-cell card interior and preserves source text when a glyph cannot fit', () => {
  const plan = planTuiTable({ columns: [{ header: '' }], rows: [['界a']] }, { cols: 3, padding: 2 });
  assert.equal(plan.mode, 'cards');
  assert.equal(plan.boxWidth, 3);
  assert.equal(plan.padding, 0);
  assert.deepEqual(plan.cards[0].entries[0].value, {
    text: '界a', lines: ['…', 'a'], textWidth: 3, truncated: true,
  });
  assert.deepEqual(plan.rowHeights, [3]);
  assert.equal(plan.totalHeight, 5);
  assert.equal(plan.truncatedCells, 1);
});

test('plans a header-only table and rejects invalid geometry and irregular rows', () => {
  const columns = [{ header: 'Top\r\n\r\nLine' }];
  const table = { columns, rows: [] };
  const plan = planTuiTable(table, { padding: 0 });
  assert.equal(plan.mode, 'table');
  assert.equal(plan.boxWidth, 6);
  assert.deepEqual(plan.header.cells[0].lines, ['Top', '', 'Line']);
  assert.deepEqual(plan.rowHeights, []);
  assert.equal(plan.totalHeight, 5);
  assert.throws(() => planTuiTable(table, { cols: 3.5 }), RangeError);
  assert.throws(() => planTuiTable({ columns: [{ header: '', minWidth: 2, maxWidth: 1 }], rows: [] }), RangeError);
  assert.throws(() => planTuiTable({ columns, rows: [[]] }), TypeError);
  assert.throws(() => planTuiTable({ columns, rows: [Array(1)] }), TypeError);
});
