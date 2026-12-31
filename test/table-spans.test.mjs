import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { view } from '../test-support/held-saves.mjs';

function check(data, expected) {
  const block = { id: 'fares', type: 'table', ...data };
  const section = { id: 's', type: 'section', blocks: [structuredClone(block)], layout: { mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true } }, relations: [] } };
  const editor = view.document.body.appendChild(view.document.createElement('bp-agility'));
  editor.section = section;
  const page = renderPageShape({ id: 'page', draft: false, rev: '1', updatedAt: null,
    fields: [], sections: [section], readingOrder: ['fares'] });
  assert.equal(page.status, 200);
  const roots = { canvas: editor, published: JSDOM.fragment(page.html),
    live: JSDOM.fragment(renderLive({ section }, 'wide')) };
  for (const [name, root] of Object.entries(roots)) {
    const table = root.querySelector('table');
    assert.deepEqual(Array.from(table.rows, row => Array.from(row.cells, cell =>
      [cell.localName, cell.scope, cell.textContent, cell.rowSpan, cell.colSpan])), expected, name);
  }
  assert.deepEqual(editor.section.blocks[0], block);
  assert.deepEqual(section.blocks[0], block);
}

const heading = word => ['th', 'col', word, 1, 1];
const cell = (word, rows = 1, cols = 1) => ['td', '', word, rows, cols];

test('Sunday heads both fares without shifting the second fare', () => {
  check({ head: ['Day', 'Fare'], headCol: true, rows: [['Sunday', '10'], { cells: ['', '15'] }],
    spans: [{ row: 0, col: 0, rowspan: 2 }] }, [
    [heading('Day'), heading('Fare')],
    [['th', 'row', 'Sunday', 2, 1], cell('10')],
    [cell('15')],
  ]);
});

test('body coordinates start below a promoted header and never cover other words', () => {
  const long = 'With a ticket bought in advance '.repeat(6).trim();
  check({ header: true,
    rows: [['A', 'B', 'C'], ['Pass', '', '10'], ['', '', '15'], ['Price', 0, ''], ['Note', long, '']],
    spans: [{ row: -1, col: 0, rowspan: 2 }, { row: 0, col: 0, rowspan: 2, colspan: 2 },
      { row: 2, col: 0, colspan: 2 }, { row: 3, col: 0, colspan: 2 }] }, [
    [heading('A'), heading('B'), heading('C')],
    [cell('Pass', 2, 2), cell('10')],
    [cell('15')],
    [cell('Price'), cell('0'), cell('')],
    [cell('Note'), cell(long), cell('')],
  ]);
});

test('conflicting spans stay separate beside a sound column merge', () => {
  check({ rows: [['Left', '', 'Right', ''], ['', '', 'End', '']],
    spans: [{ row: 0, col: 0, colspan: 2 }, { row: 0, col: 1, rowspan: 2 },
      { row: 0, col: 2, colspan: 2 }, { row: 1, col: 2, colspan: 1e30 }] }, [
    [cell('Left'), cell(''), cell('Right', 1, 2)],
    [cell(''), cell(''), cell('End'), cell('')],
  ]);
});
