import { deepEqual, equal, match, ok, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { createBlockInspector } from '../src/chrome/block-inspector.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { initialPage, service } from '../test-support/field-flow-service.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';
import { add, at, doc, key, type } from '../test-support/insert-letters.mjs';

for (const kind of ['heading', 'paragraph', 'quote']) {
  test(kind + ': write across acceptance, save, reopen, undo and redo each step', async () => {
    const { editor, before, id, yes, words } = add(kind);
    type('Open');
    deepEqual(editor.section, before);
    await yes();
    const added = editor.section;
    equal(at().closest('[data-block-id]').dataset.blockId, id);
    deepEqual([at().value, at().selectionStart, at().selectionEnd], ['Open', 4, 4]);
    type(' now');
    key('Escape');
    await quiet();
    const written = editor.section, { store } = service();
    equal(words(), 'Open now');
    await store.save({ ...await store.load(), section: written });
    equal(words((await store.load()).section), 'Open now');
    for (const [step, want] of [['undo', added], ['undo', before], ['redo', added], ['redo', written]]) {
      ok(editor[step]());
      await quiet();
      deepEqual(editor.section, want);
    }
  });

  for (const focus of ['p1', 'h1']) test(kind + ': return to ' + focus + ' and keep typing', async () => {
    const { editor, yes, words } = add(kind);
    if (focus === 'p1') type('Open');
    editor.focusBlock(focus);
    key('Enter');
    type('abc');
    await yes();
    equal(at().closest('[data-block-id]').dataset.blockId, focus);
    type('d');
    equal(at().value, (focus === 'p1' ? 'Another paragraph' : 'Draft') + 'abcd');
    if (focus === 'p1') equal(words(), 'Open');
    key('Escape');
    await quiet();
  });

  for (const reason of ['refusal', 'error']) test(kind + ': ' + reason + ' names lost letters', async () => {
    const { gate, note, before, editor, sent } = add(kind);
    type('Open');
    if (reason === 'refusal') gate.reject({ status: 403, message: 'Refused' });
    else gate.reject(new Error('Offline'));
    await quiet();
    deepEqual(editor.section, before);
    equal(sent.length, 1);
    match(note(), /Not written: “Open”/);
    match(editor.querySelector('[role=alert]').textContent, /Could not add .+ (Refused|Offline)/);
  });

  test(kind + ': immediate acceptance still selects the sample', async () => {
    const { words } = add(kind, true);
    ok(words());
    deepEqual([at().value, at().selectionStart, at().selectionEnd], [words(), 0, words().length]);
    type('Today');
    key('Escape');
    await quiet();
    equal(words(), 'Today');
  });
}

test('letters before leaving go to the heading, later letters stay in the panel', async () => {
  const { editor, yes, words } = add('heading');
  type('One');
  const { panel, sync } = createBlockInspector(doc, { onPatch() {} });
  doc.body.append(panel);
  sync({ block: editor.section.blocks[1] });
  const field = [...panel.querySelectorAll('textarea')].find(el => el.value === 'Another paragraph');
  field.focus();
  field.select();
  type('Two');
  await yes();
  equal(at(), field);
  type('!');
  equal(field.value, 'Two!');
  equal(words(), 'One');
});

test('commands and composition keys pass through, only the finished composition is kept', async () => {
  const { yes } = add('paragraph');
  type('A');
  for (const name of ['Escape', 'ArrowDown', 'Tab', 'Enter', 'Dead', 'e']) ok(key(name));
  for (const props of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true },
    { keyCode: 229 }]) ok(key('x', props));
  at().dispatchEvent(new view.CompositionEvent('compositionstart'));
  ok(key('k'));
  ok(key('👩‍💻'));
  at().dispatchEvent(new view.CompositionEvent('compositionend', { data: 'か' }));
  type(' 😀');
  await yes();
  equal(at().value, 'Aか 😀');
  key('Escape');
  await quiet();
});

test('a second choice while busy cannot take the first letters', async () => {
  const { yes, choose, words, sent, editor } = add('heading');
  type('First');
  choose('quote');
  const there = at();
  await yes();
  equal(at(), there);
  equal(words(), 'First');
  equal(editor.section.blocks.length, 3);
  equal(sent.length, 2);
});

