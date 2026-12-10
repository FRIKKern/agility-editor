// The mail grammar's button and its empty row (mail-markup.js), as the renderer writes them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUTTON_FILL } from './mail-cells.js';
import { evaluateMailMatrix } from './mail-matrix.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const heading = (id) => ({ id, type: 'heading', content: { heading: 'Updates' } });
const action = (href) => ({ id: 'jump', type: 'action', content: { label: 'Read more', href } });

test('a button is one exact shape: an absolute link with words, nothing else inside its cell', () => {
  const html = renderMailHtml([action('https://example.com/read')]);
  assert.deepEqual(validateMailHtml(html), { ok: true, findings: [] });
  const swap = (from, to) => validateMailHtml(html.replace(from, to));
  assert.deepEqual(swap('https://example.com/read', '/read').findings.map(({ code, message }) => [code, message]),
    [['mail-url', 'a button needs an absolute link']]);
  assert.deepEqual(swap('https://example.com/read', '//example.com/read').findings.map(({ code, message }) =>
    [code, message]), [['mail-url', 'the URL is outside the allowed mail URL schemes']]);
  assert.deepEqual(swap('>Read more<', '> <').findings.map(({ code }) => code), ['mail-link-label']);
  for (const [from, to] of [['border: 2px solid;', 'border: 2px dashed;'], ['<tr><td style', '<tr><td id="x" style'],
    ['>Read more</a>', '>Read more</a><p>More</p>'], ['color: Canvas;', ''],
    ['; background-color: CanvasText;">', ';">']]) {
    assert.deepEqual(swap(from, to).findings.map(({ code }) => code), ['mail-markup'], to);
  }
});

test('a row may be empty, as a page-top link left out leaves it', () => {
  const html = renderMailHtml([heading('h'), action('#top')], { sectionId: 'top' });
  assert.match(html, /<td data-block-id="jump"><\/td>/);
  assert.deepEqual(validateMailHtml(html), { ok: true, findings: [] });
});

test('a button is filled: its cell and link carry the text colour of the scheme, its words the page colour', () => {
  const html = renderMailHtml([action('https://example.com/read')]);
  const [cell, link] = [...html.matchAll(/<(td|a) [^>]*style=\x22([^\x22]*)\x22/g)].slice(-2).map((found) => found[2]);
  assert.ok(cell.includes(BUTTON_FILL) && cell.includes('border: 2px solid;'), cell);
  assert.ok(link.includes(BUTTON_FILL) && link.includes('color: Canvas;') && !link.includes('inherit'), link);
});

test('Client support names the apps that may keep the button outlined, and only for an email with a button', () => {
  const fallback = (html) => evaluateMailMatrix({ html }).warnings
    .filter(({ feature }) => feature === 'filled-buttons').map(({ client }) => client);
  assert.deepEqual(fallback(renderMailHtml([action('https://example.com/read')])),
    ['gmail-web', 'gmail-mobile', 'outlook-desktop']);
  assert.deepEqual(fallback(renderMailHtml([heading('h')])), []);
  const { blockers } = evaluateMailMatrix({ html: renderMailHtml([action('https://example.com/read')]) });
  assert.deepEqual(blockers.filter(({ feature }) => feature === 'filled-buttons'), [], 'a fallback is never a blocker');
});

test('a link with no URL says it has none; a bad URL is still called disallowed', () => {
  const none = { id: 'a', type: 'action', content: { label: 'No link yet' } };
  assert.throws(() => renderMailHtml([none]),
    { code: 'mail-url', message: 'the link has no URL yet; add one to send it in Email' });
  assert.throws(() => renderMailHtml([{ ...none, content: { label: 'Bad', href: 'bad url' } }]),
    { code: 'mail-url', message: 'the URL is outside the allowed mail URL schemes' });
});
