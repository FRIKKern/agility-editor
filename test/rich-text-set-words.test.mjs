import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createRichTextEditor } from '@agility/editor/rich-text';

const link = { type: 'link', href: '/show', title: 'The show' }, italic = { type: 'italic' };
const run = (text, ...marks) => ({ type: 'text', text, marks });
const paragraph = (...content) => ({ blocks: [{ type: 'paragraph', content }] });

function change(before, after) {
  const editor = createRichTextEditor(before);
  editor.setText(after.blocks[0].content.map(part => part.text).join(''));
  deepEqual(editor.serialize(), after);
  ok(editor.undo());
  deepEqual(editor.serialize(), before);
  ok(editor.redo());
  deepEqual(editor.serialize(), after);
}

const visit = paragraph(run('Visit '), run('theatre', link));
const longer = paragraph(run('Visit the '), run('theatre', link));

test('taking out “the ” leaves the whole link on “theatre”', () => change(longer, visit));
test('putting “the ” back keeps it outside the link', () => change(visit, longer));

test('removing the linked word leaves no link on its neighbour', () => {
  change(paragraph(run('key', link), run(' keyboard')), paragraph(run('keyboard')));
});

test('when any copy could have gone, keep the marked one', () => {
  change(paragraph(run('go '), run('go', italic), run(' go')), paragraph(run('go', italic)));
});

test('words added on either side stay outside the marks', () => {
  change(paragraph(run('stage', italic, link)),
    paragraph(run('On '), run('stage', italic, link), run(' tonight')));
});

test('taking words out on both sides keeps the link between them', () => {
  change(paragraph(run('Visit the '), run('theatre', link), run(' today')), visit);
});

const show = paragraph(run('Visit ', link), run('theatre', italic, link));
const more = paragraph(run('Visit the ', link), run('theatre', italic, link));
test('inside a link only the original word stays italic', () => change(show, more));
test('a cut inside a link leaves the next word wholly italic', () => change(more, show));

const ny = { type: 'link', href: '/ny', title: 'New York' };

test('inserting a place before New York leaves only New York linked', () => {
  change(paragraph(run('See '), run('New York', ny)),
    paragraph(run('See: New Jersey or '), run('New York', ny)));
});

test('removing New York leaves New Jersey plain', () => {
  change(paragraph(run('See '), run('New York', italic, ny), run(' and New Jersey')),
    paragraph(run('New Jersey')));
});

test('a link partway through the surviving word stays there', () => {
  change(paragraph(run('Try airport or air'), run('port', link)), paragraph(run('air'), run('port', link)));
});

test('one insertion or deletion keeps the marks of the surviving pieces', () => {
  let seed = 1396;
  const pick = n => (seed = seed * 48271 % 2147483647) % n;
  const words = ['the', 'theatre', 'key', 'keyboard', 'New', 'York', 'Jersey', 'café', '東京', 'go!', 'go'];
  const word = () => words[pick(words.length)];
  for (let i = 0; i < 2000; i++) {
    const space = [' ', '   ', '\n'][pick(3)];
    const original = Array.from({ length: 4 + pick(8) }, () =>
      run(word(), ...[[], [link], [italic], [italic, ny]][pick(4)]));
    const at = pick(original.length), count = 1 + pick(3);
    const extra = Array.from({ length: count }, () => run(word()));
    const edited = original.slice();
    if (i % 2) edited.splice(at, count);
    else edited.splice(at, 0, ...extra);
    // Skip only when moving the cut one word either way gives exactly the same text.
    const [short, long] = i % 2 ? [edited, original] : [original, edited];
    const end = at + long.length - short.length;
    if (long[at].text === short[at]?.text || long[end - 1].text === short[at - 1]?.text) {
      i--;
      continue;
    }
    const saved = pieces => createRichTextEditor(paragraph(...pieces.flatMap((piece, j) =>
      j ? [run(space), piece] : [piece]))).serialize();
    change(saved(original), saved(edited));
  }
});

test('when the cut can slide over New, keep the link on the whole place or remove it whole', () => {
  const both = paragraph(run('See '), run('New York', ny), run(' and New Jersey'));
  change(both, paragraph(run('See New Jersey')));
  change(paragraph(run('See '), run('New York', ny)), paragraph(run('See New Jersey or '), run('New York', ny)));
});

test('italics inside a place name do not break its link into two', () => {
  const place = [run('New ', ny), run('York', italic, ny)];
  change(paragraph(run('See '), ...place), paragraph(run('See New Jersey or '), ...place));
});
