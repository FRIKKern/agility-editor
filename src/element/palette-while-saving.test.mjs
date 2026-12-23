// + Block while the page is on its way to the server or from it: a block chosen during a save is added there and then,
// whatever lands on the page while the list is open, and one Undo takes it back. While the page is replaced, by Reset
// or Load, nothing can be added and the list says so.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { pressReset } from '../../test-support/standalone-shell.mjs';
import { pendingSave, writing } from '../../test-support/writing-palette.mjs';
import { startPage } from '../../scripts/lib/start-page.mjs';

const READ_ONLY = 'Read-only. Blocks cannot be added.';
const kinds = (/** @type {any} */ section) => section.blocks.map((/** @type {any} */ { type }) => type);
const settle = async () => { for (let i = 0; i < 4; i++) await setImmediate(); };
/** What was sent to be saved, in order. @param {any} fetch */
const writes = (fetch) => fetch.mock.calls.filter((/** @type {any} */ call) => call.arguments[1]?.method === 'PUT')
  .map((/** @type {any} */ call) => JSON.parse(call.arguments[1].body));

test('a photo lands during a save with the list open: the block chosen then is added, in one step', async t => {
  const { el, palette, finish, fetch } = await writing(t, false, startPage());
  palette.click();
  assert.ok(el.apply({ op: 'patch-block', id: 'img', set: { src: '/media/market.jpg' } }, 'Chose a picture'));
  const photo = el.section;
  palette.press('heading');
  assert.equal(palette.status.textContent, '');
  assert.deepEqual(kinds(el.section), ['heading', 'paragraph', 'heading', 'figure', 'action']);
  const added = el.section;
  await finish();
  await settle();
  assert.deepEqual(el.section, added);
  assert.deepEqual(writes(fetch).at(-1).section, added, 'the next save has the photo and the block');
  assert.equal(writes(fetch).length, 2);
  assert.ok(el.undo());
  assert.deepEqual(el.section, photo, 'one step back');
});

test('the save is answered with the list open while the next one goes: the block chosen then is added', async t => {
  const { el, palette, finish, fetch } = await writing(t);
  palette.click();
  assert.ok(el.apply({ op: 'patch-block', id: 'h1', set: { heading: 'And a new title' } }, 'Edit'));
  const next = pendingSave(fetch), was = el.rev;
  await finish();
  assert.notEqual(el.rev, was, 'the first save is answered');
  assert.equal(el.getAttribute('draft-saving'), 'save', 'and the next one is on its way');
  palette.press('heading');
  assert.equal(palette.status.textContent, '');
  assert.equal(el.section.blocks[2].type, 'heading');
  const added = el.section;
  next(Response.json({ section: writes(fetch).at(-1).section, rev: '3' }));
  await settle();
  assert.deepEqual(writes(fetch).at(-1).section, added);
});

test('a second press on a list that is closing adds no second block, and the list opened again adds one', async t => {
  const { el, palette, finish } = await writing(t), count = el.section.blocks.length;
  palette.click();
  palette.press('heading');
  palette.press('heading');
  assert.equal(el.section.blocks.length, count + 1);
  await finish();
  palette.press('heading');
  assert.equal(el.section.blocks.length, count + 1);
  palette.click();
  palette.press('heading');
  assert.equal(el.section.blocks.length, count + 2);
});

for (const way of ['Reset', 'Load']) {
  test(`while ${way} replaces the page the list says that nothing can be added, and after it a block can`, async t => {
    const { el, palette, finish, fetch, initial, elements, made, details } = await writing(t);
    if (way === 'Load') {
      fetch.mock.mockImplementationOnce(async () => Response.json({ error: 'Rev conflict' }, { status: 409 }));
      assert.ok(el.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Refused' } }, 'Edit'));
    }
    await finish();
    await settle();
    const answer = pendingSave(fetch);
    if (way === 'Reset') pressReset(elements);
    else {
      assert.equal(el.getAttribute('draft-unsaved'), 'conflict');
      const answered = { value: false, returnValue: 'load' };
      made.get('dialog').dispatchEvent(new CustomEvent('openchange', { detail: answered }));
    }
    await settle();
    assert.equal(el.getAttribute('draft-saving'), 'load');
    const count = details('ops').length;
    palette.click();
    assert.equal(palette.status.textContent, READ_ONLY);
    palette.press('heading');
    assert.equal(palette.status.textContent, READ_ONLY);
    answer(Response.json({ ...initial, rev: '5' }));
    await settle();
    assert.equal(palette.status.textContent, '');
    assert.deepEqual(el.section.blocks, initial.section.blocks, 'the new page is as it came');
    assert.equal(details('ops').length, count);
    palette.press('heading');
    assert.equal(el.section.blocks.length, initial.section.blocks.length + 1);
    assert.equal(details('ops').length, count + 1);
  });
}
