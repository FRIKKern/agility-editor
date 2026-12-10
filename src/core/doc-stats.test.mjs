import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { reportDocStats } from './doc-stats.js';

/** @param {string} text */
const paragraph = (text) => ({ id: 'p1', type: 'paragraph', text });

test('reports the canonical starting section and leaves its arrangement alone', () => {
  const page = createM1Page();
  const original = structuredClone(page);
  const report = reportDocStats(page);
  assert.equal(report.web.words, 24);
  assert.equal(report.web.readingMinutes, 24 / 200);
  assert.deepEqual([report.web.blocks, report.web.headings, report.web.media], [4, 1, 1]);
  assert.equal(report.mail.estimatedTables, 1);
  assert.deepEqual(report.overBudget, []);
  assert.deepEqual(page, original);

  // A placement change has no effect on reading order or the estimated stacked surfaces.
  page.layout.frames.wide.places.h1.area = [2, 2, 6, 12];
  assert.deepEqual(reportDocStats(page), report);
  assert.deepEqual(reportDocStats(original), report);
});

test('Unicode plant distinguishes graphemes from code units and rejoins inline runs for word breaks', () => {
  const source = { blocks: [
    paragraph('Cafe\u0301 👩🏽‍💻 déjà'),
    { id: 'p2', type: 'paragraph', content: [{ text: 'co' }, { type: 'strong', text: 'operate' }] },
  ] };
  const { web } = reportDocStats(source, { wordsPerMinute: 120 });
  assert.equal(web.words, 3);
  assert.equal(web.graphemes, 20);
  assert.equal(web.readingMinutes, 0.025);
});

test('field plant includes duplicate, incompatible, undeclared and unused field references', () => {
  /** @type {import('../model/binding.js').DocSchema} */
  const schema = { type: 'page', fields: [
    { name: 'hero.title', type: 'string', title: 'Hero' },
    { name: 'hero.title', type: 'string', title: 'Duplicate declaration' },
    { name: 'body', type: 'portableDoc', title: 'Body' },
    { name: 'cover', type: 'image', title: 'Cover' },
    { name: 'fallback', type: 'string', title: 'Fallback' },
    { name: 'unused', type: 'string', title: 'Unused' },
  ] };
  const doc = {
    hero: { title: 'Two words' }, body: { blocks: [{ text: 'First' }, { content: 'Second' }] },
    cover: { src: '/live.png', alt: 'Only for the terminal estimate' }, missing: 'Ignore this undeclared data',
  };
  const input = { blocks: [
    { id: 'h1', type: 'heading', heading: 'Shadowed local title', binding: { field: 'hero.title' } },
    { id: 'c1', type: 'callout', text: 'Another shadowed title', binding: { field: 'hero.title' } },
    { id: 'p1', type: 'text', text: 'Shadowed prose', binding: { field: 'body' } },
    { id: 'm1', type: 'figure', caption: 'Caption', binding: { field: 'cover' } },
    { id: 'h2', type: 'heading', heading: 'Local', binding: { field: 'cover' } },
    { id: 'p2', type: 'text', text: 'Local', binding: { field: 'missing', fallback: 'Ignore this too' } },
    { id: 'h3', type: 'heading', heading: 'Shadowed', binding: { field: 'fallback', fallback: 'Explicit fallback' } },
  ] };
  const before = structuredClone({ input, doc, schema });
  const { web } = reportDocStats(input, { doc, schema });
  assert.deepEqual(web.fields, { declared: 5, bound: 4, boundBlocks: 5, coverageRatio: 0.8 });
  assert.equal(web.words, 11);
  assert.equal(web.graphemes, 64);
  assert.deepEqual({ input, doc, schema }, before);

  const cleared = { ...doc, hero: { title: '' } };
  assert.equal(reportDocStats(input, { doc: cleared, schema }).web.words, 7);
});

test('URL-bound buttons and links keep their authored copy and count each destination once', () => {
  /** @type {import('../model/binding.js').DocSchema} */
  const schema = { type: 'page', fields: [{ name: 'target', type: 'url', title: 'Target' }] };
  const binding = { field: 'target' };
  const source = { blocks: [
    { id: 'b1', type: 'button', binding, href: '/local', content: 'Read more' },
    { id: 'l1', type: 'link', binding, href: '/local', content: [{ text: 'Details' }] },
  ] };
  const options = { schema, tuiColumns: 5 };
  const short = reportDocStats(source, { ...options, doc: { target: '/a' } });
  const long = reportDocStats(source, { ...options, doc: { target: '/a?search=é&scope=all' } });
  assert.deepEqual([long.web.words, long.web.graphemes, long.tui.estimatedRows], [3, 16, 8]);
  const escapedSuffixBytes = Buffer.byteLength('?search=é&amp;scope=all');
  assert.equal(long.mail.estimatedHtmlBytes - short.mail.estimatedHtmlBytes, 2 * escapedSuffixBytes);
});

test('schemas without fields have zero coverage and keep authored copy', () => {
  const schema = /** @type {import('../model/binding.js').DocSchema} */ ({ type: 'page' });
  const source = { blocks: [{ ...paragraph('Local'), binding: { field: 'title' } }] };
  const { web } = reportDocStats(source, { schema, doc: { title: 'Ignore this' } });
  assert.deepEqual(web.fields, { declared: 0, bound: 0, boundBlocks: 0, coverageRatio: 0 });
  assert.equal(web.words, 1);
});

