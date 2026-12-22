// A block inside a section that is filled from a document field shows the field's value, whatever kind of value it is,
// and never what was stored under it, on the published page, /live and the editor's canvas. Pure Node and jsdom.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { pageOf, SURFACES } from '../test-support/old-types.mjs';

const inline = (/** @type {string} */ value) => [{ type: 'text', value }];
const OLD = inline('Old words');
const STORED = {
  paragraph: { type: 'paragraph', content: OLD }, quote: { type: 'quote', content: OLD, attribution: 'Sam Example' },
  heading: { type: 'heading', level: 2, content: OLD }, callout: { type: 'callout', title: 'Kept', content: OLD },
  cards: { type: 'cards', items: [{ title: 'Old words', text: OLD }] },
};
const doc = (/** @type {object} */ node) =>
  ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', ...node }] }] });
/** Each value, its field type and what is shown. @type {Record<string, [any, string, string]>} */
const VALUES = {
  'a live value': ['Live words', 'string', 'Live words'], 'only a fallback': [undefined, 'string', 'Fallback'],
  'a rich value': [doc({ text: 'Live words' }), 'portableDoc', 'Live words'],
  'a rich value as PortableDoc': [doc({ value: 'Live words' }), 'portableDoc', 'Live words'],
  'a value of 0': [0, 'number', '0'], 'a value of no': [false, 'boolean', 'false'],
};
/** Types of this editor that hold other words than their field's. */
const HOLDERS = {
  ...STORED, card: { type: 'card', title: 'Old words' }, list: { type: 'list', items: ['Old words'] },
  table: { type: 'table', rows: [['Old words']] }, tabs: { type: 'tabs', tabs: [{ label: 'Old words', blocks: [] }] },
  steps: { type: 'steps', steps: [{ title: 'Old words' }] },
  expandable: { type: 'expandable', summary: 'Old words', blocks: [] },
  columns: { type: 'columns', columns: [[{ type: 'paragraph', text: 'Old words' }]] },
  hero: { type: 'hero', heading: 'Old words', text: 'Old words', slots: { body: 'Old words' } },
  form: { type: 'form', title: 'Old words', intro: 'Old words', questions: [{ prompt: 'Old words' }] },
  code: { type: 'code', code: 'Old words' }, eyebrow: { type: 'eyebrow', text: 'Old words' },
  ingress: { type: 'ingress', text: 'Old words' }, stat: { type: 'stat', value: 'Old words', label: 'Old words' },
  'action with a text': { type: 'action', text: 'Old words', label: 'Old words', href: 'https://example.com/' },
  'link with a text': { type: 'link', text: 'Old words', label: 'Old words', href: 'https://example.com/' },
  'heading with a heading': { type: 'heading', level: 2, heading: 'Old words', text: 'Old words' },
};
for (const [what, [value, , shown]] of Object.entries(VALUES)) {
  if (value === undefined) continue;
  test(`a block in a section shows ${what} once, and nothing old`, () => {
    const wrong = Object.entries(HOLDERS).flatMap(([name, stored]) => {
      const block = { ...stored, id: 'in', binding: { field: 'lead', fallback: 'Fallback',
        ...(/text$/.test(name) && { mode: 'text' }) } };
      const page = pageOf({ type: 'section', blocks: [block] }, { lead: value });
      return Object.entries(SURFACES).flatMap(([surface, draw]) => {
        let text;
        try { text = draw(page); } catch (error) { text = `threw ${error.message}`; }
        return text.split(shown).length === 2 && !/Old|Fallback|threw/.test(text) ? []
          : [`${name}, ${surface}: ${text.slice(0, 120)}`];
      });
    });
    assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} fail`);
  });
}

test('an empty value shows nothing old, and a fallback only when there is no value', () => {
  for (const [name, stored] of Object.entries(HOLDERS)) {
    const mode = /text$/.test(name) && { mode: 'text' };
    const block = { ...stored, id: 'in', binding: { field: 'lead', fallback: 'Fallback', ...mode } };
    const kept = { type: 'paragraph', text: 'Beside it' }, held = { type: 'section', blocks: [kept, block] };
    for (const [surface, draw] of Object.entries(SURFACES)) {
      const empty = draw(pageOf(held, { lead: '' }));
      assert.match(empty, /Beside it/);
      assert.doesNotMatch(empty, /Old|Fallback/, `${name} on ${surface}`);
    }
  }
});

test('a picture or a link in a section takes its address from the field, and no old one', () => {
  const picture = { type: 'figure', src: 'https://example.com/old.png', alt: 'A map' };
  const link = { type: 'action', label: 'Read on', href: 'https://example.com/old' };
  for (const block of [picture, link]) {
    const held = { type: 'section', blocks: [{ ...block, binding: { field: 'lead' } }] };
    const { html } = renderPageShape(pageOf(held, { lead: 'https://example.com/new.png' }));
    assert.match(html, /new\.png/);
    for (const lead of [0, false, 'https://example.com/new.png']) {
      assert.doesNotMatch(renderPageShape(pageOf(held, { lead })).html, /example\.com\/old/);
    }
  }
});
