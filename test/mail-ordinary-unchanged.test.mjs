// The email of every block "+ Block" makes and of every email page the tests share, byte for byte: a digest of its
// HTML and its text part, taken before stored paragraphs were read (mail-runs.js). A change to these on purpose
// replaces the digests: the failure prints them.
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
  'the first page': '4d15d4ad854b6deb',
  'the start page': '48ccd7dd460a91da',
  'the cards': 'c14af88101b9bcd2',
  'the rich letter': '371adf9aaef4f6d8',
  'formatted paragraphs': '0fa01e9d02050490',
  '+ heading': '32e98db2638accde',
  '+ paragraph': '3be08a42e4feda04',
  '+ image': '59c07a54c793aa46',
  '+ quote': '1c849c6183372c55',
  '+ action': 'cc6823bab6ced230',
  '+ hero': '28acfca39dca3440',
  '+ split-feature': '4fbb8a6481549b24',
  '+ callout-card': 'be20ac1444d4e9b7',
  '+ metric-strip': 'f135363971658bdd',
  '+ list': 'eddda910f080f145',
  '+ form-group': '59f08f063c0620ac',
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
for (const { id } of listBlockTemplates()) {
  pages[`+ ${id}`] = instantiateTemplate(id, { section: createM1Page(), doc: {}, schema }).state.section;
}

/** @param {any} section */
function email(section) {
  const { section: shown, context, gaps } = readerState(section, []);
  const { html, envelope, findings } = inspectSection(shown, context, shown.blocks, gaps);
  const sent = buildSurfaceExport(section, { emailTheme }).email;
  return [html, envelope?.multipart.plainText.body, findings, sent.html, sent.findings];
}

test('ordinary emails are byte for byte what they were', () => {
  let exported = 0;
  const now = Object.fromEntries(Object.entries(pages).map(([name, page]) => {
    const parts = email(page);
    assert.ok(parts[0], `${name} is an email`);
    if (parts[3]) exported++;
    return [name, createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)];
  }));
  // The export refuses the rest, a picture with no address yet for one; their findings are in the digest.
  assert.ok(exported >= 10, `${exported} exports`);
  assert.deepEqual(now, BEFORE, JSON.stringify(now, null, 1));
});
