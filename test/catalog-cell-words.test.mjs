// Read the actual canvas and site DOM, including the names exposed to assistive technology.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderCanvas } from '../src/canvas/grid.js';
import { blockHtml, renderPageShape } from '../src/canvas/page-render.js';

const list = items => ({ type: 'list', items });
const paragraph = text => ({ type: 'paragraph', text });
const paragraphs = [paragraph('Zone 1'), paragraph('20 seats')];
const runs = [{ type: 'text', value: 'Mi' }, { text: 'lk', bold: true },
  { type: 'link', text: 'shake', href: '/menu' }, '!'];

function both(t, block) {
  const section = { id: 'story', type: 'section', blocks: [{ id: 'sample', ...block }],
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true } }, relations: [] } };
  const before = structuredClone(section);
  const page = renderPageShape({ id: 'home', draft: false, rev: '1', updatedAt: null, sections: [section],
    readingOrder: ['sample'], fields: [] });
  assert.equal(page.status, 200, JSON.stringify(page.findings));
  const { window } = new JSDOM(page.html);
  t.after(() => window.close());
  const { document } = window, canvas = document.createElement('div');
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, showTypeNames: false });
  assert.deepEqual(section, before);
  return [canvas.querySelector('[data-block-id=sample]').firstElementChild, document.querySelector('[data-block=sample]')];
}

const allergens = ['Milk', 'Soy'];
const fromField = (block, fallback) => ({ ...block, binding: { field: 'food', mode: 'text', ...(fallback && { fallback }) } });
const priced = [{ text: 'Pre' }, fromField({ text: 'Old' }, 'paid'), { text: '!' }];
for (const [name, cell, expected] of [
  ['pieces of one sentence', ['Book ', 'a seat'], 'Book a seat'],
  ['a sign and its number', ['$', '25'], '$25'],
  ['an accent of its own', ['Cafe', '\u0301'], 'Cafe\u0301'],
  ['a word in two pieces', { type: 'paragraph', text: ['Rain', 'coat'] }, 'Raincoat'],
  ['a list under its heading', [{ ...list(allergens), heading: 'Allergens' }], 'Allergens • Milk • Soy'],
  ['a heading and no items', [{ ...list([]), heading: 'Allergens' }], 'Allergens'],
  ['a word from a field', priced, 'Prepaid!'],
  ['a list from a field in a list', list([{ text: 'Menu', children: [fromField(list(['Old']), 'Soup')] }]), '• Menu ◦ Soup'],
  ['a list from an empty field in a list', list([{ text: 'Menu', children: [fromField(list(['Old']))] }]), '• Menu'],
  ['list of strings', list(allergens), '• Milk • Soy'],
  ['list of records', { blocks: [list([{ text: 'Milk' }, { content: 'Soy' }])] }, '• Milk • Soy'],
  ['nested lists', { content: [list([{ text: 'Milk', children: [list(['Soy'])] }])] }, '• Milk ◦ Soy'],
  ['paragraphs', paragraphs, 'Zone 1 20 seats'],
  ['blocks around a list', [paragraph('Menu'), list(allergens), paragraph('Today')], 'Menu • Milk • Soy Today'],
]) {
  test('cell with ' + name + ' separates words on canvas and site', t => {
    for (const table of both(t, { type: 'table', rows: [[cell, runs, { blocks: paragraphs }]] })) {
      assert.deepEqual([...table.querySelectorAll('td')].map(td => td.textContent),
        [expected, 'Milkshake!', 'Zone 1 20 seats']);
      assert.equal(table.getAttribute('aria-label'), expected);
    }
  });
}

test('cell lists keep their markers and projected words as text', t => {
  const item = { text: [{ type: 'text', value: 'Old', binding: { field: 'food', fallback: '<b>Milk</b>' } }],
    checked: true, children: [{ ...list(['Soy & nuts']), ordered: true, start: 3 }] };
  const hidden = { ...list(['Private']), binding: { field: 'gone', mode: 'text' } };
  const rows = [[{ blocks: [hidden, { ...list([item]), task: true }] }]];
  for (const table of both(t, { type: 'table', head: ['Allergens'], rows })) {
    assert.equal(table.querySelector('td').textContent, '☑ <b>Milk</b> 3. Soy & nuts');
    assert.equal(table.querySelector('b'), null);
    assert.doesNotMatch(table.outerHTML, /Old|Private/);
  }
});

for (const title of [paragraphs, { blocks: paragraphs }]) {
  test('card title and name separate paragraphs in ' + (title.blocks ? 'a wrapper' : 'an array'), t => {
    for (const card of both(t, { type: 'card', slots: { title, body: paragraphs } })) {
      assert.equal(card.querySelector('strong').textContent, 'Zone 1 20 seats');
      assert.equal(card.getAttribute('aria-label'), 'Zone 1 20 seats');
      assert.deepEqual([...card.querySelectorAll('p + p')].map(p => p.textContent), ['Zone 1', '20 seats']);
    }
  });
}

test('a title keeps a word from a field in its sentence', t => {
  for (const card of both(t, { type: 'card', title: priced })) {
    assert.equal(card.querySelector('strong').textContent, 'Prepaid!');
    assert.equal(card.getAttribute('aria-label'), 'Prepaid!');
  }
});

test('a title keeps adjacent inline runs together up to the next paragraph', t => {
  for (const card of both(t, { type: 'card', title: [...runs, paragraph('Today')] })) {
    assert.equal(card.querySelector('strong').textContent, 'Milkshake! Today');
    assert.equal(card.getAttribute('aria-label'), 'Milkshake! Today');
  }
});

test('deep and oversized cell lists stop at the existing projection and reader limits', () => {
  let nested = list(['Beyond']);
  for (let i = 0; i < 1000; i++) nested = list([{ text: 'Near', children: [nested] }]);
  const rows = [[nested, list(Array(65536).fill('Oversized')), 'After']];
  const html = blockHtml({ id: 'table', type: 'table', rows }, undefined, new Set());
  assert.match(html, /• Near ◦ Near ▪ Near/);
  assert.doesNotMatch(html, /Beyond|Oversized/);
  assert.match(html, />After<\/td>/);
});
