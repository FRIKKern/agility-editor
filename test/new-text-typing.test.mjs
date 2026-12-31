// Where the next letters go after + Block, through Redo or while an app decides about the insertion.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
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
test('Redo a Paragraph after reloading its saved page', t => afterRedo(t, 'paragraph', true, true));
test('Redo a Quote after reloading its saved page', t => afterRedo(t, 'quote', true, true));

async function start(t, kind) {
  const me = await asks(t);
  me.editor.focusBlock('p1');
  const trigger = add(me.editor, kind);
  equal(me.waiting(), 1);
  equal(me.box(), trigger);
  return me;
}

async function waiting(t, kind) {
  const me = await start(t, kind);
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

// jsdom does not activate buttons or move focus on keydown. Check that the key bubbles uncancelled.
function passes(me, key, props = {}) {
  const target = me.box(), parent = target.parentElement;
  const event = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...props });
  let heard = false;
  const hear = ev => { heard = ev === event; };
  parent.addEventListener('keydown', hear);
  target.dispatchEvent(event);
  parent.removeEventListener('keydown', hear);
  deepEqual([event.defaultPrevented, heard], [false, true], JSON.stringify({ key, ...props }));
}

test('Escape before the first letter keeps the Heading', async t => {
  const me = await start(t, 'heading');
  passes(me, 'Escape');
  await me.key('O');
  await me.key('p');
  await me.answer();
  await me.type('en');
  await me.key('Escape');
  await me.settle();
  deepEqual(words(me.editor.section), written);
});

for (const key of [' ', 'Enter']) test(`${key === ' ' ? 'Space' : key} stays with + Block`, async t => {
  const me = await start(t, 'quote');
  passes(me, key);
  await me.key('O');
  passes(me, key);
  await me.key('p');
  await me.answer();
  deepEqual(me.caret(), ['quote-block-1', 'Op', 2, 2]);
});

for (const name of ['Tab', 'Shift+Tab', 'Escape']) {
  test(`${name} stays free without an answer`, async t => {
    const me = await waiting(t, 'quote');
    if (name === 'Shift+Tab') passes(me, 'Tab', { shiftKey: true });
    else passes(me, name);
    equal(me.waiting(), 1);
  });
}

test('The Quote keeps its letters when focus leaves + Block', async t => {
  const me = await waiting(t, 'quote');
  const other = view.document.createElement('button');
  view.document.body.append(other);
  other.focus();
  for (const key of [' ', 'Enter', 'x']) passes(me, key);
  await me.settle();
  equal(me.box(), other);
  deepEqual(words(me.editor.section), ['Draft', 'Another paragraph', 'Op']);
});

test('Tab before typing keeps the words named on refusal', async t => {
  const me = await start(t, 'paragraph');
  passes(me, 'Tab');
  const trigger = me.box(), field = view.document.createElement('textarea');
  view.document.body.append(field);
  field.focus();
  await me.type('Elsewhere');
  trigger.focus();
  await me.key('O');
  const paste = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { getData: () => 'p!' } });
  trigger.dispatchEvent(paste);
  await me.key('Backspace');
  me.fail('refused');
  await me.answer();
  equal(field.value, 'Elsewhere');
  match(me.editor.textContent, /Not written: “Op”/);
});

test('Alt shortcuts pass and Option and AltGr type', async t => {
  const me = await start(t, 'paragraph');
  const platform = value => Object.defineProperty(view.navigator, 'platform', { configurable: true, value });
  t.after(() => { delete view.navigator.platform; });
  platform('Win32');
  passes(me, 'f', { altKey: true });
  passes(me, 'ArrowLeft', { altKey: true });
  await me.key('@', { altKey: true, ctrlKey: true, modifierAltGraph: true });
  platform('MacIntel');
  passes(me, 'Backspace', { altKey: true });
  await me.key('å', { altKey: true });
  await me.answer();
  deepEqual(me.caret(), ['paragraph-block-1', '@å', 2, 2]);
});

test('A replacement page never names the old words', async t => {
  const me = await waiting(t, 'heading');
  me.editor.section = me.editor.section;
  // The previous answer's listener is still mounted until the next microtask.
  const key = new view.KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
  me.box().dispatchEvent(key);
  await quiet();
  doesNotMatch(me.editor.textContent, /“Op|Not written/);
  equal(key.defaultPrevented, false);
  await me.answer();
  doesNotMatch(me.editor.textContent, /“Op|Not written/);
  deepEqual(words(me.editor.section), written.slice(0, 2));
});
