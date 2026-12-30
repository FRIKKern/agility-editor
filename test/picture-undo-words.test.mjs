import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { fieldFlow } from '../src/chrome/field-flow.js';
import { NO_DESCRIPTION, OLD_CAPTION, OLD_DESCRIPTION } from '../src/chrome/picture-words.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';
import { file } from '../test-support/new-picture.mjs';
import { START } from '../test-support/picture-panel.mjs';

const first = START[0], middle = { ...first, src: '/middle.png', alt: '' };
const last = { ...middle, src: '/last.png' };
const use = 'Use the old description', keep = 'Keep caption';
const ask = [NO_DESCRIPTION], caption = [OLD_CAPTION, keep, 'Remove caption'];
const both = [[...ask, use], caption];

async function page(t, options = { contract: '' }) {
  const me = await story(t, first, options), { editor } = me;
  const panel = field('src').closest('[data-block-type]');
  async function write(name, value) {
    await me.write(name, value);
    await me.leave(name);
  }
  async function press(label) {
    const button = panel.querySelector(`ui-button[aria-label="${label}"]:not([disabled]) [data-slot=button]`);
    ok(button && !button.closest('[hidden]'), label);
    button.click();
    await quiet();
  }
  async function check(block, steps, notes) {
    await quiet();
    deepEqual(editor.selected, [block.id]);
    deepEqual(me.block(block.id), block);
    equal(editor[STANDALONE_HISTORY]().steps('undo').length, steps);
    equal(panel.hidden, false);
    deepEqual([field('alt').value, field('caption').value], [block.alt, block.caption]);
    deepEqual([...panel.querySelectorAll('[data-slot=agility-picture-note]:not([hidden])')].map(note =>
      [note.querySelector('p').textContent, ...[...note.querySelectorAll('ui-button:not([disabled])')]
        .filter(button => !button.closest('[hidden]')).map(button => button.getAttribute('aria-label'))]), notes);
  }
  return { ...me, write, press, check };
}

test('two changes, Undo twice and Redo twice bring each picture back with its questions', async t => {
  const p = await page(t);
  await p.check(first, 0, []);
  await p.write('src', middle.src);
  await p.check(middle, 1, both);
  await p.write('src', last.src);
  await p.check(last, 2, [ask, caption]);
  p.undo();
  await p.check(middle, 1, both);
  p.undo();
  await p.check(first, 0, []);
  p.redo();
  await p.check(middle, 1, both);
  p.redo();
  await p.check(last, 2, [ask, caption]);
  await p.settle();
});

test('new words and a return to the same address never borrow an earlier offer', async t => {
  const p = await page(t), named = { ...middle, alt: 'A blue hull' };
  await p.write('src', middle.src);
  await p.write('alt', named.alt);
  await p.check(named, 2, [caption]);
  await p.write('src', last.src);
  await p.check(last, 3, both);
  await p.write('src', middle.src);
  await p.check(middle, 4, [ask, caption]);
  p.undo();
  await p.check(last, 3, both);
  await p.press(use);
  await p.check({ ...last, alt: named.alt }, 4, [caption]);
  p.undo();
  await p.check(last, 3, both);
  p.undo();
  await p.check(named, 2, [caption]);
  p.undo();
  await p.check(middle, 1, both);
  await p.press(use);
  await p.check({ ...middle, alt: first.alt }, 2, [caption]);
  await p.settle();
});

test('keeping the caption and undoing the description survive a change of selection', async t => {
  const two = { ...middle, id: 'two' };
  const p = await page(t, { contract: '', more: [two] });
  await p.write('src', middle.src);
  await p.press(keep);
  await p.press(use);
  await p.check({ ...middle, alt: first.alt }, 2, []);
  p.undo();
  await p.check(middle, 1, [[...ask, use]]);
  await p.write('src', last.src);
  p.editor.focusBlock('two');
  await p.check(two, 2, [ask]);
  p.editor.focusBlock('img');
  await p.check(last, 2, [ask, caption]);
  p.undo();
  await p.check(middle, 1, [[...ask, use]]);
  await p.settle();
});

