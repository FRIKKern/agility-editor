// Where the next letters go after + Block, through Redo or while an app decides about the insertion.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mount } from '../src/chrome/palette-mount.js';
import { asks, own, quiet, view } from '../test-support/held-saves.mjs';

function add(editor, kind) {
  const doc = editor.ownerDocument, nav = doc.createElement('nav');
  doc.body.append(nav);
  const palette = mount({ doc, editor, nav });
  palette.open();
  const choice = palette.panel.querySelector(`[data-template-id="${kind}"] [data-slot=button]`);
  choice.tabIndex = 0;
  choice.focus();
  choice.click();
  return palette.trigger;
}

const words = section => section.blocks.map(block => block.heading ?? block.text);
const written = ['Draft', 'Another paragraph', 'Open'];

async function afterRedo(t, kind, chosen = false, reload = false) {
  const me = await own(t);
  let { editor } = me;
  if (chosen) editor.focusBlock('p1');
  deepEqual(editor.selected, chosen ? ['p1'] : []);
  add(editor, kind);
  await me.settle();
  const [id] = editor.selected;
  equal(id, kind + '-block-1');
  if (reload) {
    await me.reopened();
    editor = view.document.querySelector('bp-agility');
    editor.focusBlock(id);
    await me.key('Enter');
  }
  equal(me.caret()[0], id);
  equal(me.box().localName, 'textarea');
  ok(editor.undo());
  await me.settle();
  deepEqual(words(editor.section), written.slice(0, 2));
  ok(editor.redo());
  await quiet();
  deepEqual(editor.selected, [id]);
  await me.type('Open');
  await me.key('Escape');
  await me.settle();
  deepEqual(words(editor.section), written);
  deepEqual(words(me.stored()), written);
}

test('Redo a Heading added with nothing chosen', t => afterRedo(t, 'heading'));
test('Redo a Paragraph added with nothing chosen', t => afterRedo(t, 'paragraph'));
test('Redo a Quote added with nothing chosen', t => afterRedo(t, 'quote'));
test('Redo a Quote without writing in the paragraph above', t => afterRedo(t, 'quote', true));
test('Redo a Heading after reloading its saved page', t => afterRedo(t, 'heading', true, true));

async function waiting(t, kind) {
  const me = await asks(t);
  me.editor.focusBlock('p1');
  const trigger = add(me.editor, kind);
  equal(me.waiting(), 1);
  equal(me.box(), trigger);
  await me.key('O');
  await me.key('p');
  deepEqual(words(me.editor.section), written.slice(0, 2));
  return me;
}

async function acrossAnswer(t, kind) {
  const me = await waiting(t, kind);
  await me.answer();
  deepEqual(me.editor.selected, [kind + '-block-1']);
  await me.type('en');
  await me.key('Escape');
  await me.settle();
  deepEqual(words(me.editor.section), written);
}

test('type across an app’s answer to adding a Heading', t => acrossAnswer(t, 'heading'));
test('type across an app’s answer to adding a Paragraph', t => acrossAnswer(t, 'paragraph'));
test('type across an app’s answer to adding a Quote', t => acrossAnswer(t, 'quote'));

test('the app refuses the block and the author hears which words were not written', async t => {
  const me = await waiting(t, 'heading');
  me.fail('refused');
  await me.answer();
  deepEqual(words(me.editor.section), written.slice(0, 2));
  match(me.editor.textContent, /Not written: “Op”/);
});
