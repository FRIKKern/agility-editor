// The email of every block "+ Block" makes and of every email page the tests share, byte for byte: a digest of its
// HTML, its text part and its findings, taken on the code before stored paragraphs were cleaned (mail-stored.js). A
// change to these on purpose replaces the digests: the failure prints them.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { instantiateTemplate, listBlockTemplates } from '../src/core/block-templates.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { readerState } from '../src/model/bound-display.js';
import { createM1Page } from '../src/model/m1-page.js';
import { cardPage } from '../test-support/mail-card-export.mjs';
import { richLetterSection } from '../test-support/rich-letter-page.mjs';

/** @type {Record<string, string>} */
const BEFORE = {
  'the first page': 'a5824e018e5a4e33',
  'the start page': '48ccd7dd460a91da',
  'the cards': 'c14af88101b9bcd2',
  'the rich letter': 'f4978d3f76dc0aaa',
  'formatted paragraphs': '0fa01e9d02050490',
  'a section, a card and columns': '6556db56ecf8eb6c',
  'bound blocks': '54ffd6d8a6cb3047',
  'a long page': 'a14956ba2db57d46',
  'a long paragraph with long links': 'c3d3acf5a85beb36',
  '+ heading': '3414363a936f353d',
  '+ paragraph': '0ea0346dea1bd84c',
  '+ image': '675c8a37eca249ec',
  '+ quote': 'ba10f55bf570fb5a',
  '+ action': 'cc6823bab6ced230',
  '+ two-columns': '698d1e2c0b45ca35',
  '+ three-columns': '85702eb301c1a360',
  '+ hero': 'f26efb4d7d3382dc',
  '+ split-feature': '4801224b0eb49f5c',
  '+ callout-card': '1f832e5cb29903cb',
  '+ metric-strip': '0ea080175acf28c7',
  '+ list': '05ce936d9acbb3ef',
  '+ form-group': '6554ccaf4d403445',
};

const emailTheme = /** @type {any} */ ({ ink: [10, 10, 10], paper: [253, 252, 251] });
const schema = { type: 'page', fields: [] };
/** @type {Record<string, any>} */ const pages = { 'the first page': createM1Page(), 'the start page': startPage(),
  'the cards': cardPage(), 'the rich letter': richLetterSection() };
const word = (text, ...marks) => ({ type: 'text', text, marks });
pages['formatted paragraphs'] = { ...createM1Page(), blocks: [
  [word('An '), word('italic', { type: 'italic' }),
    word(' and a link', { type: 'link', href: 'https://example.com/a' })],
  [word('Bold', { type: 'bold' }), 'and bare\nwords', 7]].map((content, i) => ({ id: `p${i}`, type: 'paragraph',
  text: i ? content : { blocks: [{ type: 'paragraph', content }] } })) };
const block = (type, more) => ({ id: type, type, ...more });
const bind = (type, field, more) => block(type, { id: `${type}-${field}`, binding: { field, ...more } });
const inner = [{ type: 'paragraph', text: 'Inner words' }];
pages['a section, a card and columns'] = { ...createM1Page(), blocks: [block('paragraph', { text: 'Above' }),
  block('section', { title: 'Part', blocks: inner }), block('card', { slots: { title: 'Card', body: inner } }),
  block('columns', { columns: [inner, inner] }), block('quote', { text: { blocks: inner } }),
  block('cards', { items: [{ title: 'One', body: { blocks: inner } }] }),
  block('list', { items: [{ content: inner }, 'Two'] }), block('callout', { title: 'Note', content: inner })] };
pages['bound blocks'] = { ...createM1Page(), blocks: [bind('paragraph', 'words'), bind('heading', 'words'),
  bind('quote', 'words'), bind('callout', 'words', { mode: 'text' }), bind('action', 'site'),
  bind('image', 'photo', { alt: 'A boat' }),
  ...['paragraph', 'rich-text', 'callout', 'quote', 'list'].map((type) => bind(type, 'rich', { mode: 'rich' })),
  bind('field-bound', 'rich', { mode: 'rich' }), bind('paragraph', 'none', { fallback: 'Fallback' }),
  bind('paragraph', 'gone')] };
const VALUES = { words: 'Field words', site: 'https://example.com/a', photo: 'https://example.com/a.png',
  rich: { blocks: [
  { type: 'paragraph', content: [word('Rich '), word('words', { type: 'italic' })] },
  { type: 'paragraph', text: 'Second\nline' }] } };
const FIELDS = [['words', 'string'], ['site', 'url'], ['photo', 'image'], ['rich', 'portableDoc'],
  ['none', 'string'], ['gone', 'string']].map(([name, type]) => ({ name, type, title: `The ${name}` }));
pages['a long page'] = { ...createM1Page(), blocks: Array.from({ length: 300 }, (_, i) => ({ id: `p${i}`,
  type: ['paragraph', 'heading', 'quote'][i % 3], text: `${i} ${'words '.repeat(i)}` })) };
// Large in its addresses, small in its email: an ordinary paragraph with such marks is sent as its words.
pages['a long paragraph with long links'] = { ...createM1Page(), blocks: [block('paragraph', {
  content: Array.from({ length: 2000 }, (_, i) =>
    word('a', { type: 'link', href: `https://example.com/${i}${'x'.repeat(500)}` })) })] };
for (const { id } of listBlockTemplates()) {
  pages[`+ ${id}`] = instantiateTemplate(id, { section: createM1Page(), doc: {}, schema }).state.section;
}

/** @param {any} section */
function email(section) {
  const { section: shown, context, gaps } = readerState(section, FIELDS, VALUES);
  const { html, envelope, findings } = inspectSection(shown, context, shown.blocks, gaps);
  const sent = buildSurfaceExport(section, { emailTheme, doc: VALUES,
    schema: { type: 'page', fields: /** @type {any} */ (FIELDS) } }).email;
  return [html, envelope?.multipart.plainText.body, findings, sent.html, sent.findings];
}

test('ordinary emails are byte for byte what they were', () => {
  let exported = 0;
  const now = Object.fromEntries(Object.entries(pages).map(([name, page]) => {
    const parts = email(page);
    assert.ok(parts[0], `${name} is an email: ${JSON.stringify(parts[2])}`);
    if (parts[3]) exported++;
    return [name, createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)];
  }));
  // The export refuses the rest, a picture with no address yet for one; their findings are in the digest.
  assert.ok(exported >= 10, `${exported} exports`);
  assert.deepEqual(now, BEFORE, JSON.stringify(now, null, 1));
});
