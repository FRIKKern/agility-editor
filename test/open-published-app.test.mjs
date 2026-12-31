// A published page without a draft, as an author meets it: in an app on the SDK, and in Paper.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mountAgilityEditor } from '@agility/editor';
import { barkpark, contentOf, DATED, FIRST, fullPage, theirDraft, unsafe, withWords }
  from '../test-support/barkpark-rows.mjs';
import { NOT_SAVED, paper } from '../test-support/paper-app.mjs';

const PUBLISHED = 'Published page · ', DRAFT = 'Barkpark draft · ';
const lost = () => { throw new TypeError('Failed to fetch'); };

/** @param {any} t @param {Parameters<typeof barkpark>[0]} [rows] */
async function mount(t, rows) {
  const server = barkpark(rows);
  const host = document.createElement('div');
  document.body.append(host);
  const app = await mountAgilityEditor(host, { barkpark: server.options });
  t.after(() => { app.destroy(); host.remove(); });
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  return { server, app, write };
}
/** Paper over `server`. Its own helper reads and counts through the fake it is given. @param {any} t */
async function openPaper(t, rows = {}) {
  const server = barkpark(rows);
  const backend = /** @type {any} */ ({ options: server.options, page: { sections: [] } });
  return { server, ...await paper(t, backend) };
}

test('SDK: opening, selecting, undoing and closing makes no draft', async (t) => {
  const { server, app, write } = await mount(t);
  assert.equal(app.published, true);
  assert.equal(app.unsaved, false);
  app.editor.select(['p1']);
  app.setViewport('compact');
  await app.save();
  write('Words');
  app.undo();
  assert.equal(app.unsaved, false);
  await app.save();
  await app.reopen();
  app.destroy();
  assert.deepEqual(server.posts(), []);
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), null]);
});

test('SDK: the first save of a change makes the draft, with all the page holds', async (t) => {
  const { server, app, write } = await mount(t);
  write('New words');
  assert.deepEqual([app.dirty, app.unsaved, app.published], [true, true, true]);
  await app.save();
  assert.deepEqual([app.dirty, app.unsaved, app.published], [false, false, false]);
  assert.deepEqual(contentOf(server.rows.draft), contentOf(withWords(fullPage(), 'New words')));
  assert.deepEqual(server.rows.published, fullPage());
  await app.reopen();
  assert.equal(app.published, false);
  assert.equal(app.editor.section.blocks[1].text, 'New words');
  write('Newer words');
  await app.save();
  assert.deepEqual(server.saves().map(({ path }) => path), [FIRST, DATED]);
  assert.deepEqual(unsafe(server.posts()), []);
});

test('SDK: somebody else’s draft wins, and the words stay unsaved on the screen', async (t) => {
  const { server, app, write } = await mount(t);
  write('My words');
  server.rows.draft = theirDraft();
  await assert.rejects(app.save(), { name: 'DraftConflict', rev: 'd9' });
  assert.deepEqual([app.dirty, app.unsaved], [true, true]);
  assert.equal(app.editor.section.blocks[1].text, 'My words');
  assert.deepEqual(server.rows.draft, theirDraft());
  await app.reopen({ discard: true });
  assert.equal(app.published, false);
  assert.equal(app.editor.section.blocks[1].text, 'Somebody else’s words');
});

test('SDK: a save stopped after it arrived is found again, not a conflict', async (t) => {
  const { server, app, write } = await mount(t);
  write('My words');
  const stop = new AbortController();
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    const response = await run();
    if (call.method === 'POST' && !call.dry) { server.hooks.answer = null; stop.abort(); }
    return response;
  };
  await assert.rejects(app.save(stop.signal));
  assert.equal(app.unsaved, true);
  await app.save();
  assert.deepEqual([app.unsaved, app.published, server.saves().length], [false, false, 1]);
});

test('SDK: a save nobody confirmed is unsaved until the page was read', async (t) => {
  const { server, app, write } = await mount(t);
  write('My words');
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.method === 'POST' && !call.dry ? run().then(lost) : run();
  await assert.rejects(app.save(), /Could not reach Barkpark/);
  app.undo();
  assert.deepEqual([app.dirty, app.unsaved], [false, true]);
  app.redo();
  server.hooks.answer = null;
  await app.save();
  assert.equal(app.unsaved, false);
  assert.equal(server.saves().length, 1);
});

test('Paper: the author sees that it is the published page, then that it is a draft', async (t) => {
  const { server, status, state, write, leave, get } = await openPaper(t);
  assert.equal(status.textContent, `${PUBLISHED}Ready`);
  assert.equal(leave(), false);
  get('#save').click();
  await state('saved');
  assert.equal(status.textContent, `${PUBLISHED}No changes`);
  assert.deepEqual(server.posts(), []);
  write('New words');
  assert.equal(status.textContent, `${PUBLISHED}Unsaved changes`);
  assert.equal(leave(), true);
  await state('saved');
  assert.equal(status.textContent, `${DRAFT}Saved, not published`);
  assert.equal(leave(), false);
  assert.deepEqual(contentOf(server.rows.draft), contentOf(withWords(fullPage(), 'New words')));
  assert.deepEqual(server.rows.published, fullPage());
  write('Newer words');
  await state('saved');
  assert.equal(status.textContent, `${DRAFT}Saved`, 'said once');
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Newer words');
  assert.deepEqual(unsafe(server.posts()), []);
});

