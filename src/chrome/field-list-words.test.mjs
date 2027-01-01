import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { parseClipboard, serializeClipboard } from '../core/clipboard.js';
import { planReplaceAll, searchBlocks } from '../core/doc-search.js';
import { createStack } from '../history/stack.js';
import { blockName } from '../model/block-name.js';
import { blockSaid } from '../model/block-said.js';
import { displayBlock } from '../model/bound-display.js';
import { listItem } from '../model/list-items.js';
import { mailList } from '../ops/mail-list.js';
import { applyBlockPatch, applySectionOp } from '../ops/patch-block.js';
import { canvas, checkpoint, copyEdit, email, fields, fromFood, inspector, JSDOM, page, plain, terminal, web }
  from '../../test-support/field-list-page.mjs';

const surfaces = { web, canvas, email, plain, terminal };
const missing = '[Food: no value yet]';
const food = (fallback = '') => ({ field: 'food', mode: 'text', ...(fallback && { fallback }) });
const list = (fallback = '') => ({ type: 'list', items: ['Stored'], binding: food(fallback) });
const inside = (child, text = 'Menu') => ({ type: 'list', items: [{ text, children: [child] }] });
const column = (child) => ({ type: 'columns', columns: [{ blocks: [
  { id: 'first', ...child }, { id: 'last', type: 'paragraph', text: 'After' },
] }] });

for (const [where, wrap] of Object.entries({ 'inside a list': inside, 'in a column': column,
  'inside a list in a column': child => column(inside(child)), 'two levels down': child => inside(inside(child)) })) {
  for (const [name, draw] of Object.entries(surfaces)) {
    test(`${name} shows a list from a field ${where} with its value, fallback or neither`, () => {
      for (const fallback of ['Pear', '']) for (const food of ['Peach', '']) {
        const section = page(wrap(list(fallback))), before = structuredClone(section);
        const output = draw(section, food ? { food } : {});
        const expected = food || fallback || (draw === canvas ? missing : '');
        doesNotMatch(output, /Stored/);
        if (expected) ok(output.includes(expected), expected);
        for (const word of ['Peach', 'Pear', missing]) equal(output.includes(word), word === expected, word);
        if (where.includes('column')) match(output, /After/);
        if (where !== 'in a column') match(output, /Menu/);
        deepEqual(section, before);
      }
    });
  }
}

for (const place of ['alone', 'inside another list']) {
  test(`Copy my edit keeps the field words and the typed items of a list ${place}`, () => {
    const typed = { type: 'list', items: ['Typed one', 'Typed two'] };
    for (const fallback of ['Pear', undefined]) {
      const bound = fromFood(typed, fallback);
      const section = place === 'alone' ? bound : page(inside(bound.blocks[1]));
      for (const values of [{ food: 'Peach' }, {}]) {
        const lines = [values.food ?? fallback, ...typed.items].filter(Boolean).join('\n');
        equal(copyEdit(section, values), place === 'alone' ? lines : 'Menu\n' + lines);
      }
    }
  });
}

for (const place of ['alone', 'inside another column']) {
  for (const [name, draw] of Object.entries(surfaces)) {
    test(`${name} shows the field of a Columns block ${place}`, () => {
      const child = { type: 'columns', columns: [[{ type: 'paragraph', text: 'Old left' }]] };
      for (const fallback of ['Pear', undefined]) {
        const bound = fromFood(child, fallback);
        const section = place === 'alone' ? bound : page(column({ ...bound.blocks[1], id: 'inner' }));
        for (const values of [{ food: 'Peach' }, {}, { food: '' }]) {
          const output = draw(section, values);
          const expected = values.food ?? fallback ?? (draw === canvas ? missing : '');
          doesNotMatch(output, /Old left/);
          for (const word of ['Peach', 'Pear', missing]) equal(output.includes(word), word === expected, word);
          if (place !== 'alone') match(output, /After/);
        }
      }
    });
  }
}

