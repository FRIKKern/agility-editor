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
const BEFORE = {};

const schema = { type: 'page', fields: [] };
/** @type {Record<string, any>} */ const pages = { 'the first page': createM1Page(), 'the start page': startPage(),
  'the cards': cardPage(), 'the rich letter': richLetterSection() };
for (const { id } of listBlockTemplates()) {
  pages[`+ ${id}`] = instantiateTemplate(id, { section: createM1Page(), doc: {}, schema }).state.section;
}

/** @param {any} section */
function email(section) {
  const { section: shown, context, gaps } = readerState(section, []);
  const { html, envelope, findings } = inspectSection(shown, context, shown.blocks, gaps);
  const sent = buildSurfaceExport(section, {}).email;
  return [html, envelope?.multipart.plainText.body, findings, sent.html, sent.findings];
}

test('ordinary emails are byte for byte what they were', () => {
  const now = Object.fromEntries(Object.entries(pages).map(([name, page]) => {
    const parts = email(page);
    assert.ok(parts[0], `${name} is an email`);
    return [name, createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)];
  }));
  assert.deepEqual(now, BEFORE, JSON.stringify(now, null, 1));
});
