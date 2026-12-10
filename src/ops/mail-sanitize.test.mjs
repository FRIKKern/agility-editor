import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml } from './mail-render.js';
import { sanitizeMailMarkup } from './mail-sanitize.js';

const codes = ({ findings }) => findings.map(({ code }) => code);

test('preserves renderer output including escaped text, links, images and field markers', () => {
  const input = renderMailHtml([
    { id: 'text', type: 'paragraph', content: { text: 'A < B & C' }, intent: { boundFieldRefs: ['item.text'] } },
    { id: 'link', type: 'link', content: { href: 'https://example.invalid/?q=1&n=2', label: 'Read' } },
    { id: 'asset', type: 'image', content: { src: 'https://assets.example.invalid/item.png', alt: 'Item' } },
  ]);
  assert.match(input, /border: 1px solid; mso-padding-alt: 4px 8px;/, 'the link is a chip');
  assert.deepEqual(sanitizeMailMarkup(input), { html: input, findings: [], removed: 0, ok: true });
  const go = { id: 'go', type: 'action', content: { href: 'https://example.invalid/', label: 'Go', tone: 'lead' } };
  const button = renderMailHtml([go]);
  assert.match(button, /border: 2px solid; mso-padding-alt: 12px 24px;/);
  assert.deepEqual(sanitizeMailMarkup(button), { html: button, findings: [], removed: 0, ok: true }, 'a button too');
});

test('discards blocked elements and event handlers while retaining safe email content', () => {
  const input = '<p OnClick="doIt()" title="x > y">Lead</p>' +
    '<script>discard</script><iframe>discard</iframe><object><p>discard</p></object><embed>' +
    '<form><p>discard</p></form><svg><script>discard</script><a>discard</a></svg>' +
    '<base href="https://example.invalid/"><meta http-equiv="refresh" content="0">' +
    '<a href="https://example.invalid/" ONfocus="doIt()">Read</a>';
  const result = sanitizeMailMarkup(input);
  assert.equal(result.html, '<p title="x &gt; y">Lead</p><meta content="0">' +
    '<a href="https://example.invalid/">Read</a>');
  assert.deepEqual(codes(result), [
    'mail-attribute', 'mail-element', 'mail-element', 'mail-element', 'mail-element', 'mail-element',
    'mail-element', 'mail-element', 'mail-attribute', 'mail-attribute',
  ]);
  assert.equal(result.removed, 10);
  assert.equal(result.ok, false);
});

test('allowlists link and asset protocols and checks decoded URLs', () => {
  const unsafe = [
    'javascript:run()', 'jav&#x61;script:run()', 'java&#9;script:run()', 'javascript&colon;run()',
    'data:text/html,markup', 'http://example.invalid/', 'ftp://example.invalid/', '//example.invalid/',
    '/relative', 'https://user@example.invalid/', 'https:///example.invalid/', 'https://exa&#10;mple.invalid/',
  ];
  for (const url of unsafe) {
    const result = sanitizeMailMarkup(`<a href="${url}">Read</a><img src="${url}" alt="Item">`);
    assert.equal(result.html, '<a>Read</a><img alt="Item">', url);
    assert.deepEqual(codes(result), ['mail-url', 'mail-url'], url);
  }
  const mail = sanitizeMailMarkup('<a href="mailto:list@example.invalid">Mail</a>' +
    '<img src="mailto:list@example.invalid" srcset="https://example.invalid/im.png 1x" alt="Item">');
  assert.equal(mail.html, '<a href="mailto:list@example.invalid">Mail</a><img alt="Item">');
  assert.deepEqual(codes(mail), ['mail-url', 'mail-attribute']);
});

test('applies optional exact origin lists independently and freezes its result', () => {
  const options = Object.freeze({
    allowedLinkOrigins: Object.freeze(['https://example.invalid']),
    allowedAssetOrigins: Object.freeze(['https://assets.example.invalid']),
  });
  const input = '<a HREF="HTTPS://example.invalid:443/?q=1&amp;n=2">Read</a>' +
    '<a href="https://example.invalid.evil.invalid/">Skip</a>' +
    '<img src="https://&#97;ssets.example.invalid/p.png"><img src="https://example.invalid/p.png">';
  const result = sanitizeMailMarkup(input, options);
  assert.equal(result.html, '<a href="HTTPS://example.invalid:443/?q=1&amp;n=2">Read</a><a>Skip</a>' +
    '<img src="https://&#97;ssets.example.invalid/p.png"><img>');
  assert.deepEqual(codes(result), ['mail-url', 'mail-url']);
  assert.deepEqual(result, sanitizeMailMarkup(input, options));
  assert.equal(sanitizeMailMarkup(result.html, options).ok, true);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.findings), true);
  assert.equal(Object.isFrozen(result.findings[0]), true);
  assert.equal(sanitizeMailMarkup('<img src="https://example.invalid/p.png">', { allowedAssetOrigins: [] }).html,
    '<img>');
});