test('Terminal keeps the Columns title before a list from a field', () => {
  const section = page({ ...column(list()), title: 'Lunch choices' });
  match(terminal(section, { food: 'Peach' }), /Lunch choices[\s\S]*Peach[\s\S]*After/);
});

for (const draw of [plain, terminal]) for (const nested of [false, true]) {
  test(`${draw.name} keeps the words of ${nested ? 'nested ' : ''}Columns before a list from a field`, () => {
    for (const own of [
      { text: 'Typed' }, { content: 'Typed' }, { text: 'Typed', content: 'Older' },
      { title: 'Lunch', text: 'Typed' }, { title: 'Lunch', content: 'Typed' },
    ]) {
      for (const [food, fallback, item] of [['Peach', 'Pear', 'Peach'], ['', 'Pear', 'Pear'], ['', '', '']]) {
        const block = { ...column(list(fallback)), ...own };
        const section = page(nested ? { type: 'columns', content: 'Outer', columns: [[block]] } : block);
        const output = draw(section, food ? { food } : {});
        const words = ['Welcome', nested && 'Outer', own.title, 'Typed', item, 'After'].filter(Boolean);
        if (draw === plain) equal(output, words.join('\n\n'));
        else deepEqual(output.match(/[a-z]+/gi), words);
      }
    }
  });
}

test('the list panel updates the lines below an item while the author edits it', t => {
  const view = inspector(t);
  for (const fallback of ['Pear', '']) {
    const block = { id: fallback || 'p1', ...inside(inside(list(fallback))) };
    view.sync({ block, fields });
    const input = /** @type {HTMLInputElement} */ (view.panel.querySelector('[name=list-item]'));
    input.value = 'Lunch';
    for (const food of ['Peach', '']) {
      view.sync({ block, fields, values: food ? { food } : {} });
      const line = [...view.panel.querySelectorAll('p')].find(node => node.textContent.startsWith('▪'));
      equal(line?.textContent, '▪ ' + (food || fallback || missing));
      equal(view.panel.querySelector('[name=list-item]'), input);
      equal(input.value, 'Lunch');
    }
  }
});

test('an inner list has one item and field words stay text', () => {
  const section = page(inside(list())), values = { food: '<b>Peach & pear</b>' };
  for (const draw of [web, canvas, email]) {
    const html = draw(section, values);
    doesNotMatch(html, /<b>|Stored/);
    const nested = JSDOM.fragment(html).querySelectorAll('li li');
    equal(nested.length, 1);
    equal(nested[0].textContent, values.food);
  }
  for (const draw of [plain, terminal]) ok(draw(section, values).includes('◦ ' + values.food));
});

test('a list in a list reads as its fallback, or as nothing, where no values are given', () => {
  for (const fallback of ['Pear', '']) {
    const block = { id: 'p1', ...inside(list(fallback), '') };
    const { lists } = listItem(block.items[0]);
    equal(lists.length, fallback ? 1 : 0);
    equal(lists[0]?.items[0]?.text ?? '', fallback);
    doesNotMatch(mailList(block), /Stored/);
    if (fallback) match(mailList(block), /Pear/);
    equal(blockName(block, { food: 'Peach' }, fields), 'Peach');
    match(blockSaid(displayBlock(block, { food: 'Peach' }, fields)), /Peach/);
    const section = page(block);
    deepEqual(searchBlocks(section, 'Stored'), []);
    deepEqual(planReplaceAll(section, 'Stored', 'Other').batch.ops, []);
  }
});

test('Email reads the inner field from its checkpoint and keeps the field reference', () => {
  const section = page(inside(list('Pear')));
  const schema = { type: 'document', fields: [{ ...fields[0], type: /** @type {const} */ ('string') }] };
  const html = checkpoint(section, { doc: { food: 'Peach' }, schema });
  match(html, /data-field-ref="food"/);
  match(html, /Peach/);
  doesNotMatch(html, /Stored|Pear/);
});