test('read-only before acceptance keeps the starter and names the letters', async () => {
  const { editor, yes, words, note, sent } = add('heading');
  type('Open');
  editor.readOnly = true;
  await yes();
  equal(words(), 'Write a heading');
  equal(sent.length, 1);
  match(note(), /Not written: “Open”/);
});

test('another revision wins before acceptance', async () => {
  const { gate, before, editor, note } = add('heading');
  type('Mine');
  gate.reject({ status: 412, message: 'A newer revision' });
  await quiet();
  deepEqual(editor.section, before);
  match(note(), /Not written: “Mine”/);
});

test('a replaced page gets no letters, even with the same block id', async () => {
  const { editor, id, yes, words, note } = add('heading');
  type('Mine');
  const other = initialPage().sections[0];
  other.blocks.push({ id, type: 'heading', heading: 'Theirs', level: 2 });
  editor.section = other;
  await yes();
  equal(words(), 'Theirs');
  match(note(), /Not written: “Mine”/);
});

test('no typing before acceptance leaves the sample selected', async () => {
  const { yes, words, sent } = add('quote');
  await yes();
  equal(words(), 'Add a quotation');
  deepEqual([at().value, at().selectionStart, at().selectionEnd], [words(), 0, words().length]);
  key('Escape');
  await quiet();
  equal(sent.length, 1);
});

test('Enter in search, then a slow answer for both the heading and its words', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { editor, yes, words, sent } = add('heading', false, true);
  const next = Promise.withResolvers();
  editor.accept = ops => {
    sent.push(ops);
    return sent.length === 2 ? next.promise : { rev: '3', field_revs: {} };
  };
  type('First');
  editor.focusBlock('p1');
  key('Enter');
  type(' A');
  await yes();
  equal(sent.length, 2);
  type('B');
  next.resolve({ rev: '2', field_revs: {} });
  await quiet();
  t.mock.timers.tick(30);
  await quiet();
  equal(words(), 'First');
  equal(at().value, 'Another paragraph AB');
  type('C');
  equal(at().value, 'Another paragraph ABC');
  key('Escape');
  await quiet();
  equal(editor.section.blocks[1].text, 'Another paragraph ABC');
});

test('a click away ends capture even if focus stays on the trigger', async () => {
  const { yes, words } = add('quote');
  const opener = at();
  type('Before');
  doc.body.dispatchEvent(new view.Event('pointerdown', { bubbles: true }));
  ok(key('x'));
  await yes();
  equal(at(), opener);
  equal(words(), 'Before');
});

test('a newer saved draft keeps its version and the editor keeps mine', async () => {
  const backend = service(), base = await backend.store.load();
  const { editor, yes, words } = add('paragraph');
  type('Mine');
  await yes();
  key('Escape');
  await quiet();
  backend.page.sections[0].blocks[1].text = 'Theirs';
  backend.fail(412);
  await rejects(backend.store.save({ ...base, section: editor.section }), { name: 'DraftConflict' });
  equal(backend.page.sections[0].blocks[1].text, 'Theirs');
  equal(words(), 'Mine');
});

test('click back inside the selected paragraph and type at that point', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { editor, yes, words } = add('heading');
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  type('First');
  await mouse(view, quiet).click(canvas.querySelector('[data-block-id=p1]').firstElementChild,
    placeOf(canvas, 'p1', 7));
  type(' new');
  await yes();
  t.mock.timers.tick(30);
  await quiet();
  equal(at().closest('[data-block-id]').dataset.blockId, 'p1');
  type('er');
  equal(at().value, 'Another newer paragraph');
  equal(words(), 'First');
  key('Escape');
  await quiet();
});

test('cancelling a dead key leaves the next word intact', async () => {
  const { yes } = add('heading');
  ok(key('Dead'));
  ok(key('Escape'));
  type('Open');
  await yes();
  equal(at().value, 'Open');
  key('Escape');
  await quiet();
});
