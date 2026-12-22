// A block that a document field fills, inside a section or another older container, is its field's value and nothing
// else. Every type of the contracts and every older one, with every field it could store filled with old words, times
// every kind of value: a new type is in the test the day it gets a contract. Readers' HTML is read with its attributes.
// Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { blockHtml, renderPageShape } from '../src/canvas/page-render.js';
import { OLDER_TYPES } from '../src/model/content-fields.js';
import { liveReaderBlock } from '../src/model/reader-words.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { editorOf, pageOf } from '../test-support/old-types.mjs';

const TYPES = [...new Set([...Object.keys(TYPE_CONTRACTS), ...OLDER_TYPES, 'body', 'custom', 'field-bound', 'x-odd'])];
const OLD = 'Old words', PICTURE = 'https://example.com/old.png', run = [{ type: 'text', value: OLD }];
const words = [{ type: 'paragraph', text: OLD }];
const record = { title: OLD, text: OLD, label: OLD, value: OLD, src: PICTURE, prompt: OLD, blocks: words,
  cells: [OLD], code: OLD };
/** Every field any type reads, each with old content. */
const STORED = { ...Object.fromEntries(['heading', 'text', 'title', 'label', 'name', 'caption', 'alt', 'summary',
  'code',
  'value', 'lead', 'attribution', 'cite', 'body', 'intro', 'footer', 'legend', 'tex', 'diff', 'file', 'detail',
  'unit', 'overline', 'path', 'source', 'legendA', 'submit', 'inline'].map((name) => [name, OLD])),
level: 2, ordered: true,
content: run, runs: run, src: PICTURE, href: PICTURE, target: PICTURE, poster: PICTURE,
child: { type: 'image', src: PICTURE, alt: OLD }, media: { src: PICTURE, alt: OLD },
action: { label: OLD, href: PICTURE },
slots: { title: OLD, body: words, media: { src: PICTURE, alt: OLD }, label: run },
blocks: words, children: words, columns: [words], ...Object.fromEntries(['items', 'steps', 'tabs', 'rows', 'nodes',
  'bars', 'notes', 'questions', 'series', 'params'].map((name) => [name, [record]])) };

const rich = (/** @type {object} */ node) =>
  ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', ...node }] }] });
const NEW = 'https://example.com/new.png';
/** Each kind of value and what a type with a place for words shows of it. @type {Record<string, [any, string]>} */
const VALUES = { words: ['Live words', 'Live words'], 'rich words': [rich({ text: 'Live words' }), 'Live words'],
  'rich words as PortableDoc': [rich({ value: 'Live words' }).blocks, 'Live words'], '0': [0, '0'],
  false: [false, 'false'], 'an empty text': ['', ''], 'a blank text': [' \n', ''], 'an empty list': [[], ''],
  'a picture': [{ src: NEW, alt: 'New alt' }, ''], 'an address': [NEW, NEW], 'only a fallback': [undefined, 'Fallback'],
  'nothing, with a fallback': [null, 'Fallback'], 'no value and no fallback': [undefined, ''] };
/** @type {Record<string, (block: any) => any>} */
const PLACES = {
  'a section': (block) => ({ type: 'section', blocks: [{ type: 'paragraph', text: 'Beside it' }, block] }),
  'a terminal': (block) => ({ type: 'terminal', footer: 'Beside it', children: [block] }),
  'columns in a section': (block) => ({ type: 'section', title: 'Beside it',
    blocks: [{ type: 'columns', columns: [[block]] }] }),
  'a cell in a section': (block) => ({ type: 'section', title: 'Beside it',
    blocks: [{ type: 'table', rows: [['Cell', block]] }] }),
  'a callout’s later blocks': (block) =>
    ({ type: 'callout', title: 'Beside it', text: 'First', slots: { body: [block] } }),
  'a figure': (block) => ({ type: 'figure', caption: 'Beside it', child: block }) };

/** The block as the page and /live draw it, tags and attributes too. @param {any} held
 * @param {Record<string, unknown>} values */
function drawn(held, values) {
  const shown = liveReaderBlock({ ...held, id: 'new' }, [], values);
  return shown ? blockHtml(shown, [], new Set()) : '';
}
/** The two whole pages, less their styles. @param {any} page */
const readers = (page) => [renderPageShape(page).html,
  renderLive({ ...page, section: page.sections[0] }, 'wide', []).replace(/<style[^]*?<\/style>/g, '')];
const visible = (/** @type {string} */ html) => html.replace(/<[^>]*>/g, ' ');