test('filters inline CSS properties and values while preserving safe declarations', () => {
  const input = '<p style="display: flex; POSITION: Fixed!important; position: sticky; position: absolute; ' +
    'width: expression(run()); background: url(javascript:run()); width: e&#120;pression(run()); ' +
    'height: expr/**/ession(run()); position: relative; max-width: 100%; ' +
    'font-family: &quot;Mail Sans&quot;, serif; background-color: var(--ui-surface); margin: 0 !IMPORTANT">Text</p>';
  const result = sanitizeMailMarkup(input);
  assert.equal(result.html, '<p style="position: relative; max-width: 100%; font-family: &quot;Mail Sans&quot;, ' +
    'serif; background-color: var(--ui-surface); margin: 0 !important;">Text</p>');
  assert.deepEqual(codes(result), Array(8).fill('mail-css'));
  assert.equal(sanitizeMailMarkup(result.html).html, result.html);
});

test('filters stylesheet declarations and at-rules inside a full email document', () => {
  const tag = 'style';
  const input = `<!doctype html><html><head><meta charset="utf-8"><${tag}>` +
    '@import "https://example.invalid/extra.css"; .msg { width: 100%; behavior: url(test); } ' +
    '@media only screen and (max-width: 600px) { .msg { display: block; position: absolute; } }' +
    `</${tag}></head><body><p class="msg">Text</p></body></html>`;
  const result = sanitizeMailMarkup(input);
  assert.equal(result.html, `<!doctype html><html><head><meta charset="utf-8"><${tag}>` +
    '.msg { width: 100%; }\n@media only screen and (max-width: 600px) { .msg { display: block; } }' +
    `</${tag}></head><body><p class="msg">Text</p></body></html>`);
  assert.deepEqual(codes(result), ['mail-css', 'mail-css', 'mail-css']);
  assert.equal(sanitizeMailMarkup(result.html).ok, true);
});

test('preserves split MSO table wrappers and sanitizes the conditional body', () => {
  const open = '<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->';
  const content = '<table width="100%"><tbody><tr><td>Text</td></tr></tbody></table>';
  const close = '<!--[if mso]></td></tr></table><![endif]-->';
  const safe = open + content + close;
  assert.deepEqual(sanitizeMailMarkup(safe), { html: safe, findings: [], removed: 0, ok: true });
  const unsafe = safe.replace('<tr><td>', '<tr><td onclick="doIt()"><script>discard</script>');
  const result = sanitizeMailMarkup(unsafe);
  assert.equal(result.html, safe);
  assert.deepEqual(codes(result), ['mail-attribute', 'mail-element']);
});

test('reports malformed and unmatched MSO markers at stable source offsets', () => {
  const strays = '<p>Kept</p><![endif]--><!--[if mso]><table>--><p>Also kept</p><!--[if mso]><tr>';
  const result = sanitizeMailMarkup(strays);
  assert.equal(result.html, '<p>Kept</p><p>Also kept</p>');
  assert.deepEqual(codes(result), Array(3).fill('mail-mso'));
  assert.deepEqual(result.findings.map(({ path }) => path), [
    `html[${strays.indexOf('<![endif]')}]`,
    `html[${strays.indexOf('<!--[if')}]`,
    `html[${strays.lastIndexOf('<!--[if')}]`,
  ]);
  const breakout = '<!--[if mso]>--!><table></table><![endif]--><p>Kept</p>';
  assert.equal(sanitizeMailMarkup(breakout).html, '<p>Kept</p>');
  assert.deepEqual(codes(sanitizeMailMarkup(breakout)), ['mail-mso']);
});

test('handles malformed tokens, duplicate URL attributes and non-text input', () => {
  const result = sanitizeMailMarkup('<a href="javascript:run()" href="https://example.invalid">X</a> < 2');
  assert.equal(result.html, '<a>X</a> &lt; 2');
  assert.deepEqual(codes(result), ['mail-url', 'mail-attribute', 'mail-markup']);
  const input = Object.freeze({ html: '<p>Text</p>' });
  const invalid = sanitizeMailMarkup(input);
  assert.equal(invalid.html, '');
  assert.equal(invalid.removed, 0);
  assert.equal(invalid.ok, false);
  assert.deepEqual(codes(invalid), ['mail-markup']);
  assert.deepEqual(input, { html: '<p>Text</p>' });
});
