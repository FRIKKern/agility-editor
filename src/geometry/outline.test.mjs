import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOutlineReadingOrder, detectHeadingSkips, extractOutline, resolveOutlineAnchor,
} from './outline.js';

const heading = (id, level, text) => ({ type: 'heading', id, level, heading: text });
const paragraph = (id) => ({ type: 'paragraph', id, text: 'Body copy' });
const section = (id, ...blocks) => ({ type: 'section', id, blocks });
const place = (...area) => ({ area });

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

test('a framed section defaults to authored order and offers explicit visual order by row bands', () => {
  const doc = {
    ...section('s', heading('right', 2, 'Intro'), heading('loose', 2, 'Loose'),
      heading('middle', 2, 'Middle'), heading('left', 1, 'Intro'), paragraph('second-left'),
      heading('below', 2, 'Below'), paragraph('tail')),
    layout: {
      mode: 'place',
      frames: {
        wide: {
          ref: true,
          places: {
            right: place(1, 17, 3, 25), middle: place(2, 9, 5, 17),
            left: place(4, 1, 6, 9), 'second-left': place(4, 1, 5, 9),
            below: place(6, 1, 8, 9), orphan: place(1, 1, 2, 5),
          },
        },
        compact: { places: { below: place(1, 1, 2, 9), right: place(2, 1, 3, 9) } },
        derived: {},
      },
    },
  };
  const authored = ['right', 'loose', 'middle', 'left', 'second-left', 'below', 'tail'];
  const wide = ['left', 'second-left', 'middle', 'right', 'below', 'loose', 'tail'];
  const visual = { order: /** @type {const} */ ('visual'), frame: 'wide' };
  const before = structuredClone(doc);
  assert.deepEqual(computeOutlineReadingOrder(doc, { frame: 'wide' }), authored);
  assert.deepEqual(computeOutlineReadingOrder(doc, visual), wide);
  assert.deepEqual(computeOutlineReadingOrder(doc, { ...visual, frame: 'derived' }), wide);
  assert.deepEqual(computeOutlineReadingOrder(doc, { ...visual, frame: 'missing' }), wide);
  assert.deepEqual(computeOutlineReadingOrder(doc, { ...visual, frame: 'compact' }), [
    'below', 'right', 'loose', 'middle', 'left', 'second-left', 'tail',
  ]);
  const outline = extractOutline(doc, visual);
  assert.deepEqual(outline.flat.map((h) => h.blockId), ['left', 'middle', 'right', 'below', 'loose']);
  assert.deepEqual(outline.tree.map((h) => h.blockId), ['left']);
  assert.deepEqual(outline.tree[0].children.map((h) => h.blockId), ['middle', 'right', 'below', 'loose']);
  assert.equal(outline.flat[0].slug, 'intro-2');
  assert.equal(outline.flat[2].slug, 'intro');
  assert.deepEqual(doc, before);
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

test('anchor fallbacks use visible section, neighboring block, or frame bounds', () => {
  const outline = extractOutline(section('s', paragraph('before'), heading('title', 1, 'Title'), paragraph('after')));
  const box = { x: 12, y: 20, w: 240, h: 48 };
  const blocks = {
    title: { ...box, visible: false },
    before: { ...box, y: 0 },
    after: { ...box, y: 100 },
  };
  assert.deepEqual(resolveOutlineAnchor(outline, 'title', { blocks, sections: { s: box } }), {
    slug: 'title', blockId: 'title', targetId: 's', x: 12, y: 20, bounds: box,
  });
  assert.equal(resolveOutlineAnchor(outline, 'title', { blocks }).targetId, 'before');
  assert.equal(resolveOutlineAnchor(outline, 'title', { blocks: { ...blocks, before: { ...box, w: 0 } } })
    .targetId, 'after');
  assert.deepEqual(resolveOutlineAnchor(outline, 'title', { frame: box }), {
    slug: 'title', blockId: 'title', targetId: null, x: 12, y: 20, bounds: box,
  });
  assert.equal(resolveOutlineAnchor(outline, 'title', { frame: { ...box, y: Infinity } }), null);
  assert.equal(resolveOutlineAnchor(outline, 'title'), null);
});