test('Mail HTML weight plant needs escaped UTF-8 bytes for both copy and attributes', () => {
  const plain = reportDocStats({ blocks: [paragraph('xxxx')] });
  const escaped = reportDocStats({ blocks: [paragraph('é&<"')] });
  assert.equal(escaped.mail.estimatedHtmlBytes - plain.mail.estimatedHtmlBytes, 13);

  /** @param {string} src */
  const imageBytes = (src) => reportDocStats({ blocks: [{ id: 'im', type: 'image', src }] }).mail.estimatedHtmlBytes;
  assert.equal(imageBytes('/?a&b') - imageBytes('/?a-b'), 4);
});

test('table plant reports layout and data tables without counting section wrappers as blocks', () => {
  const blocks = [
    { type: 'heading', id: 'h1', heading: 'Report' },
    { type: 'table', id: 't', rows: [['Open', 'Closed'], [{ text: 'Today' }, 'Tomorrow']] },
  ];
  const sections = [{ blocks }, { blocks: [] }, { blocks: [paragraph('Next week')] }];
  const report = reportDocStats({ sections });
  assert.deepEqual([report.web.words, report.web.blocks, report.web.headings], [7, 3, 1]);
  assert.equal(report.mail.estimatedTables, 3);
  assert.deepEqual(reportDocStats({ blocks: sections.map((section, index) => ({
    id: `s${index}`, type: 'section', ...section,
  })) }), report);
});

test('counts card slots once and includes linked media in the Mail estimate', () => {
  const cards = { id: 'c', type: 'cards', items: [{ slots: {
    title: 'First card', body: { text: 'Body copy' },
    media: { src: '/asset.png', caption: 'Caption', alt: 'A description' },
    action: { href: '/go', label: 'Read more' },
  } }] };
  const report = reportDocStats({ blocks: [cards] });
  assert.deepEqual([report.web.words, report.web.blocks, report.web.media], [7, 1, 1]);
  cards.items[0].slots.action.href = '/go?x&y';
  assert.equal(reportDocStats({ blocks: [cards] }).mail.estimatedHtmlBytes - report.mail.estimatedHtmlBytes, 8);
});

test('TUI height plant preserves hard breaks and wraps whole wide graphemes', () => {
  const source = { blocks: [paragraph('界界界\né👩🏽‍💻a')] };
  assert.deepEqual(reportDocStats(source, { tuiColumns: 3 }).tui, { columns: 3, estimatedRows: 6 });
  assert.deepEqual(reportDocStats(source, { tuiColumns: 6 }).tui, { columns: 6, estimatedRows: 3 });
  assert.equal(reportDocStats(source, { tuiColumns: 1 }).tui.estimatedRows, 7);

  const figure = { blocks: [{ id: 'im', type: 'figure', child: { src: '/asset.png', alt: 'abcdé' } }] };
  const { web, tui } = reportDocStats(figure, { tuiColumns: 4 });
  assert.equal(web.words, 0);
  assert.equal(web.media, 1);
  assert.equal(tui.estimatedRows, 3);
});

test('TUI height counts the rows needed for word wrapping', () => {
  const source = { blocks: [paragraph('one two three')] };
  assert.equal(reportDocStats(source, { tuiColumns: 7 }).tui.estimatedRows, 3);
  assert.equal(reportDocStats(source, { tuiColumns: 6 }).tui.estimatedRows, 4);
});

test('budget plant distinguishes an exact fit from an excess on each surface', () => {
  const source = { blocks: [paragraph('Two words')] };
  const report = reportDocStats(source);
  const budgets = {
    webWords: 2, mailHtmlBytes: report.mail.estimatedHtmlBytes, mailTables: 1, tuiRows: report.tui.estimatedRows,
  };
  assert.deepEqual(reportDocStats(source, { budgets }).overBudget, []);
  assert.deepEqual(reportDocStats(source, {
    budgets: { webWords: 1, mailHtmlBytes: budgets.mailHtmlBytes - 1, mailTables: 0, tuiRows: budgets.tuiRows - 1 },
  }).overBudget, [
    { surface: 'web', metric: 'words', actual: 2, limit: 1 },
    { surface: 'mail', metric: 'estimatedHtmlBytes', actual: budgets.mailHtmlBytes, limit: budgets.mailHtmlBytes - 1 },
    { surface: 'mail', metric: 'estimatedTables', actual: 1, limit: 0 },
    { surface: 'tui', metric: 'estimatedRows', actual: budgets.tuiRows, limit: budgets.tuiRows - 1 },
  ]);

  const long = Array.from({ length: 12 }, (_, index) => ({ id: `p${index}`, type: 'paragraph', text: '' }));
  const image = { id: 'im', type: 'image', src: `data:image/png;base64,${'A'.repeat(102 * 1024)}` };
  const over = reportDocStats({ blocks: [...long, image] }).overBudget;
  assert.deepEqual(over.map(({ surface, limit }) => [surface, limit]), [['mail', 102 * 1024], ['tui', 24]]);
});

test('empty content has finite zero counts and invalid budget dimensions are rejected', () => {
  assert.deepEqual(reportDocStats({ blocks: [] }), {
    web: { words: 0, graphemes: 0, readingMinutes: 0, blocks: 0, headings: 0, media: 0,
      fields: { declared: 0, bound: 0, boundBlocks: 0, coverageRatio: 0 } },
    mail: { estimatedHtmlBytes: 0, estimatedTables: 0 },
    tui: { columns: 80, estimatedRows: 0 },
    overBudget: [],
  });
  assert.throws(() => reportDocStats({ blocks: [] }, { wordsPerMinute: 0 }), RangeError);
  assert.throws(() => reportDocStats({ blocks: [] }, { tuiColumns: 1.5 }), RangeError);
  assert.throws(() => reportDocStats({ blocks: [] }, { budgets: { mailTables: -1 } }), RangeError);
});
