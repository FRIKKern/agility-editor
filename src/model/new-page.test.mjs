// The empty page: what it holds, where a sample word is drawn, which texts may be left empty, and what stops a publish.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from './m1-page.js';
import { createNewPage, isBlankPage, mayBeEmpty, sampleOf, titleFirst } from './new-page.js';
import { validateSection } from './place.js';

const words = (/** @type {any} */ page) => page.blocks.map((/** @type {any} */ { id }) => sampleOf(page, id));
/** @param {any[]} blocks @param {object} [layout] */
const pageOf = (blocks, layout = {}) => {
  const page = /** @type {any} */ (createNewPage());
  return { ...page, blocks, layout: { ...page.layout, ...layout } };
};
const h1 = { type: 'heading', id: 'h1', level: 1, heading: '' }, p1 = { type: 'paragraph', id: 'p1', text: '' };

test('a new page is valid, holds no words at all, and is made anew each time', () => {
  const page = createNewPage();
  deepEqual(validateSection(page), []);
  equal(/Title|Start writing/.test(JSON.stringify(page)), false);
  deepEqual(words(page), ['Title', 'Start writing']);
  equal(isBlankPage(page), true);
  /** @type {any} */ (page).blocks[0].heading = 'Mine';
  equal(isBlankPage(createNewPage()), true);
});

test('a sample word stands only for the title and the text right below it, and only while they have no words', () => {
  deepEqual(words(pageOf([{ ...h1, heading: 'Mine' }, p1])), ['', 'Start writing']);
  deepEqual(words(pageOf([h1, { ...p1, text: 'Mine' }])), ['Title', '']);
  deepEqual(words(pageOf([{ ...h1, heading: ' \u200b\n' }, p1])), ['Title', 'Start writing'], 'nothing to see');
  deepEqual(words(pageOf([h1, p1, { ...p1, id: 'p2' }, { ...h1, id: 'h2' }, { ...h1, id: 'h3', level: 2 }])),
    ['Title', 'Start writing', '', '', '']);
  deepEqual(words(pageOf([h1, { type: 'figure', id: 'f' }, p1])), ['Title', '', '']);
  deepEqual(words(pageOf([h1, p1], { article: false })), ['Title', ''], 'where the title is missing shows on any page');
  deepEqual(words(createM1Page()), ['', '', '', '']);
});

test('words from a document field and rich words are never taken for a missing text', () => {
  const bound = { binding: { field: 'title', mode: 'text' } }, rich = [{ type: 'text', value: 'Rich' }];
  deepEqual(words(pageOf([{ ...h1, ...bound }, { ...p1, ...bound }])), ['', '']);
  deepEqual(words(pageOf([h1, { type: 'paragraph', id: 'p1', content: rich }])), ['Title', '']);
  equal(titleFirst(pageOf([{ ...h1, ...bound }])), '');
});

test('the title may be left empty on any article, the text below it only where nothing is lost', () => {
  const long = pageOf([{ ...h1, heading: 'Mine' }, { ...p1, text: 'Mine' }, { ...p1, id: 'p2', text: 'More' }]);
  deepEqual(long.blocks.map((/** @type {any} */ { id }) => mayBeEmpty(long, id)), ['Title', '', '']);
  const short = pageOf(long.blocks.slice(0, 2));
  deepEqual(short.blocks.map((/** @type {any} */ { id }) => mayBeEmpty(short, id)), ['Title', 'Start writing']);
});

test('words that an older page keeps in another field are there: no sample word, and nothing to stop a publish', () => {
  const old = 'OLD WORDS', rich = [{ type: 'text', value: old }];
  const titles = [{ label: old }, { title: old }, { name: old }, { text: old }, { content: old },
    { heading: null, label: old }, { heading: rich }, { content: rich }, { heading: 5 }, { content: [] },
    { heading: '', content: rich }];
  for (const fields of titles) {
    const page = pageOf([{ type: 'heading', id: 'h1', level: 1, ...fields }, { ...p1, text: 'Mine' }]);
    deepEqual([words(page), mayBeEmpty(page, 'h1'), titleFirst(page)], [['', ''], '', ''], JSON.stringify(fields));
  }
  for (const fields of [{ label: old }, { title: old }, { name: old }, { heading: old }, { text: '', heading: old },
    { content: old }, { content: rich }, { text: rich }, { content: [] }, { text: [] }]) {
    const page = pageOf([{ ...h1, heading: 'Mine' }, { type: 'paragraph', id: 'p1', ...fields }]);
    deepEqual([words(page), mayBeEmpty(page, 'p1'), isBlankPage(page)], [['', ''], '', false], JSON.stringify(fields));
  }
});

test('a title whose level is changed still stops a publish while it has no words', () => {
  equal(titleFirst(pageOf([{ ...h1, level: 2 }, p1])), 'Write a title first');
  equal(titleFirst(pageOf([{ ...h1, heading: 'Mine' }, { ...h1, id: 'h2', level: 2 }])), '', 'Check page tells of it');
});

test('only an empty title stops a publish: not an empty text, and not a page that has no title', () => {
  equal(titleFirst(createNewPage()), 'Write a title first');
  equal(titleFirst(pageOf([{ ...h1, heading: 'Mine' }, p1])), '');
  equal(titleFirst(pageOf([p1])), '');
  equal(titleFirst(pageOf([h1, p1], { article: false })), 'Write a title first');
  for (const none of [null, undefined, {}]) equal(titleFirst(/** @type {any} */ (none)), '');
});
