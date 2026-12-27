// Add field back is one step of the author's: the field leaves the list with that step's Undo and comes back with its
// Redo, and no other step takes it along: not an agent's, held moves joined into one, or one with the same name.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addBack, document, heldMoves, lost, mountBindingPanel, open, openApp, settle, steps,
} from '../../test-support/field-back-page.mjs';

test('Undo takes the field out again and Redo brings it back', async () => {
  const page = await open();
  assert.deepEqual(page.fields(), ['intro']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
});

test('Undo of an agent’s step leaves the field that was added back before it', async () => {
  const page = await open();
  await page.agent('Words from Bot');
  assert.deepEqual([await page.take('undo'), page.text()], [['intro'], 'Return to the top']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual([await page.take('redo'), page.text()], [['intro'], 'Return to the top']);
  assert.deepEqual([await page.take('redo'), page.text()], [['intro'], 'Words from Bot']);
});

test('held moves are one step, and the Undo after theirs takes the field out', async () => {
  const page = await open();
  await heldMoves(page.editor, 'p1');
  assert.equal(steps(page.editor, 'undo').length, 2, 'the moves are joined');
  assert.deepEqual(await page.take('undo'), ['intro']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
  assert.deepEqual(await page.take('redo'), ['intro']);
});

test('after a reload, Undo takes the field out and Redo brings it back', async () => {
  const page = await open();
  await page.load();
  assert.deepEqual(page.fields(), ['intro']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
});

test('after a reload between Undo and Redo nobody knows the field: none is made up, and it is offered back',
  async () => {
    const page = await open();
    await page.take('undo');
    await page.load();
    assert.deepEqual(await page.take('redo'), []);
    assert.deepEqual(page.editor.section.blocks[0].binding, { field: 'intro' });
    await addBack(page.editor, 'h1', 'intro');
    assert.deepEqual(page.fields(), ['intro']);
  });

test('two fields added back, with an agent’s step between, each follow their own step', async () => {
  const page = await open({ lead: true });
  await page.agent('Words from Bot');
  await addBack(page.editor, 'p1', 'lead');
  assert.deepEqual(page.fields(), ['intro', 'lead']);
  assert.deepEqual(await page.take('undo'), ['intro']);
  assert.deepEqual([await page.take('undo'), page.text()], [['intro'], 'Return to the top']);
  assert.deepEqual(await page.take('undo'), []);
  assert.deepEqual(await page.take('redo'), ['intro']);
  assert.deepEqual([await page.take('redo'), page.text()], [['intro'], 'Words from Bot']);
  assert.deepEqual(await page.take('redo'), ['intro', 'lead']);
});

test('an agent’s step after Undo ends Redo, and the field stays out', async () => {
  const page = await open();
  await page.take('undo');
  await page.agent('Words from Bot');
  assert.equal(page.editor.redo(), false);
  assert.deepEqual(page.fields(), []);
  assert.deepEqual([await page.take('undo'), page.text()], [[], 'Return to the top']);
  assert.deepEqual([await page.take('redo'), page.text()], [[], 'Words from Bot']);
});

test('a step with the same name, or the same op, takes no field along', async () => {
  const page = await open(), name = steps(page.editor, 'undo')[0];
  assert.equal(name, 'Added field “intro” back');
  const patch = { op: 'patch-block', id: 'a1', set: { label: 'From the app' } };
  const refill = { op: 'set-block-binding', id: 'h1', field: 'intro' };
  for (const [ops, label] of /** @type {[any, string][]} */ ([[patch, name], [refill, 'Filled from intro'],
    [[patch, refill], name]])) {
    assert.equal(page.editor.apply(ops, label), true);
    await settle();
    assert.deepEqual(await page.take('undo'), ['intro'], label);
    assert.deepEqual(await page.take('redo'), ['intro'], label);
  }
});

test('in an app, the field follows its own step past held moves and a step of the app’s', async () => {
  const { app, saved } = await openApp();
  await addBack(app.editor, 'h1', 'intro');
  await heldMoves(app.editor, 'p1');
  app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'a1', set: { label: 'From the app' } }),
    'Added field “intro” back');
  /** @type {string[][]} */ const seen = [];
  for (const side of /** @type {const} */ (['undo', 'undo', 'undo', 'redo', 'redo', 'redo'])) {
    assert.equal(app[side](), true);
    await settle();
    seen.push(await saved());
  }
  assert.deepEqual(seen, [['intro'], ['intro'], [], ['intro'], ['intro'], ['intro']]);
});

test('Redo brings back all of the field, also what the editor doesn’t use', () => {
  const intro = { name: 'intro', title: 'Intro', type: /** @type {const} */ ('text'), required: true,
    description: 'At most two sentences.', options: { rows: 3 } };
  const section = lost();
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  document.body.replaceChildren(editor);
  editor.section = section;
  const panel = mountBindingPanel(editor, document.body, { fields: [intro] });
  editor.select(['h1']);
  panel.load({ section, fields: [] });
  /** @type {any} */ (document.querySelector('ui-button[aria-label="Add field “intro” back"] [data-slot=button]'))
    .click();
  assert.equal(editor.undo(), true);
  assert.deepEqual(panel.fields, []);
  assert.equal(editor.redo(), true);
  assert.deepEqual(panel.fields, [intro]);
});
