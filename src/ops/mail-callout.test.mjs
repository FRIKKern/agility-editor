import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CALLOUT_GAP } from './mail-callout-gap.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const codes = (html, spec) => validateMailHtml(html, spec).findings.map(({ code }) => code);

test('mail allows the exact callout cell and a single optional bold first line after field markers', () => {
  const title = '<p dir="auto"><strong>Take &amp; note</strong></p>';
  const body = '<p dir="auto">Read this.</p>';
  // The cell uses the mail card token, foreground ink and a rule in that ink.
  const style = ' style="padding: 12px 16px; border-left: 4px solid;'
    + ' background-color: var(--ui-mail-card); color: var(--ui-foreground);"';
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
    html.replace('var(--ui-mail-card)', 'var--ui-mail-card'),
    html.replace('var(--ui-foreground)', 'var(--ui-muted-foreground)'),
    html.replace(' background-color: var(--ui-mail-card);', ''),
    html.replace(' color: var(--ui-foreground);', ''),
    html.replace('border-left: 4px solid;', 'border: 1px solid; border-left: 4px solid;'),
    html.replace(title + body, body + title),
    html.replace(title, title + title),
    html.replace(title, '<p><strong></strong></p>'),
    html.replace(title, '<p><strong> </strong></p>'),
    html.replace(title, '<p><strong>&#8203;</strong></p>'),
    html.replace(title, '<p><strong>\u200b\u2060</strong></p>'),
    html.replace(title, '<p><strong>\u2800</strong></p>'),
    html.replace(body, '<h2>Read this.</h2>'),
    html.replace('<p dir="auto">Other words.</p>', title),
  ]) {
    assert.notEqual(invalid, html);
    assert.deepEqual(codes(invalid), ['mail-markup']);
  }
  const styledParagraph = html.replace('data-block-id="plain"', 'data-block-id="plain"' + cell);
  assert.deepEqual(codes(styledParagraph, spec), ['mail-markup']);
  assert.equal(validateMailHtml(html.replace(cell, '').replace(title, ''), spec).ok, false);
});

test('an empty callout title leaves only the body in Email', () => {
  for (const title of [undefined, '', '  ', '\u200b', '\u2800', 0, false, ['Rich']]) {
    const html = renderMailHtml([{ id: 'note', type: 'callout', content: { title, text: 'Read this.' } }]);
    assert.match(html, /<p dir="auto">Read this\.<\/p><\/td>/);
    assert.doesNotMatch(html, /<strong>/);
  }
});

test('a mail ledger names every row\'s type in order, so a callout cell is checked against its block', () => {
  const note = { id: 'note', type: 'callout', content: { text: 'Read this.' } };
  const plain = { id: 'plain', type: 'paragraph', content: { text: 'Other words.' } };
  const html = renderMailHtml([note, plain]);
  const typed = { entries: [{ id: 'note', sourceType: 'callout', boundFieldRefs: [] },
    { id: 'plain', sourceType: 'paragraph', boundFieldRefs: [] }] };
  assert.equal(validateMailHtml(html, typed).ok, true);
  assert.deepEqual(codes(html, { entries: [...typed.entries].reverse() }), ['mail-block-id'], 'out of order');
  assert.deepEqual(codes(html, { entries: [] }), ['mail-spec']);
  const retyped = { entries: [{ ...typed.entries[0], sourceType: 'paragraph' }, typed.entries[1]] };
  assert.deepEqual(codes(html, retyped), ['mail-markup'], 'a callout cell on a paragraph\'s row');
  for (const entry of [{ id: 'note', boundFieldRefs: [] }, { id: 'note', sourceType: '', boundFieldRefs: [] }]) {
    assert.deepEqual(codes(html, { entries: [entry, typed.entries[1]] }), ['mail-spec'], JSON.stringify(entry));
  }
});

test('mail chooses the same callout body when rich or plain text is blank', () => {
  for (const text of [' ', [], [{ text: ' ' }], { blocks: [{ text: ' ' }] }]) {
    const render = (content) => renderMailHtml([{ id: 'note', type: 'callout', content: { text, ...content } }]);
    assert.match(render({ content: 'From content & notes' }), /<p dir="auto">From content &amp; notes<\/p>/);
    assert.match(render({ content: [{ text: ' ' }], slots: { body: 'From slot' } }), /<p dir="auto">From slot<\/p>/);
  }
});

test('one exact spacer separates adjacent styled callouts without adding a ledger entry', () => {
  const note = { id: 'n1', type: 'callout', content: { text: 'First note' } };
  const next = { ...note, id: 'n2' };
  const plain = { ...note, id: 'p1', sourceType: 'paragraph' };
  const nodes = [plain, note, next];
  const spec = { entries: nodes.map((node) => ({
    id: node.id, sourceType: node.sourceType ?? node.type, boundFieldRefs: [],
  })) };
  const html = renderMailHtml(nodes, { expectedSpec: spec });
  assert.match(CALLOUT_GAP, /font-size: 12px; line-height: 12px; mso-line-height-rule: exactly;/);
  const gap = html.indexOf(CALLOUT_GAP);
  assert.ok(gap > html.indexOf('data-block-id="n1"') && gap < html.indexOf('data-block-id="n2"'));
  assert.equal(html.lastIndexOf(CALLOUT_GAP), gap);
  assert.equal(validateMailHtml(html.replace(CALLOUT_GAP, ''), spec).ok, true, 'older mail remains readable');
  for (const changed of [
    html.replace(CALLOUT_GAP, CALLOUT_GAP.repeat(2)),
    html.replace(CALLOUT_GAP, CALLOUT_GAP.replace('height="12"', 'height="20"')),
    html.replace(CALLOUT_GAP, CALLOUT_GAP.replace('exactly', 'at-least')),
    html.replace(CALLOUT_GAP, '').replace('</tr>', '</tr>' + CALLOUT_GAP),
    html.replace('</tbody>', CALLOUT_GAP + '</tbody>'),
  ]) assert.deepEqual(codes(changed, spec), ['mail-markup']);
});