test('another block with the same id and address has no offer', async t => {
  const p = await page(t);
  await p.write('src', middle.src);
  await p.check(middle, 1, both);
  const afterId = p.editor.section.blocks.find(b => b.id !== 'img').id;
  ok(p.editor.apply([{ op: 'remove-block', id: 'img' }, { op: 'insert-after', afterId, block: middle }]));
  await p.check(middle, 2, [ask]);
  p.undo();
  await p.check(middle, 1, both);
  p.redo();
  await p.check(middle, 2, [ask]);
  await p.settle();
});

test('putting the same page back starts without offers', async t => {
  const p = await page(t);
  await p.write('src', middle.src);
  await p.check(middle, 1, both);
  await p.settle();
  p.editor.section = p.editor.section;
  p.editor.focusBlock('img');
  await p.check(middle, 0, [ask]);
});

test('a late refusal leaves the accepted picture and its questions alone', async t => {
  const p = await page(t, { late: true });
  await p.write('src', middle.src);
  await p.answer(false, 0);
  await p.check(middle, 1, both);
  await p.write('src', last.src);
  await p.answer(true, 0);
  deepEqual(p.stored(), middle);
  await p.check(middle, 1, both);
});

test('an accepted file and a later address, with Undo and Redo under contract 0.2', async t => {
  const p = await page(t, { contract: '0.2' }), chosen = { ...middle, src: SRC };
  const input = field('src').closest('[data-block-type]').querySelector('input[type=file]');
  const accepted = new Promise(done => p.editor.addEventListener('bp-agility:ops', done, { once: true }));
  input.files = [file()];
  input.dispatchEvent(new view.Event('change', { bubbles: true }));
  await accepted;
  await p.check(chosen, 1, both);
  await p.press('Use a web address');
  await p.write('src', last.src);
  await p.check(last, 2, [ask, caption]);
  p.undo();
  await p.check(chosen, 1, both);
  p.redo();
  await p.check(last, 2, [ask, caption]);
  deepEqual(p.stored(), last);
  deepEqual(p.sent, [{ src: SRC, alt: '' }, { src: last.src }, { src: SRC }, { src: last.src }]);
});

test('a press on the old offer cannot replace a description that just arrived', async t => {
  const p = await page(t), alt = 'The new boat';
  await p.write('src', middle.src);
  await p.check(middle, 1, both);
  const button = field('alt').closest('ui-field').querySelector(`[aria-label="${use}"] [data-slot=button]`);
  ok(p.editor.apply({ op: 'patch-block', id: 'img', set: { alt } }));
  button.click();
  await p.check({ ...middle, alt }, 2, [caption]);
  await p.settle();
});

test('an unchanged address and a text replacement leave the picture in place', async t => {
  const p = await page(t);
  await p.write('src', middle.src);
  ok(p.editor.apply({ op: 'patch-block', id: 'img', set: { src: middle.src } }));
  await p.check(middle, 2, both);
  ok(p.editor.apply({ op: 'patch-block', id: 'img', patch: { caption: 'The harbour' } }));
  await p.check({ ...middle, caption: 'The harbour' }, 3, [[...ask, use]]);
  p.undo();
  await p.check(middle, 2, both);
  p.undo();
  await p.check(middle, 1, both);
  await p.settle();
});

test('keeping pictures from fields at reused addresses cannot revive the first offer', async t => {
  const p = await page(t);
  await p.write('src', middle.src);
  await p.check(middle, 1, both);
  const fields = [last, middle].map((_, i) => ({ name: 'photo' + i, title: 'Photo ' + i, type: 'image' }));
  p.editor.fields = fields;
  p.editor.values = { photo0: { src: last.src, alt: '' }, photo1: { src: middle.src, alt: '' } };
  const flow = fieldFlow(p.editor, fields);
  for (const field of fields) {
    ok(flow.pick('img', field, false));
    ok(flow.stop('img'));
  }
  await p.check({ ...middle, content: { src: middle.src, alt: '' } }, 5, [ask]);
  for (let n = 0; n < 4; n++) p.undo();
  await p.check(middle, 1, both);
  await p.settle();
});

