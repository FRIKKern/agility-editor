// Somebody else saves the page while an author writes in Paper, so Barkpark refuses the author's save (412). Paper then
// sends nothing more by itself and never says "Saved", until the author has opened it (docs/TEXT-OWNER.md, rule 7).
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { publisher } from '../test-support/barkpark-publish.mjs';
import { withWords } from '../test-support/barkpark-rows.mjs';
import { paper } from '../test-support/paper-app.mjs';

const HEAD = 'Barkpark draft · ';
const NOT_SAVED = `${HEAD}Not saved. Your words are still here.\nThis page changed elsewhere, so your last edit wasn’t `
  + 'saved. Your edits are still here. Copy your words, then reload this page to get the newer version.';
const CHANGED = 'This page changed elsewhere. Press Reopen to get the newer version.';
const THEIRS = 'Their words';

/** Paper after the refusal. `during` runs while the refused save is on its way.
 * @param {any} t @param {(app: any) => void} [during] */
async function refused(t, during) {
  const server = publisher();
  const app = await paper(t, /** @type {any} */ ({ options: server.options, page: { sections: [] } }));
  const { status, state, write } = app;
  server.rows.draft = { ...withWords(server.rows.draft, THEIRS), _rev: 'd9' };
  server.log.length = 0;
  server.hooks.before = (/** @type {any} */ call) => {
    if (call.method !== 'POST') return;
    server.hooks.before = null;
    during?.(app);
  };
  write('My words');
  await state('error');
  assert.equal(server.log.length, 1, 'one save, and it was refused');
  /** @type {string[]} */ const told = [];
  const watch = new (/** @type {any} */ (document.defaultView)).MutationObserver(() => told.push(status.textContent));
  watch.observe(status, { childList: true, characterData: true, subtree: true });
  t.after(() => watch.disconnect());
  /** Longer than Paper waits before it saves. Nothing was sent, theirs stands, and "Saved" was never said. */
  const quiet = async () => {
    await pause(600);
    assert.deepEqual([server.log.length, server.rows.draft.sections[0].blocks[1].text], [1, THEIRS]);
    assert.deepEqual(told.filter((text) => /· (Saved|No changes)/.test(text)), []);
  };
  return { ...app, server, quiet };
}

test('a new edit after someone else’s version sends nothing, and the message stands', async (t) => {
  const { status, write, words, leave, quiet } = await refused(t);
  assert.equal(status.textContent, NOT_SAVED);
  write('My words, and more');
  await quiet();
  assert.deepEqual([status.textContent, status.dataset.state, words()], [NOT_SAVED, 'error', 'My words, and more']);
  assert.equal(leave(), true);
});

test('an edit made while the refused save was on its way is not sent either', async (t) => {
  const { status, words, leave, quiet } = await refused(t, ({ write }) => write('Written meanwhile'));
  await quiet();
  assert.deepEqual([status.textContent, words(), leave()], [NOT_SAVED, 'Written meanwhile', true]);
});

test('Save after someone else’s version sends nothing, and goes to the message', async (t) => {
  const { status, get, editor, press, quiet } = await refused(t);
  get('#save').click();
  assert.equal(document.activeElement === status, true, 'the message has the focus');
  // With the paragraph form open too: closing it must not start a save.
  editor.select(['p1']);
  press('Edit paragraph');
  get('#save').click();
  press('Cancel paragraph');
  await quiet();
  assert.equal(status.textContent, NOT_SAVED);
});

test('Undo after someone else’s version never says Saved, keeps the word of it, and leaving is free', async (t) => {
  const { status, editor, leave, quiet } = await refused(t);
  editor.undo();
  assert.deepEqual([status.textContent, status.dataset.state], [HEAD + CHANGED, 'error']);
  assert.equal(status.hasAttribute('data-not-saved'), false, 'no words are unsaved');
  assert.equal(leave(), false);
  await quiet();
  editor.redo();
  assert.equal(status.textContent, NOT_SAVED);
  assert.equal(leave(), true);
  await quiet();
});

