import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { blockHtml, renderPageShape } from '../src/canvas/page-render.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';

function check(t, data, headings, body) {
  const page = initialPage(), section = page.sections[0];
  page.draft = false;
  section.blocks[1] = { id: 'p1', type: 'table', ...data };
  const before = structuredClone(section.blocks[1]);
  const editor = view.document.body.appendChild(view.document.createElement('bp-agility'));
  t.after(() => editor.remove());
  editor.section = section;
  const published = renderPageShape(page);
  equal(published.status, 200);
  const table = html => new DOMParser().parseFromString(html, 'text/html').querySelector('[data-block=p1]');
  for (const root of [editor.querySelector('[data-block-id=p1] table'), table(published.html),
    table(renderLive({ section }, 'wide'))]) {
    deepEqual([...root.querySelectorAll('thead th[scope=col]')].map(th => th.textContent), headings);
    deepEqual([...root.querySelectorAll('tbody tr')].map(tr => [...tr.cells].map(td => td.textContent)), body);
    equal(root.querySelectorAll('tbody th[scope=row]').length, data.headCol ? body.length : 0);
  }
  deepEqual(editor.section.blocks[1], before);
  deepEqual(section.blocks[1], before);
}

const column = key => ({ key, label: key });

test('records follow the columns and leave missing values in place beside ordinary rows', t => {
  const columns = ['day', 'time', 'fare'].map(column);
  check(t, { columns, headCol: true, rows: [
    { fare: 15, day: 'Sunday' }, ['Mon', 'AM', 10], { cells: ['Tue', 'PM', 12], fare: 99 },
    { time: null, day: 0, fare: false }, { day: '', fare: { value: 4 }, time: { text: 'Noon' } },
  ] }, ['day', 'time', 'fare'], [
    ['Sunday', '', '15'], ['Mon', 'AM', '10'], ['Tue', 'PM', '12'], ['0', '', 'false'], ['', 'Noon', '4'],
  ]);
});

test('only explicit keys supply cells, including repeated keys and names used by objects and blocks', t => {
  const columns = ['type', 'cells', 'cells', 'binding'].map(column);
  const head = ['Kind', 'Count', 'Again', 'Cover'];
  const rows = [{ type: 'video', cells: 3, binding: 'Cloth' }, { cells: 1 }, { other: 'Unrelated' }];
  check(t, { columns, head, content: { rows } }, head,
    [['video', '3', '3', 'Cloth'], ['', '1', '1', '']]);
});

test('record values use the same projected words as list cells', t => {
  const columns = ['Label', { label: 'Place' }, column('link'), column('city'), column('gone')];
  const header = ['One', 'Two', 'Three', 'Four', 'Five'];
  const city = { type: 'text', value: 'Stale', binding: { field: 'town', mode: 'text', fallback: 'York' } };
  const gone = { text: 'Private', binding: { field: 'lost', mode: 'text' } };
  const link = { type: 'link', text: '<Map>', href: '/map' };
  const hidden = { type: 'text', link: 'Private', binding: gone.binding };
  const rows = [{ Label: 'Hidden', Place: 'Hidden', link, city, gone }, hidden, { ...hidden, binding: city.binding }];
  check(t, { columns, header, rows }, header, [['', '', '<Map>', 'York', '']]);
});

test('the block renderer reads only stored data even for prototype names', () => {
  const columns = ['__proto__', 'constructor', 'fare'].map(column);
  let reads = 0;
  const row = { ['__proto__']: 'Here', constructor: 'There', get fare() { reads++; return 15; } };
  const html = blockHtml({ id: 't', type: 'table', columns, rows: [row] }, [], new Set());
  equal(reads, 0);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  deepEqual([...doc.querySelectorAll('td')].map(td => td.textContent), ['Here', 'There', '']);
});

test('two tables can read the same records in different orders', () => {
  const rows = [{ day: 'Sunday', fare: 15 }];
  const tables = [['day', 'fare'], ['fare', 'day']].map((keys, i) =>
    ({ type: 'table', id: 't' + i, columns: keys.map(column), rows }));
  const html = blockHtml({ id: 'c', type: 'columns', columns: [tables] }, [], new Set());
  const doc = new DOMParser().parseFromString(html, 'text/html');
  deepEqual([...doc.querySelectorAll('td')].map(td => td.textContent), ['Sunday', '15', '15', 'Sunday']);
});

/** The words of block p1 on the canvas, the published page and the live page. */
function shown(t, block) {
  const page = initialPage(), section = page.sections[0];
  page.draft = false;
  section.blocks[1] = { id: 'p1', ...block };
  const editor = view.document.body.appendChild(view.document.createElement('bp-agility'));
  t.after(() => editor.remove());
  editor.section = section;
  const read = html => new DOMParser().parseFromString(html, 'text/html').querySelector('[data-block=p1]').textContent;
  return [editor.querySelector('[data-block-id=p1]').textContent, read(renderPageShape(page).html),
    read(renderLive({ section }, 'wide'))];
}

const hiddenBehind = () => [{ type: 'text', value: 'Private',
  binding: { field: 'town', mode: 'text', fallback: 'York' } }];
const cardOf = body => ({ type: 'card', body });
const tableOf = rows => ({ type: 'table', columns: [{ key: 'value', label: 'City' }], rows });

for (const [order, first, second] of [['a card first', cardOf, tableOf], ['the table first', tableOf, cardOf]]) {
  test(`a list shared by a card and a table reads the same as two lists, ${order}`, t => {
    const list = hiddenBehind();
    const shared = shown(t, { type: 'columns', columns: [[first(list)], [second(list)]] });
    const own = shown(t, { type: 'columns', columns: [[first(hiddenBehind())], [second(hiddenBehind())]] });
    deepEqual(shared, own);
    for (const words of shared) {
      equal(words.includes('Private'), false, words);
      equal(words.includes('York') && words.includes('City'), true, words);
    }
  });
}

test('cells too long to read don’t bring out the values beside them', t => {
  const words = shown(t, tableOf([{ cells: Array(65536).fill('A'), value: 'Private' }]));
  for (const each of words) equal(each.includes('Private'), false, each);
  equal(words.every(each => each.includes('City')), true);
});

test('rows that match no column cost little, however many columns there are', () => {
  const columns = Array.from({ length: 2000 }, (_, i) => ({ key: `k${i}`, label: 'x' }));
  const time = row => Math.min(...[1, 2, 3].map(() => {
    const block = { id: 't', type: 'table', columns, rows: Array.from({ length: 2000 }, () => ({ ...row })) };
    const from = performance.now();
    blockHtml(block, [], new Set());
    return performance.now() - from;
  }));
  const plain = time({ cells: [] }), records = time({ other: 1 });
  equal(records < 8 * plain + 100, true, `${Math.round(records)} ms, and ${Math.round(plain)} ms for rows with cells`);
});