test('Paper: looking around and leaving sends no save', async (t) => {
  const { server, editor, press, status } = await openPaper(t);
  editor.select(['p1']);
  press('Edit paragraph');
  press('Cancel paragraph');
  await pause(500);
  assert.deepEqual(server.posts(), []);
  assert.match(status.textContent, /^Published page · (?:Ready|No changes)/);
});

test('Paper: somebody else’s draft wins, and the author is told', async (t) => {
  const { server, status, state, write, words, leave } = await openPaper(t);
  server.rows.draft = theirDraft();
  write('My words');
  await state('error');
  assert.equal(status.textContent, NOT_SAVED.replace(DRAFT, PUBLISHED) + 'This page changed elsewhere, so your '
    + 'last edit wasn’t saved. Your edits are still here. Copy your words, then reload this page to get the newer '
    + 'version.');
  assert.equal(words(), 'My words');
  assert.equal(leave(), true);
  assert.deepEqual(server.rows.draft, theirDraft());
});

test('Paper: a lost answer is checked before the page is saved again', async (t) => {
  const { server, status, state, write, leave, get } = await openPaper(t);
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.method === 'POST' && !call.dry ? run().then(lost) : run();
  write('My words');
  await state('error');
  assert.equal(leave(), true);
  assert.match(status.textContent, /^Published page · Not saved\. Your words are still here\./);
  server.hooks.answer = null;
  const before = server.log.length;
  get('#save').click();
  await state('saved');
  assert.deepEqual(server.log.slice(before).map(({ method }) => method), ['GET']);
  assert.equal(status.textContent, `${DRAFT}Saved, not published`);
  assert.equal(leave(), false);
});

test('Paper: two saves in a row without an answer, and the next one is saved', async (t) => {
  const { server, status, state, write, leave } = await openPaper(t);
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.method === 'POST' && !call.dry ? run().then(lost) : run();
  for (const words of ['One', 'Two']) {
    write(words);
    await state('error');
    assert.doesNotMatch(status.textContent, /changed elsewhere/);
    assert.equal(leave(), true);
  }
  server.hooks.answer = null;
  write('Three');
  await state('saved');
  assert.equal(status.textContent, `${DRAFT}Saved, not published`);
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Three');
  assert.equal(leave(), false);
});

for (const when of ['after', 'between']) {
  test(`Paper: somebody else’s change ${when} two saves without an answer stands, and is told`, async (t) => {
    const { server, status, state, write, words, leave } = await openPaper(t);
    server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
      call.method === 'POST' && !call.dry ? run().then(lost) : run();
    write('One');
    await state('error');
    if (when === 'between') server.rows.draft = theirDraft();
    write('Two');
    await state('error');
    if (when === 'after') {
      assert.doesNotMatch(status.textContent, /changed elsewhere/);
      server.rows.draft = theirDraft();
      server.hooks.answer = null;
      write('Three');
      await state('error');
    }
    assert.match(status.textContent, /Not saved\. Your words are still here\.\nThis page changed elsewhere/);
    assert.equal(words(), when === 'after' ? 'Three' : 'Two');
    assert.equal(leave(), true);
    assert.deepEqual(server.rows.draft, theirDraft());
    assert.deepEqual(server.rows.published, fullPage());
  });
}

test('Paper: a type without drafts isn’t saved, and the author reads why', async (t) => {
  const { server, status, state, write, leave } = await openPaper(t, { liveEdit: true });
  write('My words');
  await state('error');
  assert.match(status.textContent, /have no drafts in Barkpark, so a save would change the published page at once/);
  assert.equal(leave(), true);
  assert.deepEqual(server.saves(), []);
  assert.deepEqual(server.rows.published, fullPage());
});

test('Paper: Save retries an unnamed first refusal from the same published version', async (t) => {
  const { server, status, state, write, words, get, leave } = await openPaper(t);
  server.hooks.answer = () => Response.json({ error: { code: 'halted' } }, { status: 409 });
  write('My words');
  get('#save').click();
  await state('error');
  assert.match(status.textContent, /Press Save to try again/);
  assert.deepEqual([words(), leave(), server.rows.draft], ['My words', true, null]);
  server.hooks.answer = null;
  write('My latest words');
  get('#save').click();
  await state('saved');
  assert.deepEqual(server.posts().map(c => [c.dry, c.patch.ifRevisionID]), [[true, 'p1'], [true, 'p1'], [false, 'p1']]);
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'My latest words');
  assert.deepEqual(server.rows.published, fullPage());
  assert.equal(leave(), false);
});

test('Paper: an unnamed conflict after a lost first save says to copy and reload', async (t) => {
  const { server, status, state, write, words, get, leave } = await openPaper(t);
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    call.method === 'POST' && !call.dry ? lost() : run();
  write('One');
  get('#save').click();
  await state('error');
  assert.match(status.textContent, /the save isn’t confirmed/);
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method !== 'POST' || call.dry) return run();
    server.rows.draft = withWords(theirDraft(), 'One');
    return Response.json({ error: { code: 'precondition_failed' } }, { status: 412 });
  };
  write('Two');
  get('#save').click();
  await state('error');
  assert.match(status.textContent, /Copy your words, then reload/);
  assert.doesNotMatch(status.textContent, /Press Save/);
  server.hooks.answer = null;
  const sent = server.log.length;
  get('#save').click();
  assert.equal(document.activeElement === status, true);
  assert.deepEqual([server.log.length, words(), leave()], [sent, 'Two', true]);
  assert.deepEqual(server.rows.draft, withWords(theirDraft(), 'One'));
});
