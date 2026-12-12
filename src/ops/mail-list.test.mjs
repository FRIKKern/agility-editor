import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { LIST_ITEM, listBox } from './mail-list-style.js';
import { mailList } from './mail-list.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';

const STEPS = { id: 'steps', type: 'list', ordered: true, start: 9, items: ['Register & <sign>', {
  text: 'Prepare', children: [{ type: 'list', items: ['Notebook', { text: 'Pen', children: [
    { type: 'list', task: true, items: [{ text: 'Packed', checked: true }, 'Charged'] }] }] }],
}] };

/** A page of one heading and `blocks`, through the mail transform and renderer as the Email preview runs them. */
function mail(/** @type {any[]} */ blocks, context = undefined) {
  const section = createM1Page();
  section.blocks = [{ id: 'h', type: 'heading', text: 'Workshop', level: 2 }, ...blocks];
  const ir = transformWebToMail(section, context);
  return renderMailHtml(ir.chunks.flatMap(({ nodes }) => nodes), { expectedSpec: ir.ledger });
}

/** The markup of one block's row. @param {string} html @param {string} id */
function row(html, id) {
  const start = html.indexOf(`<td data-block-id="${id}">`);
  return html.slice(html.indexOf('>', start) + 1, html.indexOf('</td>', start));
}

/** A row's markup without its styles, to read its structure and words. @param {string} markup */
const bare = (markup) => markup.replace(/ style="[^"]*"/g, '');
const item = (words) => `<div dir="auto">${words}</div>`;

test('a list is a real list in Email, so a screen reader announces it: one item per point', () => {
  const html = mail([{ id: 'list', type: 'list', items: ['First point', 'Second point'] }]);
  ok(validateMailHtml(html).ok);
  equal(bare(row(html, 'list')), `<ul><li>${item('First point')}</li><li>${item('Second point')}</li></ul>`);
});

test('a numbered list keeps its start; nested lists sit in their item; a task item keeps its box in its words', () => {
  equal(bare(row(mail([STEPS]), 'steps')), `<ol start="9"><li>${item('Register &amp; &lt;sign&gt;')}</li>`
    + `<li>${item('Prepare')}<ul><li>${item('Notebook')}</li><li>${item('Pen')}`
    + `<ul role="list"><li>${item('☑ Packed')}</li><li>${item('☐ Charged')}</li></ul></li></ul></li></ol>`);
  equal(bare(row(mail([{ id: 'one', type: 'list', ordered: true, items: ['Alone'] }]), 'one')),
    `<ol><li>${item('Alone')}</li></ol>`, 'a list from 1 needs no start');
});

test('inline styles only: each level draws its own bullet, a task list none, and the items sit tight', () => {
  const markup = row(mail([STEPS]), 'steps');
  deepEqual(markup.match(/<[uo]l[^>]*>/g), [`<ol start="9"${listBox(0, 'decimal')}>`, `<ul${listBox(1)}>`,
    `<ul${listBox(2, 'none')}>`]);
  ok(listBox(0).includes('list-style-type: disc;') && listBox(1).includes('circle') && listBox(2).includes('square'));
  ok(listBox(0).includes('margin: 1em 0 1em 24px; padding: 0;'), 'the margin Outlook reads, the same everywhere');
  equal(markup.match(/<li[^>]*>/g)?.length, 6);
  ok(markup.match(/<li[^>]*>/g)?.every((tag) => tag === `<li${LIST_ITEM}>`));
  ok(!/color|class=/.test(markup));
});

test('the mail grammar reads a list back only whole, closed by its own tags and in its own styles', () => {
  const html = mail([STEPS]);
  ok(validateMailHtml(html, transformWebToMail({ ...createM1Page(), blocks: [
    { id: 'h', type: 'heading', text: 'Workshop', level: 2 }, STEPS] }).ledger).ok);
  for (const [broken, why] of [
    [html.replace('</ul></li></ul>', '</ol></li></ul>'), 'a list closed by the other tag'],
    [html.replace('</li></ol>', '</ol>'), 'an item left open'],
    [html.replace(LIST_ITEM, ' style="margin: 0;"'), 'any other item margin'],
    [html.replace('list-style-type: circle;', 'list-style-type: disc;'), 'another level\'s bullet'],
    [html.replace('<li', '<p>Loose</p><li'), 'a paragraph inside a list'],
    [html.replace('start="9"', 'start="nine"'), 'a start that is not a number'],
  ]) equal(validateMailHtml(broken).ok, false, why);
});

test('an empty list keeps its row with one empty paragraph; a bound list is drawn by the caller', () => {
  equal(mailList({ items: [] }), '<p></p>');
  equal(mailList({ items: ['Stored'], binding: { field: 'steps' } }), undefined);
  const schema = { type: 'document', fields: [{ name: 'steps', title: 'Steps', type: 'string' }] };
  const html = mail([{ id: 'list', type: 'list', items: ['Stored'], binding: { field: 'steps' },
    text: '[steps: no value yet]' }], { doc: {}, schema });
  ok(html.includes('<td data-block-id="list"><span data-field-ref="steps"></span>'
    + '<p dir="auto">[steps: no value yet]</p>'));
  ok(!html.includes('Stored'));
});
