// An older type shows readers its content fields (src/model/content-fields.js) and no other field that Web didn't show
// before: a note somebody left on the block, on a row or on a run in it stays out of every surface, and the example's
// own words are all still there. Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { OLDER_TYPES } from '../src/model/content-fields.js';
import { EXAMPLES, LEFT_OUT, missing, pageOf, SURFACES } from '../test-support/old-types.mjs';

const NOTE = 'Ask legal before we publish this', run = [{ type: 'text', value: NOTE }];
/** Names a note goes by, and other ways to hold one. */
const LEFT = { internalNote: NOTE, note: NOTE, comment: run, comments: [NOTE], remark: { text: NOTE }, status: NOTE,
  description: NOTE, author: NOTE, summaryForEditors: { blocks: [{ type: 'paragraph', text: NOTE }] } };

/** The block with a note on it and on each record in it, where no field of that name is there already.
 * @param {any} value @param {string | undefined} type @returns {any} */
function noted(value, type) {
  if (Array.isArray(value)) return value.map((item) => noted(item, type));
  if (!value || typeof value !== 'object') return value;
  // A gauge has a note that is content.
  const { note, ...rest } = LEFT, left = type === 'gauge-list' && 'value' in value ? rest : { note, ...rest };
  return { ...left, ...Object.fromEntries(Object.entries(value).map(([key, each]) =>
    [key, noted(each, value.type ?? type)])) };
}

/** Everything a reader gets, tags and attributes too. @param {any} page */
const readers = (page) => ({ 'published page': renderPageShape(page).html,
  '/live': renderLive({ ...page, section: page.sections[0] }, 'wide', []) });

/** The older types PortableDoc has no example of: a sound, and its other names for a type. */
const NAMED = OLDER_TYPES.filter((type) => !EXAMPLES[type]);
test('every older type has an example here, or is named', () => {
  assert.deepEqual(NAMED, ['body', 'h1', 'h2', 'h3', 'doc', 'list-item', 'listItem', 'bulletList', 'bullet_list',
    'bulleted-list', 'bulleted_list', 'bullet-list', 'numbered_list', 'ordered-list', 'orderedList', 'audio']);
});

for (const type of [...OLDER_TYPES, 'card', 'code', 'columns', 'expandable', 'eyebrow', 'figure', 'image', 'pullquote',
  'steps', 'table', 'tabs', 'toc', 'list', 'callout', 'cards']) {
  test(`${type}: a note in a field that is no content reaches no reader`, () => {
    const { block, words } = EXAMPLES[type] ?? { block: { type, src: 'https://example.com/a.mp3' }, words: [] };
    const page = pageOf(noted(block, type));
    const shown = readers(page);
    for (const [surface, text] of Object.entries(shown)) {
      assert.equal(typeof text, 'string', surface);
      assert.doesNotMatch(text, /legal|publish this/, surface);
    }
    for (const [surface, draw] of Object.entries(SURFACES)) {
      assert.deepEqual(missing(draw(page), words), LEFT_OUT[type] ?? [], `${surface} still has the example’s words`);
    }
  });
}

test('a chart’s point and a choice show their content alone', () => {
  const chart = { type: 'chart', caption: 'Kept',
    series: [{ label: 'S', points: [{ y: 7, text: NOTE }, { text: NOTE }] }] };
  const form = { type: 'form', title: 'Kept', questions: [{ prompt: 'Pick', options: [{ value: 'a', text: NOTE }] }] };
  for (const block of [chart, form, { type: 'section', blocks: [form] }]) {
    for (const [surface, text] of Object.entries(readers(pageOf(block)))) {
      assert.match(text, /Kept/, surface);
      assert.doesNotMatch(text, /legal/, surface);
    }
  }
});

test('the one field Web showed before of an older type is still there, and no other', () => {
  for (const name of ['label', 'title', 'name', 'heading', 'text', 'content']) {
    const page = pageOf({ type: 'bar-chart', [name]: 'Kept', bars: [{ label: 'One', value: 1 }] });
    for (const [surface, draw] of Object.entries(SURFACES)) assert.match(draw(page), /Kept\n?One: 1/, surface);
  }
  // As before: the heading, the text or the content when that is a string, and only else a label, a title or a name.
  for (const [fields, kept] of [[{ label: NOTE, text: 'Kept' }, 'Kept'], [{ title: NOTE, content: 'Kept' }, 'Kept'],
    [{ text: NOTE, heading: 'Kept' }, 'Kept'], [{ title: NOTE, text: '' }, ''], [{ name: NOTE, heading: '' }, '']]) {
    const html = readers(pageOf({ type: 'bar-chart', ...fields, bars: [{ label: 'One', value: 1 }] }));
    for (const [surface, text] of Object.entries(html)) {
      assert.match(text, new RegExp(`${kept}[^]*One: 1`), surface);
      assert.doesNotMatch(text, /legal/, surface);
    }
  }
});

test('no older type loses the field Web showed of it before', () => {
  for (const type of OLDER_TYPES.filter((each) => each !== 'video')) {
    const { block } = EXAMPLES[type] ?? { block: { type } };
    for (const names of [['heading', 'text', 'content'], ['label', 'title', 'name']]) {
      for (const name of names) {
        const before = ['heading', 'text', 'content', 'label', 'title', 'name'];
        const first = before.find((key) => key === name || typeof block[key] === 'string');
        if (first !== name || block[name] !== undefined) continue;
        const page = pageOf({ ...block, [name]: 'Kept' });
        for (const [surface, draw] of Object.entries(SURFACES)) {
          assert.match(draw(page), /Kept/, `${type} ${name} on ${surface}`);
        }
      }
    }
  }
});

test('an editor’s own label, title or name beside the text of a type stays out, also when the text is empty', () => {
  const beside = { ingress: ['label', 'title', 'name'], blockquote: ['label', 'title', 'name'],
    byline: ['label', 'title', 'name'], filetree: ['label', 'title', 'name'], note: ['title', 'name'] };
  for (const [type, names] of Object.entries(beside)) {
    for (const name of names) {
      for (const text of ['Kept words', '']) {
        const shown = readers(pageOf({ type, text, [name]: NOTE }));
        for (const [surface, html] of Object.entries(shown)) {
          assert.doesNotMatch(html, /legal/, `${type} ${name} on ${surface}`);
          if (text) assert.match(html, /Kept words/);
        }
      }
    }
  }
});

test('a film never shows a name', () => {
  for (const name of ['heading', 'label', 'title', 'name', 'text', 'content']) {
    for (const [surface, html] of Object.entries(readers(pageOf({ type: 'video', [name]: NOTE })))) {
      assert.match(html, /Video: can’t be shown here\./, surface);
      assert.doesNotMatch(html, /legal/, `${name} on ${surface}`);
    }
  }
});