test('search finds the field words in an inner list, and Replace leaves them', () => {
  const section = page(inside(list('Pear')));
  const schema = { type: 'document', fields: [{ ...fields[0], type: /** @type {const} */ ('string') }] };
  const source = { section, schema, doc: { food: 'Peach' } };
  deepEqual(searchBlocks(source, 'Peach').map(hit => hit.fieldKey), ['food']);
  deepEqual(searchBlocks(source, 'Pear'), []);
  deepEqual(planReplaceAll(source, 'Peach', 'Other').batch.ops, []);
  equal(searchBlocks(section, 'Pear').length, 1);
  deepEqual(searchBlocks(page(list()), 'Stored'), []);
  equal(plain(page(list())).includes('Stored'), false);
});

test('search passes over a list in Columns that show another field', () => {
  const schema = { type: 'document', fields: ['food', 'place'].map(name => (
    { ...fields[0], name, type: /** @type {const} */ ('string') })) };
  const doc = { food: 'Peach', place: 'Garden' };
  const shown = { section: page(column(list('Pear'))), schema, doc };
  deepEqual(searchBlocks(shown, 'Peach').map(hit => hit.fieldKey), ['food']);
  const section = page({ ...column(list('Pear')), binding: { field: 'place', mode: 'text' } });
  doesNotMatch(web(section, doc), /Peach/);
  for (const word of ['Peach', 'Pear', 'Stored']) deepEqual(searchBlocks({ section, schema, doc }, word), []);
});

test('an outer edit, undo, redo and copy keep the inner list as it was', t => {
  const section = page(inside(list('Pear'))), saved = structuredClone(section);
  const view = inspector(t);
  view.sync({ block: section.blocks[1], fields, values: { food: 'Peach' } });
  const input = /** @type {HTMLInputElement} */ (view.panel.querySelector('[name=list-item]'));
  input.value = 'Lunch';
  const { set } = view.readPatch();
  const history = createStack({ apply: applySectionOp });
  history.begin('Edit menu');
  const result = applyBlockPatch(section, { op: 'patch-block', id: 'p1', set });
  history.record(result.inverse);
  history.commit();
  const expected = { id: 'p1', ...inside(list('Pear'), 'Lunch') };
  deepEqual(result.section.blocks[1], expected);
  const undo = history.undo(result.section);
  deepEqual(undo.section, saved);
  const redo = history.redo(undo.section);
  deepEqual(redo.section.blocks[1], expected);
  deepEqual(parseClipboard(serializeClipboard([redo.section.blocks[1]])).blocks, [expected]);
});

test('paragraphs, headings, lists, pictures and links in a column use the same values as standalone blocks', () => {
  const cases = [
    [{ type: 'paragraph', text: 'Stored', binding: food('Pear') }, 'Peach', 'Pear'],
    [{ type: 'heading', heading: 'Stored', level: 2, binding: food('Pear') }, 'Peach', 'Pear'],
    [list('Pear'), 'Peach', 'Pear'],
    [{ type: 'figure', src: '/old.png', alt: 'Fruit', binding: { field: 'pic', mode: 'media',
      fallback: '/pear.png' } }, '/peach.png', '/pear.png'],
    [{ type: 'action', label: 'Fruit', href: '/old', binding: { field: 'to', mode: 'link',
      fallback: 'https://pear.example' } }, 'https://peach.example', 'https://pear.example'],
  ];
  for (const [child, live, fallback] of /** @type {any[][]} */ (cases)) {
    for (const draw of [web, canvas]) {
      const section = page(column(child));
      const output = draw(section, { food: 'Peach', pic: '/peach.png', to: 'https://peach.example' });
      ok(output.includes(live), live);
      ok(!output.includes(fallback), fallback);
      doesNotMatch(output, /Stored|\/old/);
      ok(draw(section, {}).includes(fallback), fallback);
      const { field, mode } = child.binding;
      const empty = web(page(column({ ...child, binding: { field, mode } })), {});
      doesNotMatch(empty, /Stored|\/old|no value yet|Fruit/);
      match(empty, /After/);
    }
  }
});
