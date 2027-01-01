import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY, field, SRC, story } from '../test-support/first-picture-app.mjs';
import { quiet } from '../test-support/held-saves.mjs';

const first = { ...EMPTY, src: '/pond.png', alt: 'A pond', caption: 'Spring' };
const middle = { ...first, src: '/path.png', alt: '' };
const use = 'Use the old description', keep = 'Keep caption', caption = [keep, 'Remove caption'];
const offers = [use, ...caption];
const buttons = () => [...field('alt').closest('[data-block-type]').querySelectorAll(
  '[data-slot=agility-picture-note] ui-button')].filter(b => !b.closest('[hidden], [disabled]'));
const shown = () => buttons().map(b => b.getAttribute('aria-label'));

async function press(name) {
  const button = buttons().find(b => b.getAttribute('aria-label') === name);
  ok(button, name);
  button.querySelector('[data-slot=button]').click();
  await quiet();
}

async function write(p, name, text) {
  await p.write(name, text);
  await p.leave(name);
}

for (const contract of ['0.1', '0.2']) test(contract + ' Undo and Redo bring back each picture’s questions', async t => {
  const p = await story(t, first, { contract });
  const check = (block, names) => {
    deepEqual(p.now(), block);
    deepEqual(shown(), names);
  };
  await write(p, 'src', middle.src);
  check(middle, offers);
  if (contract === '0.1') await write(p, 'src', '/gate.png');
  else await p.bring('chosen');
  const last = { ...middle, src: contract === '0.1' ? '/gate.png' : SRC };
  check(last, caption);
  for (const [side, block, names] of [
    ['undo', middle, offers], ['undo', first, []], ['redo', middle, offers], ['redo', last, caption],
  ]) {
    p[side]();
    await quiet();
    check(block, names);
  }
  await p.settle();
});

test('the same address twice has two different old descriptions and only one kept caption', async t => {
  const p = await story(t, first);
  await write(p, 'src', middle.src);
  await press(keep);
  await write(p, 'src', '/hill.png');
  await write(p, 'alt', 'A hill');
  await p.settle(); // Until it is saved, the description stays in the field.
  await write(p, 'src', middle.src);
  deepEqual(shown(), offers);
  await press(use);
  equal(p.now().alt, 'A hill');
  for (let i = 0; i < 4; i++) { p.undo(); await quiet(); }
  deepEqual(p.now(), middle);
  deepEqual(shown(), [use]);
  await press(use);
  equal(p.now().alt, first.alt);
  await p.settle();
});

test('a replacement block with the same id and address gets no offer, even after Redo', async t => {
  const p = await story(t, first, { contract: '0.1' });
  await write(p, 'src', middle.src);
  deepEqual(shown(), offers);
  ok(p.editor.apply([{ op: 'remove-block', id: first.id },
    { op: 'insert-after', afterId: 'p1', block: { ...middle, caption: 'Autumn' } }]));
  await quiet();
  equal(p.now().caption, 'Autumn');
  deepEqual(shown(), []);
  p.undo();
  await quiet();
  deepEqual(p.now(), middle);
  deepEqual(shown(), offers);
  p.redo();
  await quiet();
  equal(p.now().caption, 'Autumn');
  deepEqual(shown(), []);
  await p.settle();
});

test('an unanswered or refused address leaves the current picture’s offer in place', async t => {
  const p = await story(t, first, { late: true });
  await write(p, 'src', middle.src);
  await p.answer();
  deepEqual(shown(), offers);
  await write(p, 'src', '/rain.png');
  equal(p.waits(), 1);
  deepEqual(p.now(), middle);
  deepEqual(shown(), offers);
  await p.answer(true);
  deepEqual(p.now(), middle);
  deepEqual(shown(), offers);
  await press(use);
  equal(p.waits(), 1, 'Use the old description sends the words for the picture still on the page');
  await p.answer();
  equal(p.stored().alt, first.alt);
  await p.settle();
});

test('a new use of an address by the app has no offer from a previous visit', async t => {
  const p = await story(t, first, { contract: '0.1' });
  await write(p, 'src', middle.src);
  deepEqual(shown(), offers);
  const restore = p.editor.checkpoint();
  for (const src of ['/ridge.png', middle.src]) {
    ok(p.editor.apply({ op: 'patch-block', id: first.id, set: { src } }));
    await quiet();
    equal(p.now().src, src);
    deepEqual(shown(), []);
  }
  ok(restore());
  await quiet();
  deepEqual(p.now(), middle);
  deepEqual(shown(), offers);
  p.editor.section = p.editor.section;
  p.editor.focusBlock(first.id);
  await quiet();
  deepEqual(p.now(), middle);
  deepEqual(shown(), []);
  await p.settle();
});

for (const name of ['alt', 'caption']) test(`a checkpoint with another block at the same id keeps a pending ${name}`,
  async t => {
    const paragraph = { id: first.id, type: 'paragraph', text: 'Walk' };
    const p = await story(t, paragraph, { contract: '0.1' });
    const back = p.editor.checkpoint();
    ok(p.editor.apply([{ op: 'remove-block', id: first.id },
      { op: 'insert-after', afterId: 'p1', block: { ...first, alt: '', caption: '' } }]));
    await quiet();
    await write(p, 'src', middle.src);
    await p.settle();
    await p.write(name, 'Mine');
    const picture = p.editor.checkpoint();
    for (const restore of [back, picture]) {
      ok(restore());
      await quiet();
      deepEqual([field(name).value, p.warns()], ['Mine', true]);
    }
    equal(p.now()[name], '');
  });

test('restoring a rich caption leaves unapplied words in the field', async t => {
  const rich = [{ type: 'text', text: 'Spring' }];
  const p = await story(t, { ...first, caption: rich }, { contract: '0.1' });
  const back = p.editor.checkpoint();
  ok(p.editor.apply({ op: 'patch-block', id: first.id, set: { caption: '' } }));
  await quiet();
  await write(p, 'src', middle.src);
  await p.settle();
  await p.write('caption', 'Mine');
  ok(back());
  await quiet();
  deepEqual(p.now().caption, rich);
  deepEqual([field('caption').value, p.warns(), shown()], ['Mine', true, []]);
});

for (const pending of [false, true]) test('restoring a description removes the offer at the same address'
  + (pending ? ' with a pending caption' : ''), async t => {
    const p = await story(t, first, { contract: '0.1' });
    await write(p, 'src', middle.src);
    await write(p, 'alt', 'A path');
    await p.settle();
    const back = p.editor.checkpoint();
    p.undo();
    await quiet();
    if (pending) await p.write('caption', 'Mine');
    deepEqual(shown(), pending ? [use] : offers);
    ok(back());
    await quiet();
    equal(p.now().alt, 'A path');
    deepEqual(shown(), pending ? [] : caption);
    if (pending) equal(field('caption').value, 'Mine');
    await p.settle();
  });
