import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeOutlineReadingOrder, detectHeadingSkips, extractOutline, resolveOutlineAnchor } from './outline.js';

const heading = (id, level, text) => ({ type: 'heading', id, level, heading: text });
const paragraph = (id) => ({ type: 'paragraph', id, text: 'Body copy' });
const section = (id, ...blocks) => ({ type: 'section', id, blocks });

test('flow follows authored order and nests headings across section boundaries', () => {
  const doc = {
    blocks: [
      paragraph('lead'),
      section('opening', heading('top', 1, 'Guide'), heading('a', 2, 'Setup')),
      section('content', paragraph('body'), section('nested', heading('b', 3, 'Tools')),
        heading('c', 2, 'Usage'), heading('d', 1, 'Appendix')),
    ],
  };
  const outline = extractOutline(doc);
  assert.deepEqual(computeOutlineReadingOrder(doc), ['lead', 'top', 'a', 'body', 'b', 'c', 'd']);
  assert.deepEqual(outline.readingOrder, computeOutlineReadingOrder(doc));
  assert.deepEqual(outline.flat.map(({ blockId, sectionId }) => [blockId, sectionId]), [
    ['top', 'opening'], ['a', 'opening'], ['b', 'nested'], ['c', 'content'], ['d', 'content'],
  ]);
  assert.deepEqual(outline.tree.map(({ blockId }) => blockId), ['top', 'd']);
  assert.deepEqual(outline.tree[0].children.map(({ blockId }) => blockId), ['a', 'c']);
  assert.equal(outline.tree[0].children[0].children[0].blockId, 'b');
  assert.deepEqual(outline.tree[0].children[1].children, []);
  assert.ok(outline.flat.every((entry) => !Object.hasOwn(entry, 'children')));
});

test('anchors fold Latin text and reserve every emitted slug, including numeric suffixes', () => {
  const texts = ['Intro', 'Intro 2', 'INTRO!', ' Intro ', 'Intro 3', '  À propos / Straße — ÆØŁ  ', '東京', '!?'];
  const outline = extractOutline({ blocks: texts.map((text, i) => heading(`block-${i}`, 2, text)) });
  assert.deepEqual(outline.flat.map((h) => h.slug), [
    'intro', 'intro-2', 'intro-3', 'intro-4', 'intro-3-2', 'a-propos-strasse-aeol', 'heading', 'heading-2',
  ]);
  assert.equal(outline.flat[5].text, 'À propos / Straße — ÆØŁ');
  assert.ok(outline.flat.every((h) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(h.slug)));
});

test('bound headings use live values, then the binding fallback, then their local content', () => {
  const binding = Object.freeze({ field: 'hero.title', mode: /** @type {const} */ ('text'), fallback: 'Fallback' });
  const doc = {
    hero: { title: 'Café hours' },
    sections: [section('s', { ...heading('bound', 1, 'Stale title'), binding }, {
      type: 'heading', id: 'content-title', level: 2, content: 'Local content', binding: { field: 'missing.title' },
    })],
  };
  const { flat: [bound, local] } = extractOutline(doc);
  assert.deepEqual(bound, {
    blockId: 'bound', sectionId: 's', level: 1, text: 'Café hours', slug: 'cafe-hours', binding,
  });
  assert.notEqual(bound.binding, binding);
  assert.equal(local.slug, 'local-content');
  assert.deepEqual(local.binding, { field: 'missing.title' });
  assert.equal(extractOutline(doc, { values: {} }).flat[0].slug, 'fallback');
  assert.equal(extractOutline(doc, { values: { hero: { title: '' } } }).flat[0].text, '');
});

test('diagnostics identify the exact empty, skipped and duplicate headings', () => {
  const outline = extractOutline({ sections: [
    section('one', heading('initial', 2, 'Setup'), heading('first-h1', 1, 'Guide'),
      heading('jump', 3, '   '), heading('lower', 2, '東京'), heading('punctuation', 3, '!?')),
    section('two', heading('other-h1', 1, 'Appendix'), heading('last-h1', 1, 'Glossary')),
  ] });
  assert.deepEqual(detectHeadingSkips(outline), [
    { code: 'skipped-heading-level', blockId: 'initial', previousBlockId: null, expectedLevel: 1, level: 2 },
    { code: 'skipped-heading-level', blockId: 'jump', previousBlockId: 'first-h1', expectedLevel: 2, level: 3 },
    { code: 'empty-heading', blockId: 'jump' },
    { code: 'empty-heading', blockId: 'punctuation' },
    { code: 'duplicate-h1', blockId: 'other-h1', firstBlockId: 'first-h1' },
    { code: 'duplicate-h1', blockId: 'last-h1', firstBlockId: 'first-h1' },
  ]);
});

test('headings accept legacy text slots and levels, and an empty document yields an empty outline', () => {
  const outline = extractOutline({ blocks: [
    { type: 'heading', id: 'text', text: 'Text slot' },
    { type: 'quote', id: 'legacy', heading: 'Heading slot', level: 8 },
    heading('fractional', 1.8, 'Fractional level'),
    heading('invalid', Infinity, 'Invalid level'),
    heading('label', 0, undefined),
  ] });
  assert.deepEqual(outline.flat.map(({ level, text }) => [level, text]), [
    [2, 'Text slot'], [6, 'Heading slot'], [2, 'Fractional level'], [2, 'Invalid level'], [1, ''],
  ]);
  assert.deepEqual(extractOutline({}), { readingOrder: [], flat: [], tree: [] });
  assert.deepEqual(detectHeadingSkips(extractOutline({ blocks: [paragraph('only-content')] })), []);
});

test('a direct anchor resolves to its measured coordinates and returns a detached box', () => {
  const outline = extractOutline(section('s', heading('title', 1, 'Title'), heading('again', 2, 'Title')));
  const exact = Object.freeze({ x: -16, y: 420, w: 200, h: 24 });
  const bounds = Object.freeze({
    blocks: Object.freeze({ again: exact }),
    sections: Object.freeze({ s: Object.freeze({ x: 0, y: 80, w: 760, h: 440 }) }),
  });
  const before = structuredClone(outline);
  const target = resolveOutlineAnchor(outline, '#title-2', bounds);
  assert.deepEqual(target, { slug: 'title-2', blockId: 'again', targetId: 'again', x: -16, y: 420, bounds: exact });
  assert.notEqual(target.bounds, exact);
  assert.deepEqual(outline, before);
  assert.equal(resolveOutlineAnchor(outline, 'missing', bounds), null);
});