for (const [place, hold] of Object.entries(PLACES)) {
  test(`in ${place}, a field’s value is all that shows, for each type and each kind of value`, () => {
    const failed = [];
    // A figure's child picture is its own picture, which Web drew before and draws the same (the last test).
    const types = TYPES.filter((type) => place !== 'a figure' || (type !== 'figure' && type !== 'image'));
    for (const type of types) {
      const modes = place === 'a section' ? ['text', 'rich', 'value', 'media', 'link'] : ['text', 'media'];
      for (const mode of [undefined, ...modes]) {
        for (const [what, [value, shown]] of Object.entries(VALUES)) {
          const fallback = !what.startsWith('no value') && { fallback: 'Fallback' };
          const block = { ...STORED, id: 'in', type, binding: { field: 'lead', ...fallback, ...(mode && { mode }) } };
          const values = value === undefined ? {} : { lead: value };
          const address = ['media', 'link'].includes(mode ?? TYPE_CONTRACTS[type]?.bindingModes[0]);
          // A type nobody knows gets the neutral line, and in a cell none.
          const line = place.includes('cell') ? '' : 'This part of the page can’t be shown here.';
          const says = type === 'x-odd' ? line : address ? '' : shown;
          const html = drawn(hold(block), values), seen = visible(html);
          const none = says || !/Live words|Fallback|new\.png|New alt|false/.test(html);
          if (/old/i.test(html) || !seen.includes(says) || !none || !/Beside it/.test(seen)) {
            failed.push(`${type} ${mode}, ${what}: ${seen.replace(/\s+/g, ' ').slice(0, 150)}`);
          }
        }
      }
    }
    assert.deepEqual(failed.slice(0, 12), [], `${failed.length} fail`);
  });
}

test('the whole published page and /live show the same', () => {
  for (const type of TYPES) {
    for (const lead of ['Live words', '']) {
      const block = { ...STORED, id: 'in', type, binding: { field: 'lead', fallback: 'Fallback', mode: 'text' } };
      for (const html of readers(pageOf(PLACES['a section'](block), { lead }))) {
        assert.doesNotMatch(html.replaceAll('data-block="old"', ''), /old|Fallback/i, type);
        assert.equal(html.includes('Live words'), lead !== '' && type !== 'x-odd', type);
      }
    }
  }
});

test('the editor’s canvas shows the same value, and what was stored only of a type nobody knows', () => {
  for (const type of TYPES.filter((each) => each !== 'x-odd')) {
    for (const [value, shown] of [['Live words', 'Live words'], [undefined, 'Fallback'], ['', '']]) {
      const block = { ...STORED, id: 'in', type, binding: { field: 'lead', fallback: 'Fallback', mode: 'text' } };
      const text = editorOf(pageOf(PLACES['a section'](block), value === undefined ? {} : { lead: value }));
      assert.doesNotMatch(text.replace(/Readers don’t see[^]*/, ''), /Old/, type);
      assert.ok(text.includes(shown), `${type}: ${text}`);
    }
  }
});

test('a heading, a quote and a callout keep their look, without what else was stored', () => {
  for (const [type, tag] of [['heading', 'h2'], ['quote', 'blockquote']]) {
    const page = pageOf(PLACES['a section']({ ...STORED, type, binding: { field: 'lead' } }), { lead: 'Live words' });
    assert.match(readers(page)[0], new RegExp(`<${tag}[^>]*>(?:<p[^>]*>)?Live words<`));
  }
});

test('inside a block Web always drew, one of this editor’s own types is filled as before', () => {
  const block = { type: 'heading', level: 3, heading: 'Stored', binding: { field: 'lead', fallback: 'Fallback' } };
  const page = pageOf({ type: 'columns', columns: [[block]] }, { lead: 'Live words' });
  assert.match(readers(page)[0], /<h3[^>]*>Fallback</);
  const picture = { type: 'image', src: 'https://example.com/a.png', alt: 'A map', binding: { field: 'lead' } };
  const { html } = renderPageShape(pageOf({ type: 'figure', child: picture }, { lead: 'https://example.com/b.png' }));
  assert.match(html, /<img[^>]*src="https:\/\/example\.com\/a\.png"/, 'a figure keeps its child’s picture');
  const cards = { type: 'cards', items: [{ title: 'Stored' }], binding: { field: 'lead', fallback: 'Fallback' } };
  assert.match(readers(pageOf(cards, { lead: 'Live words' }))[0], /Stored/, 'cards take no value');
});
