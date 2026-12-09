import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mailList } from './mail-list.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';

const EM = '\u2003\u2003';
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

/** The paragraphs of one block's row. @param {string} html @param {string} id */
function row(html, id) {
  const start = html.indexOf(`<td data-block-id="${id}">`);
  return html.slice(html.indexOf('>', start) + 1, html.indexOf('</td>', start)).match(/<p>.*?<\/p>/g);
}

test('a page with a list renders Email: one paragraph per item, its marker in its words', () => {
  const html = mail([{ id: 'list', type: 'list', items: ['First point', 'Second point'] }]);
  ok(validateMailHtml(html).ok);
  deepEqual(row(html, 'list'), ['<p>• First point</p>', '<p>• Second point</p>']);
});

test('numbers from start, nests two em spaces a level, boxes task items and escapes every word', () => {
  deepEqual(row(mail([STEPS]), 'steps'), ['<p>9. Register &amp; &lt;sign&gt;</p>', '<p>10. Prepare</p>',
    `<p>${EM}◦ Notebook</p>`, `<p>${EM}◦ Pen</p>`, `<p>${EM}${EM}☑ Packed</p>`, `<p>${EM}${EM}☐ Charged</p>`]);
});

test('the list stays inside the flat mail grammar: no list, style or colour markup', () => {
  const html = mail([STEPS]);
  ok(!/<(?:ul|ol|li)\b|style=|color/i.test(row(html, 'steps').join('')));
  ok(validateMailHtml(html, transformWebToMail({ ...createM1Page(), blocks: [
    { id: 'h', type: 'heading', text: 'Workshop', level: 2 }, STEPS] }).ledger).ok);
});

test('an empty list keeps its row with one empty paragraph; a bound list is drawn by the caller', () => {
  equal(mailList({ items: [] }), '<p></p>');
  equal(mailList({ items: ['Stored'], binding: { field: 'steps' } }), undefined);
  const schema = { type: 'document', fields: [{ name: 'steps', title: 'Steps', type: 'string' }] };
  const html = mail([{ id: 'list', type: 'list', items: ['Stored'], binding: { field: 'steps' },
    text: '[steps: no value yet]' }], { doc: {}, schema });
  ok(html.includes('<td data-block-id="list"><span data-field-ref="steps"></span><p>[steps: no value yet]</p>'));
  ok(!html.includes('Stored'));
});
