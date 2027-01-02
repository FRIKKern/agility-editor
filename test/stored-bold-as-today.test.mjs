// A page that already has bold words stored in a document. The published page and the
// email show them as plain words. Nobody's page or email changes its look because the editor learns something new, so
// both are compared character for character.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { readerState } from '../src/model/bound-display.js';
import { initialPage } from '../test-support/field-flow-service.mjs';

const href = 'https://example.org/book', link = { type: 'link', href }, italic = { type: 'italic' };
const BOLD = {}; // stands for the spelling being tried
/** A mark no reader knows. With it in place of the bold, the rest of the page and of the email is the same. */
const NOBODYS = 'nobody-knows-this-mark';
/** The words with their marks, and how they stand on the page and in an email.
 * @type {[string, [string, ...object[]][], string][]} */
const CASES = [
  ['alone', [['Bold words', BOLD]], 'Bold words'],
  ['in plain words', [['Some '], ['bold', BOLD], [' words']], 'Some bold words'],
  ['beside italic', [['bold', BOLD], [' and '], ['slanted', italic]], 'bold and <em>slanted</em>'],
  ['on italic words', [['both', BOLD, italic], [' here']], '<em>both</em> here'],
  ['beside a link', [['bold', BOLD], [' '], ['book', link]], `bold <a href="${href}">book</a>`],
  ['on a link', [['book', BOLD, link], [' now']], `<a href="${href}">book</a> now`],
];

/** What a reader gets: the whole page and the whole email, and the paragraph's own words in each.
 * @param {unknown} content */
function read(content) {
  const page = initialPage();
  page.draft = false;
  page.sections[0].blocks[1] = /** @type {any} */ ({ id: 'p1', type: 'paragraph', content });
  const web = /** @type {any} */ (renderPageShape(page));
  equal(web.status, 200);
  const shown = readerState(page.sections[0], [], {});
  const { html, envelope, findings } = inspectSection(shown.section, shown.context, shown.section.blocks, shown.gaps);
  deepEqual(findings, []);
  const words = (/** @type {string} */ from, /** @type {RegExp} */ at) => from.match(at)?.[1];
  return { page: web.html, mail: html, text: envelope?.multipart.plainText.body,
    onPage: words(web.html, /<p data-block="p1"[^>]*>(.*?)<\/p>/s),
    inMail: words(html, /data-block-id="p1"[^>]*>(?:<span[^>]*><\/span>)*<p[^>]*>(.*?)<\/p>/s) };
}

for (const type of ['bold', 'strong']) for (const [name, words, plain] of CASES) {
  const marks = (/** @type {object[]} */ all, as = type) => all.map((mark) => mark === BOLD ? { type: as } : mark);
  const document = (as = type) => ({ blocks: [{ type: 'paragraph',
    content: words.map(([text, ...all]) => ({ type: 'text', text, marks: marks(all, as) })) }] });

  test(`${type} ${name} in a document is plain words on the page and in the email`, () => {
    const { page, mail, text, onPage, inMail } = read(document());
    equal(inMail, plain);
    // In print a link is followed by its address. Words without a tag end in a space.
    equal(onPage, /</.test(plain) ? plain.replace(`"${href}"`, `"${href}" data-print="${href}"`) : `${plain} `);
    const same = read(document(NOBODYS));
    deepEqual([page, mail, text], [same.page, same.mail, same.text]);
  });
}
