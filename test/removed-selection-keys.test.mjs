import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { pictures } from '../test-support/new-picture.mjs';
import { quiet, slow, view } from '../test-support/slow-app.mjs';

const blocks = ['first', 'a', 'b', 'c', 'last'].map(id => ({ id, type: 'paragraph', text: id }));
const remove = id => ({ op: 'remove-block', id });
const edit = { op: 'patch-block', id: 'b', set: { text: 'new' } };

async function page(t, contract) {
  const me = await slow(t, blocks), { editor } = me;
  editor.contract = contract;
  let rev = 1;
  editor.accept = async () => ({ rev: String(++rev), field_revs: {} });
  const apply = async ops => { ok(editor.apply(ops, 'Edit')); await quiet(); };
  const words = () => Object.fromEntries(editor.section.blocks.map(b => [b.id, b.text]));
  return { ...me, apply, words };
}

async function write(me, paste) {
  if (!paste) return me.press('X');
  const ev = new view.Event('paste', { bubbles: true, cancelable: true });
  const free = me.box().dispatchEvent(Object.assign(ev, { clipboardData: { getData: () => 'X' } }));
  if (free) await me.type('X');
  await quiet();
}

for (const contract of ['0.1', '0.2']) for (const paste of [false, true]) {
  const how = contract + (paste ? ' paste' : ' type');

  for (const together of [true, false]) test(how + ' in last after ' + (together ? 'Redo' : 'Undo'), async t => {
    const me = await page(t, contract), { editor, apply, open, key, words } = me;
    editor.select(['a', 'b']);
    if (together) {
      await apply([remove('a'), edit]);
      ok(editor.undo());
      await quiet();
      equal(words().a, 'a');
    } else {
      await apply(remove('a'));
      await apply(edit);
      equal(words().b, 'new');
    }
    await open('last');
    me.box().setSelectionRange(2, 2);
    await key('z', { ctrlKey: true, shiftKey: together });
    equal(words().a, undefined);
    equal(words().b, together ? 'new' : 'b');
    await write(me, paste);
    await key('Escape');
    deepEqual([words().last, words().b], ['laXst', together ? 'new' : 'b']);
  });

  test(how + ' after Undo brings back c but the focused a is still gone', async t => {
    const me = await page(t, contract), { editor, apply, words } = me;
    ok(editor.focusBlock('a'));
    await apply(remove('a'));
    await apply(remove('c'));
    equal(words().c, undefined);
    ok(editor.undo());
    await quiet();
    equal(words().c, 'c');
    equal(words().a, undefined);
    await write(me, paste);
    match(editor.querySelector('[data-slot=agility-key-note]').textContent, /“X” was not written/);
    await me.key('ArrowDown');
    ok(me.box() === me.canvas);
  });
}

for (const contract of ['local', '0.1', '0.2']) test(contract + ': Delete after losing the focused end', async t => {
  const { editor, apply, key, caret, words } = await page(t, contract === 'local' ? '0.1' : contract);
  if (contract === 'local') {
    editor.accept = null;
    const section = editor.section, { places } = section.layout.frames.wide;
    blocks.forEach(({ id }, i) => { places[id] = { area: [i + 1, 5, i + 2, 21] }; });
    editor.section = section;
    ok(editor.focusBlock('a'));
    await key('ArrowDown', { shiftKey: true });
  } else {
    ok(editor.focusBlock('b'));
    editor.select(['a', 'b']);
  }
  deepEqual(editor.selected, ['a', 'b']);
  deepEqual(caret(), ['b']);
  await apply(remove('b'));
  equal(words().b, undefined);
  await key('Delete');
  equal(words().a, 'a');
});

test('A pasted picture needs a fresh choice after one of two blocks goes', async t => {
  const me = await slow(t, blocks), { editor } = me;
  editor.accept = null;
  const section = editor.section;
  blocks.forEach(({ id }, i) => { section.layout.frames.wide.places[id] = { area: [i + 1, 5, i + 2, 21] }; });
  editor.section = section;
  const page = pictures(t, me);
  ok(editor.focusBlock('a'));
  await me.key('ArrowDown', { shiftKey: true });
  deepEqual(editor.selected, ['a', 'b']);
  ok(editor.apply(remove('b'), 'Edit'));
  await quiet();
  deepEqual(page.ids(), ['first', 'a', 'c', 'last']);
  ok(await page.paste());
  deepEqual(page.ids(), ['first', 'a', 'c', 'last']);
  match(page.note(), /Choose a block/);
});

for (const contract of ['0.1', '0.2']) test(contract + ': opening the survivor is a new choice', async t => {
  const { editor, apply, open, press, caret } = await page(t, contract);
  editor.select(['a', 'b']);
  await apply(remove('a'));
  ok(!editor.section.blocks.some(block => block.id === 'a'));
  const gate = Promise.withResolvers();
  editor.accept = () => gate.promise;
  const block = { id: 'new', type: 'heading', level: 2, heading: 'Title' };
  ok(editor.apply([remove('c'), { op: 'insert-after', afterId: 'first', block }], 'Inserted Heading', 'new'));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await open('b');
    await press('X');
    gate.resolve({ rev: '3', field_revs: {} });
    await quiet();
    t.mock.timers.tick(60);
    await quiet();
  } finally { t.mock.timers.reset(); }
  equal(editor.section.blocks[1].heading, 'Title');
  deepEqual(caret(), ['b', 'bX', 2, 2]);
});