test('Undo while the refused save is on its way says the same', async (t) => {
  const { status, leave, quiet } = await refused(t, ({ editor }) => editor.undo());
  assert.deepEqual([status.textContent, leave()], [HEAD + CHANGED, false]);
  await quiet();
});

const json = (/** @type {any} */ body, /** @type {number} */ status) => () => Response.json(body, { status });
const TRY = 'Press Save to try again, or copy your words and reload this page to get the newer version.';
/** Refusals that name no other version. Each is what Barkpark answers, and how many requests one save then is.
 * @type {[string, () => Response, number][]} */
const UNNAMED = [
  ['a 412 that names no version', json({ error: { code: 'precondition_failed' } }, 412), 1],
  ['a 409 that is about something else', json({ error: { code: 'halted' } }, 409), 1],
  ['a 404 for the save and for the read after it', json({}, 404), 2],
];
for (const [what, answer, each] of UNNAMED) {
  /** @param {any} t */
  const stopped = async (t) => {
    const server = publisher();
    const app = await paper(t, /** @type {any} */ ({ options: server.options, page: { sections: [] } }));
    server.log.length = 0;
    server.hooks.answer = answer;
    app.write('My words');
    await app.state('error');
    app.write('My words, and more');
    await pause(600);
    assert.equal(server.log.length, each, 'the edit starts no save');
    assert.equal(app.status.textContent, `${NOT_SAVED.split('Copy your')[0]}${TRY}`);
    return { server, ...app, stored: () => server.rows.draft.sections[0].blocks[1].text };
  };
  test(`${what}: Save tries again, and stores the words once Barkpark takes them`, async (t) => {
    const { server, status, get, state, write, stored, leave } = await stopped(t);
    // No answer to that says nothing new, so edits still wait for Save.
    server.hooks.answer = () => { throw new TypeError('Failed to fetch'); };
    get('#save').click();
    assert.equal(status.dataset.state, 'pending', 'it is sent');
    await state('error');
    const sent = server.log.length;
    write('My words, and more still');
    await pause(600);
    assert.equal(server.log.length, sent);
    server.hooks.answer = null;
    const saved = state('saved');
    get('#save').click();
    await saved;
    assert.deepEqual([status.textContent, stored(), leave()], [`${HEAD}Saved`, 'My words, and more still', false]);
    const again = state('saved');
    write('And it saves by itself again');
    await again;
    assert.equal(stored(), 'And it saves by itself again');
  });
  test(`${what}, and then there is another version: Save writes over nothing, and stops`, async (t) => {
    const { server, status, get, state, stored } = await stopped(t);
    server.hooks.answer = null;
    server.rows.draft = { ...withWords(server.rows.draft, THEIRS), _rev: 'd9' };
    get('#save').click();
    await state('error');
    assert.deepEqual([status.textContent, stored()], [NOT_SAVED, THEIRS]);
    const sent = server.log.length;
    get('#save').click();
    await pause(600);
    assert.deepEqual([server.log.length, stored()], [sent, THEIRS]);
  });
}

test('Reopen brings their version, and from there the author’s words are saved again', async (t) => {
  const { server, status, get, editor, state, write, words, leave } = await refused(t);
  assert.equal(get('#reopen').disabled, true, 'not while the author’s words would go');
  editor.undo();
  // It can't be fetched at first.
  server.hooks.answer = () => { throw new TypeError('Failed to fetch'); };
  get('#reopen').click();
  for (let i = 0; i < 200 && status.dataset.state === 'pending'; i += 1) await pause(5);
  assert.match(status.textContent, /^Barkpark draft · Could not reopen the page\. Nothing was changed\./);
  assert.ok(status.textContent.endsWith(`\n${CHANGED}`), status.textContent);
  server.hooks.answer = null;
  const opened = state('saved');
  get('#reopen').click();
  await opened;
  assert.deepEqual([status.textContent, words(), leave()], [`${HEAD}Reopened`, THEIRS, false]);
  const saved = state('saved');
  write('Theirs and mine');
  await saved;
  assert.equal(status.textContent, `${HEAD}Saved`);
  assert.equal(server.rows.draft.sections[0].blocks[1].text, 'Theirs and mine');
});
