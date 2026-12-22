// The same rule as old-types-fields.test.mjs, in the places a stored page rarely has one: an unknown block or field in
// a choice, a chart's label, a mark, a binding. Readers get the words beside it and none of its own; its author gets
// them. Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { emailOf, pageOf, SURFACES } from '../test-support/old-types.mjs';

const NOTE = 'Ask legal', PICTURE = 'https://example.com/a.png', odd = { type: 'x-odd', text: NOTE };
const kept = { type: 'text', value: 'Kept' }, block = { type: 'paragraph', text: 'Kept' };
/** @type {Record<string, any>} */
const CORNERS = {
  'in a summary': { type: 'expandable', summary: [kept, odd], blocks: [block] },
  'as a summary': { type: 'expandable', summary: odd, blocks: [block] },
  'as a question and in a prompt': { type: 'form', title: 'Kept', questions: [odd, { prompt: [odd] }] },
  'as a choice': { type: 'form', title: 'Kept', questions: [{ prompt: 'Which', options: ['a', odd] }] },
  'as a chart’s label and point': { type: 'chart', caption: 'Kept', series: [{ label: [odd], points: [1, odd] }] },
  'as a figure’s value': { type: 'stat', label: 'Kept', value: odd, body: [odd] },
  'as a step’s source': { type: 'stage', title: 'Kept', detail: odd, source: odd },
  'in a caption': { type: 'figure', src: PICTURE, alt: 'Kept', caption: [odd] },
  'as a picture in a gallery': { type: 'gallery', items: [odd, { src: PICTURE, alt: 'Kept' }] },
  'as a card’s picture and action': { type: 'card', title: 'Kept', media: odd, action: odd },
  'as a mark': { type: 'paragraph', content: [{ ...kept, marks: [{ type: 'comment', text: NOTE }] }] },
  'on a link': { type: 'paragraph', content: [{ type: 'link', href: PICTURE, title: NOTE, children: [kept] }] },
  'in attrs': { type: 'paragraph', text: 'Kept', attrs: { note: NOTE } },
  'beside the blocks of a rich value': { type: 'paragraph', text: { blocks: [block], note: NOTE } },
  'in a binding': { type: 'paragraph', text: 'Old', binding: { field: 'none', fallback: 'Kept', note: NOTE } },
  'in a list in a list': { type: 'list', items: ['Kept', { text: 'One', children: [{ type: 'list', items: [odd] }] }] },
  'on a cell': { type: 'table', rows: [[{ text: 'Kept', note: NOTE }, { value: odd }]] },
  'in code': { type: 'code', code: [kept, odd] },
  'in the contents': { type: 'toc', items: [{ text: 'Kept' }, odd] },
};

for (const [where, stored] of Object.entries(CORNERS)) {
  test(`what nobody knows ${where} reaches the author, and no reader`, () => {
    const page = pageOf(stored);
    for (const [surface, draw] of Object.entries(SURFACES)) {
      const text = draw(page);
      assert.match(text, /Kept/, surface);
      if (surface === 'editor') assert.match(text, /Readers don’t see.*Ask legal/);
      else assert.doesNotMatch(text, /legal|x-odd/i, surface);
    }
    for (const html of [renderPageShape(page).html, emailOf(page)]) assert.doesNotMatch(html, /legal|x-odd/i);
  });
}
