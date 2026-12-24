// An edit of a paragraph keeps what its links say, and never cuts a character in two.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRichTextEditor } from './rich-text-editor.js';

const HREF = 'https://example.org/map';
const link = (title, more = {}) => ({ type: 'link', href: HREF, title, ...more });
const piece = (text, ...marks) => ({ type: 'text', text, marks });
const italic = { type: 'italic' };
const paragraph = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const pieces = (editor) => editor.serialize().blocks[0].content;

test('a link keeps its title, and all else it says, through every edit and Undo', () => {
  const kept = link('The way there', { target: '_blank', data: { from: 'app' } });
  const start = paragraph(piece('See '), piece('the map', kept), piece(' now'));
  const editor = createRichTextEditor(start);
  assert.deepEqual(editor.serialize(), start);
  editor.setText('See the old map now');
  assert.deepEqual(pieces(editor), [piece('See '), piece('the old map', kept), piece(' now')]);
  editor.toggleItalic(8, 11);
  assert.deepEqual(pieces(editor)[2], piece('old', italic, kept));
  editor.setLink(4, 15, HREF);
  assert.deepEqual(pieces(editor)[2], piece('old', italic, kept), 'the same address again');
  for (let i = 0; i < 3; i++) assert.equal(editor.undo(), true);
  assert.deepEqual(editor.serialize(), start);
  editor.redo();
  assert.deepEqual(pieces(editor)[1], piece('the old map', kept));
});

test('two links to one address stay two when they say different things', () => {
  const content = [piece('one', link('First')), piece('two', link('Second')),
    piece('three', { type: 'link', href: HREF })];
  assert.deepEqual(pieces(createRichTextEditor(paragraph(...content))), content);
  assert.deepEqual(pieces(createRichTextEditor(paragraph(piece('one', link('Same')), piece('two', link('Same'))))),
    [piece('onetwo', link('Same'))]);
});

test('another address, or none, takes the title of the old one with it', () => {
  const editor = createRichTextEditor(paragraph(piece('the map', link('The way there'))));
  editor.setLink(0, 3, 'https://example.org/other');
  assert.deepEqual(pieces(editor), [piece('the', { type: 'link', href: 'https://example.org/other' }),
    piece(' map', link('The way there'))]);
  editor.setLink(0, 7, '');
  assert.deepEqual(pieces(editor), [piece('the map')]);
});

// Alike at the start, alike at the end, a skin tone, a family, a flag and an accent.
for (const [name, one, two] of [['thumbs', '👍', '👎'], ['alike at the end', '😀', '🤀'],
  ['skin tones', '👍🏽', '👍🏻'], ['families', '👨‍👩‍👧', '👨‍👩‍👦'],
  ['flags', '🇳🇴', '🇸🇪'], ['accents', 'e\u0301', 'e\u0300']]) {
  test(`${name}: deleted, put in, replaced and formatted, each stays whole`, () => {
    const both = paragraph(piece(`Fine ${one}`), piece(`${two} end`, italic));
    const editor = createRichTextEditor(both);
    const undo = () => { editor.undo(); assert.deepEqual(editor.serialize(), both); };
    editor.setText(`Fine ${two} end`);
    assert.deepEqual(pieces(editor), [piece('Fine '), piece(`${two} end`, italic)], 'the first one is deleted');
    undo();
    editor.setText(`Fine ${one} end`);
    assert.deepEqual(pieces(editor).map(({ text }) => text).join('|'), `Fine ${one}| end`, 'the second one is deleted');
    undo();
    editor.setText(`Fine ${two}${two} end`);
    assert.deepEqual(pieces(editor), [piece(`Fine ${two}`), piece(`${two} end`, italic)], 'the first one is replaced');
    undo();
    editor.toggleItalic(6, 7);
    assert.deepEqual(pieces(editor), [piece('Fine '), piece(`${one}${two} end`, italic)], 'chosen from its middle');
    undo();
  });
}

test('any edit of any emoji: the words are those written, and each piece holds whole characters', () => {
  const parts = ['a', ' ', '👍', '👎', '😀', '🤀', '👍🏽', '👍🏻', '👨‍👩‍👧', '👨‍👩‍👦',
    '🇳🇴', '🇸🇪', 'e\u0301', 'e'];
  const characters = (words) => [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(words)].length;
  let seed = 7;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const words = () => Array.from({ length: pick(5) }, () => parts[pick(parts.length)]);
  for (let round = 0; round < 3000; round++) {
    const three = [[], [italic], []].map((marks) => piece(`${words().join('')}.`, ...marks));
    const editor = createRichTextEditor(paragraph(...three)), was = editor.text, before = editor.serialize();
    const list = [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(was)].map(({ segment }) => segment);
    list.splice(pick(list.length), pick(3), ...words());
    const now = list.join('');
    editor.setText(now);
    const got = pieces(editor).map(({ text }) => text);
    assert.equal(got.join(''), now);
    const count = got.reduce((sum, text) => sum + characters(text), 0);
    assert.equal(count, characters(now), JSON.stringify([was, now, got]));
    if (now !== was) assert.equal(editor.undo(), true);
    assert.deepEqual(editor.serialize(), before);
  }
});
