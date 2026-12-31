// A heading that keeps its words as a list, as Barkpark's Markdown and Word imports store every heading. Its words are
// on the page, on the canvas, in the names, in the panel, in Terminal and in both parts of an email.
import { deepEqual, doesNotMatch, equal, match, throws } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { buildHeading } from '../src/canvas/prose.js';
import { auditUniversalA11y } from '../src/core/a11y-audit.js';
import { fieldSource, wordsLocked } from '../src/core/block-content.js';
import { planMailPreview } from '../src/core/mail-preview.js';
import { blockLabel, blockName, canvasLabel } from '../src/model/block-name.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { transformWebToMail } from '../src/ops/mail-transform.js';
import { blockTitle } from '../src/ops/tui-title.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('').window;
const run = (value) => ({ type: 'text', value });
const bold = (...children) => ({ type: 'strong', children });
const link = (href, ...children) => ({ type: 'link', href, children });
const heading = (held) => ({ id: 'h', type: 'heading', level: 1, ...held });

/** A page with the heading over one paragraph. */
function pageOf(block) {
  const places = { h: { area: [1, 1, 4, 8] }, b: { area: [5, 1, 7, 8] } };
  return { type: 'section', id: 's', blocks: [block, { id: 'b', type: 'paragraph', text: 'Body.' }],
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
      wide: { cols: 24, ref: true, places }, compact: { cols: 8, pin: { by: 'o', reason: 'x' }, places } } } };
}

/** The email's HTML. It throws when the email can't be made. */
const mailHtml = (block) =>
  renderMailHtml(transformWebToMail(pageOf(block)).chunks.flatMap((chunk) => chunk.nodes));

/** Every place that says the heading's words. */
function said(block) {
  const section = pageOf(block);
  const page = renderPageShape({ id: 'p', draft: false, rev: '1', updatedAt: null, fields: [], readingOrder: ['h', 'b'],
    sections: [section] });
  return {
    page: page.html.match(/<h1[^>]*>([^<]*)/)?.[1],
    tab: page.title,
    canvas: buildHeading(document, block, canvasLabel(block)).textContent,
    name: blockName(block),
    layers: blockLabel(block),
    panel: fieldSource(block, 'heading'),
    terminal: blockTitle(block, false),
    email: mailHtml(block).match(/<h1[^>]*>([^<]*)/)?.[1],
    subject: planMailPreview(section).checkpoint.subject.text,
  };
}

const everywhere = (words) => ({ page: words, tab: words, canvas: words, name: words, layers: words, panel: words,
  terminal: words, email: words, subject: words });
const textPart = (block) => renderMailPlainText({ sections: [pageOf(block)] });
const lacksWords = (block) => JSON.stringify(auditUniversalA11y({ blocks: [block] }, { surface: 'web' }))
  .includes('Give the heading text.');

const LISTS = [run('Harbour '), bold(run('notes'))];
for (const [name, held] of Object.entries({
  'a list in content': { content: LISTS },
  'a list in text': { text: LISTS },
  'a list in heading': { heading: LISTS },
  'one plain piece': { content: [run('Harbour notes')] },
  'a record with a list': { content: { content: LISTS } },
})) {
  test(`the words of a heading with ${name} are said in every place`, () => {
    const block = heading(held), before = JSON.stringify(block);
    deepEqual(said(block), everywhere('Harbour notes'));
    equal(textPart(block), 'Harbour notes\n\nBody.');
    equal(lacksWords(block), false);
    equal(wordsLocked(block, 'heading'), true, 'it is still view-only in the panel');
    equal(JSON.stringify(block), before);
  });
}

test('a link in such a heading says its words, and the email\'s text part its address too', () => {
  const block = heading({ content: [run('See '), link('https://example.com/a', run('the harbour'))] });
  deepEqual(said(block), everywhere('See the harbour'));
  equal(textPart(block), 'See the harbour (https://example.com/a)\n\nBody.');
});

test('words that are markup stay words', () => {
  const block = heading({ content: [run('<b>One</b> & two')] });
  match(mailHtml(block), /&lt;b&gt;One&lt;\/b&gt; &amp; two/);
  equal(buildHeading(document, block, 'Heading').children.length, 0);
});

test('a heading that is one string is said as it was', () => {
  for (const held of [{ heading: 'Harbour notes' }, { text: 'Harbour notes' }]) {
    const block = heading(held);
    deepEqual(said(block), everywhere('Harbour notes'));
    equal(textPart(block), 'Harbour notes\n\nBody.');
    equal(wordsLocked(block, 'heading'), false);
  }
});

test('a heading with an empty list is still an empty heading', () => {
  const block = heading({ content: [] });
  equal(lacksWords(block), true);
  equal(blockName(block), 'Heading');
  equal(blockTitle(block, false), 'Heading');
  equal(fieldSource(block, 'heading'), '');
  equal(textPart(block), 'Body.');
  match(mailHtml(block), /Body\./);
});

test('a heading that has only a tag still stops the email, and is never "[object Object]"', () => {
  const block = heading({ content: [{ type: 'tag', name: 'harbour' }] });
  throws(() => mailHtml(block), /expected plain text or text-bearing content/);
  equal(lacksWords(block), true);
  doesNotMatch(buildHeading(document, block, canvasLabel(block)).textContent, /object/);
});
