// The mail grammar's button and its empty row (mail-markup.js), as the renderer writes them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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
    ['>Read more</a>', '>Read more</a><p>More</p>'], ['color: inherit;', '']]) {
    assert.deepEqual(swap(from, to).findings.map(({ code }) => code), ['mail-markup'], to);
  }
});

test('a row may be empty, as a page-top link left out leaves it', () => {
  const html = renderMailHtml([heading('h'), action('#top')], { sectionId: 'top' });
  assert.match(html, /<td data-block-id="jump"><\/td>/);
  assert.deepEqual(validateMailHtml(html), { ok: true, findings: [] });
});
