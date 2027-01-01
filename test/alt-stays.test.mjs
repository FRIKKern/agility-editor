import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { NO_DESCRIPTION, OLD_DESCRIPTION } from '../src/chrome/picture-words.js';
import { EMPTY, field, SRC, story } from '../test-support/first-picture-app.mjs';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { file, pictures } from '../test-support/new-picture.mjs';
import { pageWith } from '../test-support/old-words.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const start = { ...EMPTY, src: '/old.png', alt: 'Before' };
const words = 'The <pier> at dawn';
const notes = () => [...field('alt').closest('ui-field').querySelectorAll('[role=status]')]
  .filter(note => !note.hidden).map(note => note.querySelector('p').textContent);

async function page(t) {
  const panels = [{ id: 'block-inspector', mount: mountBlockInspector }];
  const me = pictures(t, await own(t, panels, { section: pageWith(start) }));
  me.replaces();
  me.editor.focusBlock('img');
  await quiet();
  return me;
}

async function apply(name, value) {
  const input = field(name);
  input.focus();
  input.value = value;
  input.dispatchEvent(new view.Event('input', { bubbles: true }));
  input.blur();
  await quiet();
}

for (const way of ['Image URL', 'Choose image']) {
  test(way + ' keeps the description written while the save is waiting', async t => {
    const me = await page(t);
    await apply('caption', 'Before sunrise');
    equal(me.waiting(), 1);
    await apply('alt', words);
    await me.answer(); // The caption was saved, but the description is in the next save.
    const before = { ...start, caption: 'Before sunrise', alt: words };
    deepEqual(me.block('img'), before);
    equal(me.waiting(), 1);
    if (way === 'Image URL') await apply('src', '/new.png');
    else {
      const open = me.slow(), pick = field('alt').closest('[data-block-type]').querySelector('input[type=file]');
      pick.files = [file()];
      pick.dispatchEvent(new view.Event('change', { bubbles: true }));
      await open();
    }
    const after = { ...before, src: way === 'Image URL' ? '/new.png' : SRC };
    const check = () => {
      deepEqual(me.block('img'), after);
      equal(field('alt').value, words);
      equal(me.editor.querySelector('[data-block-id=img] img').alt, words);
      deepEqual(notes(), [OLD_DESCRIPTION]);
    };
    check();
    me.undo();
    await quiet();
    deepEqual(me.block('img'), before);
    deepEqual(notes(), []);
    me.redo();
    await quiet();
    check();
    const keep = field('alt').closest('ui-field').querySelector('[aria-label="Keep description"] [data-slot=button]');
    ok(keep);
    keep.click();
    await quiet();
    deepEqual(notes(), []);
    await me.settle();
    deepEqual(me.stored().blocks.find(block => block.id === 'img'), after);
  });
}

test('a late refusal leaves the old picture, then a yes takes just the address', async t => {
  const me = await story(t, start, { late: true });
  await apply('alt', words);
  await me.answer();
  await apply('src', '/no.png');
  await me.answer(true);
  deepEqual(me.block('img'), { ...start, alt: words });
  deepEqual(notes(), []);
  await apply('src', '/yes.png');
  await me.answer();
  deepEqual(me.sent, [{ alt: words }, { src: '/yes.png' }]);
  deepEqual(me.stored(), { ...start, src: '/yes.png', alt: words });
  deepEqual(notes(), [OLD_DESCRIPTION]);
  await me.settle();
});

test('once the description is saved a different picture still needs its own', async t => {
  const me = await page(t);
  await apply('alt', words);
  await me.settle();
  equal(me.stored().blocks.find(block => block.id === 'img').alt, words);
  await apply('src', '/other.png');
  deepEqual(me.block('img'), { ...start, src: '/other.png', alt: '' });
  deepEqual(notes(), [NO_DESCRIPTION]);
  await me.settle();
});
