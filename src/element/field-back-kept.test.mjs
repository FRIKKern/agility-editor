// A field leaves the list only with the step that brought it in. One the author kept with Stop filling stays, whatever
// later step is undone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STORED_STEPS } from '../chrome/standalone-history-store.js';
import {
  addBack, addNew, label, open, openApp, press, settle, steps, STOP,
} from '../../test-support/field-back-page.mjs';

for (const who of ['the author', 'an agent', 'the author, before a reload']) {
  test(`a field kept by “${STOP}” stays when the next step, by ${who}, is undone`, async () => {
    const page = await open();
    await press(page.editor, 'h1', STOP);
    assert.deepEqual(page.fields(), ['intro'], 'the author stopped filling, and keeps the field');
    if (who === 'an agent') await page.agent('Next step');
    else page.editor.apply(label('Next step'), 'Edited');
    await settle();
    if (who.includes('reload')) await page.load();
    assert.deepEqual([await page.take('undo'), page.text()], [['intro'], 'Return to the top']);
    assert.deepEqual([await page.take('redo'), page.text()], [['intro'], 'Next step']);
    await page.take('undo');
    assert.deepEqual(await page.take('undo'), ['intro'], 'Undo of Stop filling');
    assert.deepEqual(await page.take('undo'), [], 'Undo of Add field back');
    for (let i = 0; i < 3; i += 1) assert.deepEqual(await page.take('redo'), ['intro']);
  });
}

test('a kept field stays when the steps that brought it in are too old to be kept through a reload', async () => {
  const page = await open();
  await press(page.editor, 'h1', STOP);
  for (let n = 0; n <= STORED_STEPS; n += 1) {
    page.editor.apply(label(`Step ${n}`), 'Edited');
    await settle();
  }
  await page.load();
  assert.equal(steps(page.editor, 'undo').length, STORED_STEPS);
  assert.deepEqual(await page.take('undo'), ['intro']);
});

test('in an app, a field kept by Stop filling stays when the next step is undone', async () => {
  const { app, saved } = await openApp();
  await addBack(app.editor, 'h1', 'intro');
  await press(app.editor, 'h1', STOP);
  app.editor.apply(/** @type {any} */ (label('Next step')), 'Edited');
  app.undo();
  assert.deepEqual(await saved(), ['intro']);
  app.redo();
  assert.deepEqual(await saved(), ['intro']);
});

test('a new field too leaves only with the step that made it', async () => {
  const page = await open(), { editor } = page;
  await addNew(editor, 'a1', 'link', 'Link');
  const both = ['intro', 'link'];
  assert.deepEqual(page.fields(), both);
  await press(editor, 'a1', STOP);
  editor.apply(label('Next step'), 'Edited');
  await settle();
  assert.deepEqual(await page.take('undo'), both, 'another step');
  editor.apply({ op: 'set-block-binding', id: 'a1', field: 'link' }, 'Filled from Link');
  await settle();
  assert.deepEqual(await page.take('undo'), both, 'a second filling');
  assert.deepEqual(await page.take('undo'), both, 'Stop filling');
  assert.deepEqual(await page.take('undo'), ['intro'], 'the step that made it');
  assert.deepEqual(await page.take('redo'), both);
});

test('a field added back and kept stays when another block, filled from it, is undone', async () => {
  const page = await open();
  await press(page.editor, 'h1', STOP);
  assert.equal(page.editor.apply({ op: 'set-block-binding', id: 'a1', field: 'intro' }, 'Filled from intro'), true);
  await settle();
  assert.deepEqual(await page.take('undo'), ['intro']);
});

test('a field added back twice leaves with the first of the two steps', async () => {
  const page = await open();
  await page.take('undo');
  await page.load();
  assert.deepEqual(await page.take('redo'), [], 'nobody knows the field');
  await addBack(page.editor, 'h1', 'intro');
  assert.deepEqual(await page.take('undo'), ['intro'], 'the first step stands');
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
  assert.deepEqual(await page.take('redo'), ['intro']);
  assert.deepEqual(await page.take('undo'), ['intro']);
});

test('a field the page had lost, made anew, leaves with that step though an older step stopped filling from it',
  async () => {
    const page = await open(), { editor } = page;
    await page.take('undo');
    await press(editor, 'h1', STOP);
    await addNew(editor, 'a1', 'intro', 'Intro');
    assert.deepEqual(page.fields(), ['intro']);
    assert.deepEqual(await page.take('undo'), []);
  });

test('an app that calls Undo from its own listener gets the list of the steps that stand', async () => {
  for (const more of [1, 2]) {
    const page = await open();
    await page.take('undo');
    await page.load();
    await page.take('redo');
    await addBack(page.editor, 'h1', 'intro');
    page.editor.apply(label('Next step'), 'Edited');
    await settle();
    let left = more;
    page.editor.addEventListener('bp-agility:ops', () => { if (left-- > 0) page.editor.undo(); });
    assert.equal(page.editor.undo(), true);
    await settle();
    assert.equal(steps(page.editor, 'undo').length, 2 - more);
    assert.deepEqual(page.fields(), more === 1 ? ['intro'] : [], `${more} more`);
  }
});