test('Undo on a new page cannot bring back the previous page’s offer', async t => {
  const p = await page(t), { editor } = p;
  await p.write('src', middle.src);
  await p.check(middle, 1, both);
  await p.settle();
  const next = editor.section, other = { ...middle, caption: 'Unrelated' };
  next.id = 'another-page';
  next.blocks = next.blocks.map(block => block.id === middle.id ? other : block);
  editor.section = next;
  await quiet();
  await p.settle();
  deepEqual(editor.selected, []);
  ok(editor.apply({ op: 'patch-block', id: 'img', set: { src: last.src } }));
  await quiet();
  equal(p.now().src, last.src);
  p.undo();
  await quiet();
  editor.focusBlock('img');
  await p.check(other, 0, [ask]);
});

test('restoring a checkpoint with a replacement block leaves the original offer behind', async t => {
  const p = await page(t), { editor } = p;
  await p.write('src', middle.src);
  await p.write('src', last.src);
  const afterId = editor.section.blocks.find(b => b.id !== 'img').id;
  const other = { ...middle, caption: 'Unrelated' };
  ok(editor.apply([{ op: 'remove-block', id: 'img' }, { op: 'insert-after', afterId, block: other }]));
  await p.check(other, 3, [ask]);
  await p.settle();
  const restore = editor.checkpoint();
  p.undo();
  await quiet();
  p.undo();
  await quiet();
  await p.settle();
  deepEqual(p.now(), middle);
  ok(restore());
  await quiet();
  editor.focusBlock('h1');
  await quiet();
  editor.focusBlock('img');
  await p.check(other, 3, [ask]);
});

for (const settles of [true, false]) {
  test(`a restored description isn't replaced by the old one, ${settles ? 'saved' : 'not saved'} on the way`,
    async t => {
      const p = await page(t), { editor } = p, done = async () => { await quiet(); if (settles) await p.settle(); };
      const offer = () => [...view.document.querySelectorAll(`ui-button[aria-label="${use}"]:not([disabled])`)]
        .filter(button => !button.closest('[hidden]'));
      await p.write('src', middle.src);
      await done();
      await p.write('alt', 'The new boat');
      await p.settle();
      const restore = editor.checkpoint();
      p.undo();
      await done();
      await p.write('src', last.src);
      await done();
      p.undo();
      await p.settle();
      equal(offer().length, 1);
      const [button] = offer();
      ok(restore());
      // Pressed before the panel has looked again: nothing happens to the page.
      button.querySelector('[data-slot=button]').click();
      equal(p.now().alt, 'The new boat');
      await quiet();
      deepEqual(offer(), []);
      equal(p.now().alt, 'The new boat');
      editor.focusBlock('h1');
      await quiet();
      editor.focusBlock('img');
      await quiet();
      deepEqual(offer(), []);
      equal(field('alt').value, 'The new boat');
    });
}

test('a restored checkpoint asks again only about words the author has not kept', async t => {
  const broken = { ...first, id: 'two', src: 'javascript:alert(1)' };
  const p = await page(t, { contract: '', more: [broken] }), { editor } = p;
  const asked = async id => {
    editor.focusBlock('h1');
    await quiet();
    editor.focusBlock(id);
    await quiet();
    return [...field('src').closest('[data-block-type]')
      .querySelectorAll('[data-slot=agility-picture-note]:not([hidden]) p')].map(note => note.textContent);
  };
  await p.write('src', middle.src);
  editor.focusBlock('two');
  await quiet();
  await p.write('src', '/repaired.png');
  await p.settle();
  deepEqual(await asked('two'), [OLD_DESCRIPTION, OLD_CAPTION]);
  deepEqual(await asked('img'), [NO_DESCRIPTION, OLD_CAPTION]);
  const restore = editor.checkpoint();
  await p.press('Remove caption');
  await asked('two');
  await p.press('Keep description');
  await p.press(keep);
  ok(restore());
  await quiet();
  deepEqual(await asked('two'), []);
  deepEqual(await asked('img'), [NO_DESCRIPTION, OLD_CAPTION], 'the caption is back, and so is the question');
});
