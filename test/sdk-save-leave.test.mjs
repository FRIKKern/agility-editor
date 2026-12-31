// Leaving an app on the SDK while a save is on its way. A host asks `app.unsaved` for closing the tab, a reload and its
// own navigation alike (docs/SDK.md), so what it answers is what is tested, and Paper, which warns from it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { HEAD, paper } from '../test-support/paper-app.mjs';
import { answering } from '../test-support/save-answers.mjs';

async function mount(t) {
  const backend = answering();
  const host = document.createElement('div');
  document.body.append(host);
  const app = await mountAgilityEditor(host, { barkpark: backend.options });
  t.after(() => { app.destroy(); host.remove(); });
  /** @type {boolean[]} what `app.unsaved` was each time the page said it had turned */ const told = [];
  app.editor.addEventListener('bp-agility:unsaved', () => told.push(app.unsaved));
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  return { app, backend, told, write };
}
const refuse = (/** @type {number} */ status) => () => Response.json({ rev: 'newer' }, { status });
/** Does `act` while the next save is on its way, and keeps what the app answered then. */
function meanwhile(app, backend, act = () => {}) {
  const seen = { dirty: undefined, unsaved: undefined };
  backend.during = () => { act(); Object.assign(seen, { dirty: app.dirty, unsaved: app.unsaved }); };
  return seen;
}
const lose = () => { throw new TypeError('Failed to fetch'); };

test('an edit undone during a save is unsaved until Barkpark holds the page as it is now', async (t) => {
  const { app, backend, told, write } = await mount(t);
  const kept = () => backend.page.sections[0].blocks.find((block) => block.id === 'p1').text;
  const before = kept();
  assert.equal(app.unsaved, false);
  write('One');
  const during = meanwhile(app, backend, app.undo);
  await app.save();
  assert.deepEqual(during, { dirty: false, unsaved: true }, 'Barkpark may have stored the edit');
  assert.equal(kept(), 'One');
  assert.deepEqual([app.dirty, app.unsaved], [true, true], 'it did, so the undo is what is not saved');
  assert.deepEqual(told, [true], 'nothing has turned back yet');
  await app.save();
  assert.equal(kept(), before);
  assert.equal(app.unsaved, false);
  assert.deepEqual(told, [true, false]);
});

test('an edit undone and redone during a save is saved when the answer comes', async (t) => {
  const { app, backend, told, write } = await mount(t);
  write('One');
  const during = meanwhile(app, backend, () => { app.undo(); app.redo(); });
  await app.save();
  assert.equal(during.unsaved, true);
  assert.equal(app.unsaved, false);
  assert.deepEqual(told, [true, false]);
});

for (const status of [400, 409, 413]) {
  test(`an edit undone during a save Barkpark refuses with ${status} leaves nothing unsaved`, async (t) => {
    const { app, backend, told, write } = await mount(t);
    write('One');
    backend.answer = refuse(status);
    const during = meanwhile(app, backend, app.undo);
    await assert.rejects(app.save());
    assert.equal(during.unsaved, true);
    assert.equal(app.unsaved, false, 'Barkpark never stored it');
    assert.deepEqual(told, [true, false], 'said once, although no edit and no typing came with it');
  });
}

for (const [name, answer] of /** @type {const} */ ([['lost', lose], ['answered 500', refuse(500)]])) {
  test(`an edit undone during a save that is ${name} stays unsaved until a save is confirmed`, async (t) => {
    const { app, backend, told, write } = await mount(t);
    write('One');
    backend.answer = answer;
    backend.during = () => { app.undo(); };
    await assert.rejects(app.save());
    assert.deepEqual([app.dirty, app.unsaved], [false, true]);
    assert.deepEqual(told, [true]);
    backend.answer = undefined;
    await app.save();
    assert.equal(app.unsaved, false);
    assert.deepEqual(told, [true, false]);
  });
}

test('an edit a refused save leaves in the page is unsaved until it is saved or undone', async (t) => {
  const { app, backend, told, write } = await mount(t);
  write('One');
  backend.answer = refuse(413);
  await assert.rejects(app.save());
  assert.equal(app.unsaved, true);
  app.undo();
  assert.equal(app.unsaved, false);
  assert.deepEqual(told, [true, false]);
});

test('a save of a page nobody changed is never unsaved, and nothing is said', async (t) => {
  const { app, backend, told } = await mount(t);
  const during = meanwhile(app, backend);
  await app.save();
  assert.equal(during.unsaved, false);
  backend.answer = refuse(413);
  await assert.rejects(app.save());
  assert.equal(app.unsaved, false);
  await app.reopen();
  assert.equal(app.unsaved, false);
  assert.deepEqual(told, []);
});

test('an editor closed during a save says nothing more', async (t) => {
  const { app, backend, told, write } = await mount(t);
  write('One');
  backend.during = () => { app.destroy(); };
  await assert.rejects(app.save());
  assert.equal(app.unsaved, false);
  assert.deepEqual(told, [true]);
});

test('Paper warns when an edit is undone during its save, and stops when Barkpark holds the page', async (t) => {
  const { backend, editor, status, state, write, words, kept, leave } = await paper(t);
  const before = words();
  let asked = false;
  backend.during = () => {
    editor.undo();
    asked = leave();
    assert.equal(status.textContent, HEAD + 'Saving…');
  };
  write('One');
  assert.equal(leave(), true);
  await state('saved');
  assert.equal(asked, true, 'leaving then would bring the undone edit back');
  assert.equal(kept(), before);
  assert.equal(backend.saves, 2);
  assert.equal(leave(), false);
});
