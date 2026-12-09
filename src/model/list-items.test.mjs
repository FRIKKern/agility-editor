import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { displayBlock } from './bound-display.js';
import { listLines, listName, listOf } from './list-items.js';

const lines = (/** @type {any} */ block) => listLines(/** @type {any} */ (listOf(block)))
  .map(({ indent, marker, text }) => `${indent}|${marker}|${text}`);

test('reads every PortableDoc item shape: strings, numbers, inline runs and records', () => {
  const block = { id: 'l', type: 'list', items: ['One', 2, [{ text: 'Rich ' }, { text: 'runs', marks: ['strong'] }],
    { text: 'Four' }, { content: [{ text: 'Five' }] }] };
  deepEqual(lines(block), ['0|•|One', '0|•|2', '0|•|Rich runs', '0|•|Four', '0|•|Five']);
});

test('numbers from start, boxes task items and bullets each level like a browser', () => {
  const deeper = { text: 'Deeper', children: [{ type: 'list', items: ['Deepest'] }] };
  const ten = { text: 'Ten', children: [{ type: 'list', items: ['Deep', deeper] }] };
  deepEqual(lines({ id: 'l', type: 'list', ordered: true, start: 9, items: ['Nine', ten] }),
    ['0|9.|Nine', '0|10.|Ten', '1|◦|Deep', '1|◦|Deeper', '2|▪|Deepest']);
  const task = { id: 'l', type: 'list', task: true, ordered: true, items: [{ text: 'Done', checked: true }, 'Open'] };
  deepEqual(lines(task), ['0|☑|Done', '0|☐|Open']);
});

test('an item with no words and no nested list is left out, so numbering agrees on every surface', () => {
  deepEqual(lines({ id: 'l', type: 'list', ordered: true, items: ['A', '  ', {}, [], { text: '\u200b' }, 'B'] }),
    ['0|1.|A', '0|2.|B']);
  deepEqual(lines({ id: 'l', type: 'list', items: [{ children: [{ type: 'list', items: ['Only nested'] }] }] }),
    ['0|•|', '1|◦|Only nested']);
  deepEqual(lines({ id: 'l', type: 'list', items: ['Squeezed \n  words\there'] }), ['0|•|Squeezed words here']);
});

test('lists nest at most six levels below the block', () => {
  /** @type {any} */ let list = { type: 'list', items: ['Leaf'] };
  for (let i = 0; i < 9; i++) list = { type: 'list', items: [{ text: `Level ${8 - i}`, children: [list] }] };
  equal(lines({ ...list, id: 'l' }).length, 7);
});

test('only an unbound list block is read as a list; a bound one shows its placeholder words instead', () => {
  equal(listOf({ id: 'p', type: 'paragraph', text: 'x' }), null);
  equal(listOf(null), null);
  const bound = { id: 'l', type: 'list', items: ['Stored'], binding: { field: 'steps' } };
  equal(listOf(bound), null);
  equal(displayBlock(bound).text, '[steps: no value yet]');
  deepEqual(listOf({ id: 'l', type: 'list' }), { ordered: false, start: 1, task: false, items: [] });
});

test('a list is named by its first words, else "List", never its id', () => {
  equal(listName(/** @type {any} */ (listOf({ id: 'l', type: 'list', items: [' ', 'First'] }))), 'First');
  equal(listName(/** @type {any} */ (listOf({ id: 'l-3f', type: 'list', items: [] }))), 'List');
});
