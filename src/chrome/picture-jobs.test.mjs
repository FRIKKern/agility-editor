// What the author can do while a chosen picture is read, made smaller or waits for a save: choose another file, write,
// begin an address, delete, undo, fill the page or leave. The last thing chosen wins, and nothing is lost in silence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { mount, picture, PIXEL, sources, START, url } from '../../test-support/picture-panel.mjs';
import { MOVING_HELD, PAGE_FULL, tooManyPixels } from './image-file.js';
import { CHANGED, SAME, STOPPED } from './picture-jobs.js';

test('the last file chosen wins, whichever is ready first', async () => {
  const i = mount(), one = await i.choose(picture(1)), two = await i.choose(picture(2));
  await i.open(two);
  await i.open(one);
  assert.deepEqual(sources(i), [url(picture(2))]);
  const j = mount(), first = await j.choose(picture(1)), second = await j.choose(picture(2));
  await j.open(first);
  await j.open(second);
  assert.deepEqual(sources(j), [url(picture(2))]);
});

test('while the editor takes no steps: the last file wins, and nothing is tried until it does', async () => {
  const i = mount();
  i.editor.readOnly = true;
  await i.open(await i.choose(picture(1)));
  await i.open(await i.choose(picture(2)));
  await setTimeout(450);
  assert.deepEqual(i.tried, [], 'an edit tried now would apply the panel’s other fields later');
  assert.match(i.said(), /Getting/);
  i.editor.readOnly = false;
  await setTimeout(450);
  assert.deepEqual(sources(i), [url(picture(2))]);
  await setTimeout(450);
  assert.equal(i.tried.length, 1, 'the first file never comes after it');
});

test('a picture that changed meanwhile is left alone, also when it changed while it waited', async () => {
  for (const save of [false, true]) {
    const i = mount(), at = await i.choose(picture(1));
    i.editor.readOnly = save;
    if (save) await i.open(at);
    i.set(START.map((block) => block.id === 'img' ? { ...block, src: '/undone.png' } : block));
    if (!save) await i.open(at);
    i.editor.readOnly = false;
    await setTimeout(250);
    assert.deepEqual([i.calls, i.said()], [[], CHANGED]);
  }
});

test('a deleted block takes its picture with it, and says nothing when an undo brings the block back', async () => {
  const i = mount(), at = await i.choose(picture(1));
  i.set(START.slice(1));
  await i.open(at);
  i.set(START);
  assert.deepEqual([i.calls, i.said()], [[], '']);
});

test('with another block selected the picture goes where it was chosen, and two at once find their own', async () => {
  const i = mount(), one = await i.choose(picture(1));
  i.select('two');
  await i.choose(picture(2));
  await i.open(one);
  await i.open(one + 1); // they are opened one at a time
  assert.deepEqual([i.block('img').src, i.block('two').src], [url(picture(1)), url(picture(2))]);
  assert.deepEqual([i.block('img').alt, i.block('two').alt], ['', '']);
});

test('a page that filled up meanwhile gets nothing over its limit', async () => {
  const i = mount(), at = await i.choose(picture(1));
  i.editor.readOnly = true;
  await i.open(at);
  i.room(0);
  i.editor.readOnly = false;
  await setTimeout(300);
  await i.open(at + 1); // it is made ready once more, for the room that is left
  assert.deepEqual([i.calls, i.said()], [[], PAGE_FULL]);
});

test('words written for the new picture meanwhile are kept, in the field or already applied', async () => {
  const typed = mount(), at = await typed.choose(picture(1));
  typed.type('alt', 'A new boat');
  await typed.open(at);
  assert.deepEqual(typed.calls, [{ op: 'patch-block', id: 'img', set: { src: url(picture(1)), alt: 'A new boat' } }]);

  const i = mount(), next = await i.choose(picture(1));
  for (const [name, value] of [['alt', 'A new boat'], ['caption', 'At sea']]) {
    const input = i.type(name, value);
    input.dispatchEvent(new i.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }
  assert.equal(i.block().alt, 'A new boat', 'applied before the picture is ready');
  await i.open(next);
  assert.deepEqual(i.block(), { ...START[0], src: url(picture(1)), alt: 'A new boat', caption: 'At sea' });

  // Undone again, they are the old picture's words once more.
  const undone = mount(), last = await undone.choose(picture(1));
  undone.type('alt', 'A new boat').dispatchEvent(new undone.window.KeyboardEvent('keydown', { key: 'Enter' }));
  undone.set(START);
  await undone.open(last);
  assert.equal(undone.block().alt, '');
});

test('an address begun meanwhile stops the picture, and says so', async () => {
  const i = mount(), at = await i.choose(picture(1));
  i.type('src', '/ne');
  assert.equal(i.said(), STOPPED);
  i.type('src', '/new.png');
  await i.open(at);
  assert.deepEqual([i.calls, i.said()], [[], STOPPED]);
});

test('leaving asks first while a picture is on its way, and not after', async () => {
  const i = mount();
  assert.equal(i.leave(), false);
  const at = await i.choose(picture(1));
  assert.equal(i.leave(), true);
  await i.open(at);
  assert.equal(i.leave(), false);
  await i.open(await i.choose(picture(1)));
  assert.deepEqual([i.calls.length, i.said()], [1, SAME], 'the same file again changes nothing');
});

test('too many pixels are refused before the browser opens anything, and a moving one never stops', async () => {
  const i = mount(), huge = Buffer.from(PIXEL);
  huge.writeUInt32BE(25000, 16);
  huge.writeUInt32BE(25000, 20);
  assert.equal(await i.choose(huge, 'huge.png'), -1);
  assert.deepEqual([i.said(), i.opened(), i.calls], [tooManyPixels('huge.png', 25000, 25000), 0, []]);
  // Two frames, and a control part longer than it may be.
  const frame = '2c0000000001000100000202440100';
  const twice = Buffer.from(`47494638396101000100800000000000ffffff${frame}21f905000000000000${frame}3b`, 'hex');
  assert.equal(await i.choose(twice, 'moves.gif', 'image/gif'), -1);
  assert.deepEqual([i.said(), i.opened(), i.calls], [MOVING_HELD, 0, []]);
});
