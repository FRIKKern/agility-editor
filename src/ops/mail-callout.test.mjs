import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const codes = (html, spec) => validateMailHtml(html, spec).findings.map(({ code }) => code);

test('mail allows the exact callout cell and a single optional bold first line after field markers', () => {
  const title = '<p><strong>Take &amp; note</strong></p>';
  const body = '<p>Read this.</p>';
  const style = ' style="margin-block: 1em; padding: 12px 16px; border: 1px solid; border-left: 4px solid;"';
  const cell = ' data-block-type="callout"' + style;
  const note = { id: 'note', type: 'callout', content: { title: 'Take & note', text: 'Read this.' },
    intent: { boundFieldRefs: ['note.body'] } };
  const plain = { id: 'plain', type: 'paragraph', content: { text: 'Other words.' } };
  const html = renderMailHtml([note, plain]);
  const spec = { entries: [
    { id: note.id, sourceType: note.type, boundFieldRefs: ['note.body'] },
    { id: plain.id, sourceType: plain.type, boundFieldRefs: [] },
  ] };
  assert.ok(html.includes(cell + '><span data-field-ref="note.body"></span>' + title + body));
  for (const valid of [html, html.replace(title, '')]) assert.equal(validateMailHtml(valid, spec).ok, true);
  for (const invalid of [
    html.replace('data-block-id="plain"', 'data-block-id="plain"' + style),
    html.replace(' data-block-type="callout"', ''),
    html.replace(style, ''),
    html.replace('border-left: 4px solid;', 'border-left-width: 4px;'),
    html.replace('border-left: 4px solid;', 'border-left: 4px solid currentColor;'),
    html.replace(title + body, body + title),
    html.replace(title, title + title),
    html.replace(title, '<p><strong></strong></p>'),
    html.replace(body, '<h2>Read this.</h2>'),
    html.replace('<p>Other words.</p>', title),
  ]) {
    assert.notEqual(invalid, html);
    assert.deepEqual(codes(invalid), ['mail-markup']);
  }
  const styledParagraph = html.replace('data-block-id="plain"', 'data-block-id="plain"' + cell);
  assert.deepEqual(codes(styledParagraph, spec), ['mail-markup']);
  assert.equal(validateMailHtml(html.replace(cell, '').replace(title, ''), spec).ok, false);
});

test('an empty callout title leaves only the body in Email', () => {
  for (const title of [undefined, '', '  ']) {
    const html = renderMailHtml([{ id: 'note', type: 'callout', content: { title, text: 'Read this.' } }]);
    assert.match(html, /<p>Read this\.<\/p><\/td>/);
    assert.doesNotMatch(html, /<strong>/);
  }
});
