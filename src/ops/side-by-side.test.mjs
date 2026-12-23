import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { columnWidths, sideBySide } from './side-by-side.js';

const at = (id, area) => ({ id, area });

test('a row of blocks in separate column ranges is one band, read column by column', () => {
  deepEqual(sideBySide([at('h', [1, 1, 3, 25]), at('text', [3, 2, 6, 12]), at('fig', [3, 14, 8, 22]),
    at('go', [8, 2, 10, 8])]), [{ columns: [['text'], ['fig']], spans: [10, 8] }]);
  deepEqual(sideBySide([at('a', [1, 1, 4, 8]), at('b', [1, 8, 4, 15]), at('c', [1, 15, 4, 22])]),
    [{ columns: [['a'], ['b'], ['c']], spans: [7, 7, 7] }], 'a Metric strip');
});

test('a column may stack blocks beside one tall block', () => {
  deepEqual(sideBySide([at('one', [1, 1, 3, 12]), at('two', [3, 1, 5, 12]), at('tall', [1, 13, 5, 25])]),
    [{ columns: [['one', 'two'], ['tall']], spans: [11, 12] }]);
});

test('no band when the blocks share a column range, read out of column order, or are not placed', () => {
  deepEqual(sideBySide([at('a', [1, 1, 3, 12]), at('b', [3, 1, 5, 12])]), [], 'one under another');
  deepEqual(sideBySide([at('wide', [1, 1, 3, 20]), at('b', [2, 10, 4, 25])]), [], 'overlapping columns');
  deepEqual(sideBySide([at('right', [1, 13, 3, 25]), at('left', [1, 1, 3, 12])]), [], 'right before left');
  deepEqual(sideBySide([at('one', [1, 1, 3, 12]), at('tall', [1, 13, 5, 25]), at('two', [3, 1, 5, 12])]), [],
    'row by row is not column by column');
  deepEqual(sideBySide([at('a', [1, 1, 3, 12]), { id: 'free' }, at('b', [1, 13, 3, 25])]), [], 'an unplaced block');
  deepEqual(sideBySide([at('a', null), at('b', [1, 1, 1, 3]), at('c', [0, 1, 2, 3])]), []);
});

test('what stands right below the last column and keeps inside it is still that column', () => {
  const row = [at('a', [1, 1, 2, 9]), at('a2', [2, 1, 3, 9]), at('b', [1, 9, 2, 17]), at('b2', [2, 9, 3, 17])];
  const last = (/** @type {any[]} */ ...more) => sideBySide([...row, ...more]).at(-1)?.columns.at(-1);
  deepEqual(last(at('b3', [3, 9, 4, 17]), at('b4', [4, 10, 5, 16])), ['b', 'b2', 'b3', 'b4']);
  deepEqual(last(at('b3', [5, 9, 6, 17])), ['b', 'b2', 'b3'], 'empty rows between are closed when it is drawn');
  deepEqual(last(at('wide', [3, 1, 4, 17]), at('b3', [4, 9, 5, 17])), ['b', 'b2'], 'not past what crosses it');
  deepEqual(last(at('b3', [4, 9, 5, 17]), at('wide', [3, 1, 4, 17])), ['b', 'b2'], 'also when that is read after');
  deepEqual(last(at('half', [3, 5, 4, 13])), ['b', 'b2']);
  deepEqual(last(at('over', [3, 9, 4, 18])), ['b', 'b2'], 'one track outside');
  deepEqual(last(/** @type {any} */ ({ id: 'free' }), at('b3', [3, 9, 4, 17])), ['b', 'b2'], 'a block with no place');
  deepEqual(last(at('a3', [3, 1, 4, 9])), ['b', 'b2'], 'another column, read after the last');
  const under = [at('x', [3, 9, 4, 12]), at('y', [3, 13, 4, 17])];
  deepEqual(sideBySide([...row, ...under]).map(({ columns }) => columns), [[['a', 'a2'], ['b', 'b2']], [['x'], ['y']]],
    'a row of its own');
  // The first and the middle column may be the longest: they are read before the last.
  deepEqual(sideBySide([at('a', [1, 1, 2, 9]), at('a2', [2, 1, 3, 9]), at('a3', [3, 1, 4, 9]), at('b', [1, 9, 2, 17]),
    at('b2', [2, 9, 3, 17]), at('b3', [3, 9, 4, 17]), at('b4', [4, 9, 5, 17]), at('c', [1, 17, 2, 25])]),
  [{ columns: [['a', 'a2', 'a3'], ['b', 'b2', 'b3', 'b4'], ['c']], spans: [8, 8, 8] }]);
});

test('a thousand blocks below one column are worked out once', () => {
  const long = (/** @type {number} */ n) => [at('a', [1, 1, 2, 9]), at('b', [1, 9, 2, 17]),
    ...Array.from({ length: n }, (_, i) => at(`b${i}`, [2 + i, 9, 3 + i, 17]))];
  const took = (/** @type {number} */ n) => {
    const items = long(n), start = performance.now();
    equal(sideBySide(items)[0].columns[1].length, n + 1);
    return performance.now() - start;
  };
  took(50);
  // It was 900 ms here, growing with the cube of the number. A slow machine still has room.
  ok(took(1000) < 300);
});

test('widths share the room by span, round at the edges, and refuse a column under the least', () => {
  deepEqual(columnWidths([10, 8], 552, 24, 120), [293, 235]);
  deepEqual(columnWidths([7, 7, 7], 552, 24, 120), [168, 168, 168]);
  deepEqual(columnWidths([29, 29, 30], 100, 2, 30), [32, 31, 33]);
  for (const spans of [[10, 8], [1, 2, 3], [5, 5, 5, 5]]) {
    const widths = columnWidths(spans, 552, 24, 1);
    equal(widths.reduce((a, b) => a + b, 0) + 24 * (spans.length - 1), 552);
  }
  equal(columnWidths([4, 4, 4, 4, 4, 4], 552, 24, 120), undefined);
});
