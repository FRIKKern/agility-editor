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
