// Publishing from an app on the SDK: what stops the author, and that only a press publishes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { fullPage, theirDraft } from '../test-support/barkpark-rows.mjs';
import { publisher, savedDraft } from '../test-support/barkpark-publish.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
const lost = () => { throw new TypeError('Failed to fetch'); };
const refusal = (/** @type {Promise<any>} */ run) => run.then(() => assert.fail('it went through'), error => error);
/** @param {any} t @param {Parameters<typeof publisher>[0]} [setup] */
async function mount(t, setup) {
  const server = publisher(setup);
  const host = document.createElement('div');
  document.body.append(host);
  const app = /** @type {any} */ (await mountAgilityEditor(host, { barkpark: server.options }));
  t.after(() => { app.destroy(); host.remove(); });
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  /** A clean check of the version on the screen, as a host gives it. */
  const check = () => app.editor.setProof({ status: 'pass', rev: app.editor.rev });
  return { server, app, write, check };
}
const words = (/** @type {any} */ row) => row.sections[0].blocks[1].text;

test('the author looks, presses, and readers get it; the next change starts a new draft', async (t) => {
  const { server, app, write, check } = await mount(t);
  write('My words');
  await app.save();
  check();
  const review = await app.reviewPublish();
  assert.equal(review.first, false);
  assert.equal(review.after.content.sections[0].blocks[1].text, 'My words');
  assert.equal(server.sent().length, 0);
  assert.equal(app.published, false);
  const page = await app.publish(review);
  assert.equal(page.draft, false);
  assert.deepEqual([app.published, app.dirty, app.unsaved], [true, false, false]);
  assert.equal(app.editor.rev, server.rows.published._rev);
  assert.equal(words(server.rows.published), 'My words');
  assert.equal((await refusal(app.reviewPublish())).reason, 'nothing');
  write('More words');
  await app.save();
  assert.equal(app.published, false);
  assert.deepEqual([words(server.rows.published), words(server.rows.draft)], ['My words', 'More words']);
});

test('words that aren’t saved stop the review and the publish', async (t) => {
  const { server, app, write, check } = await mount(t);
  check();
  const review = await app.reviewPublish();
  write('Not saved');
  for (const run of [app.reviewPublish(), app.publish(review)]) {
    const error = await refusal(run);
    assert.equal(error.reason, 'unsaved');
    assert.match(error.message, /^Nothing was published\. Save your changes first, then publish\.$/);
  }
  await app.save();
  check();
  assert.equal((await refusal(app.publish(review))).reason, 'outdated');
  assert.deepEqual([server.sent(), server.rows.published], [[], fullPage()]);
});

test('a text that lost its place on the page holds up no save and no publish, and is still there after', async (t) => {
  const { server, app, write, check } = await mount(t), { editor } = app;
  editor.focusBlock('p1');
  editor.querySelector('[data-block-id=p1]').dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const box = editor.querySelector('[data-slot=agility-text]');
  box.value = 'Words of mine';
  box.dispatchEvent(new window.Event('input', { bubbles: true }));
  // The host puts the same page in again while the text is open.
  const { rev } = editor;
  editor.section = editor.section;
  editor.rev = rev;
  await pause(30);
  assert.deepEqual([app.typing, app.unsaved], [false, true]);
  write('The page’s words');
  await app.save();
  check();
  assert.equal(app.publishBlock, '');
  await app.publish(await app.reviewPublish());
  assert.equal(words(server.rows.published), 'The page’s words');
  assert.equal(app.unsaved, true, 'it is still there to fetch');
  assert.match(editor.querySelector('[data-slot=agility-recovered-note]').textContent, /Words of mine$/);
});

test('a version that hasn’t passed Check page isn’t published, as Publish request says today', async (t) => {
  const { server, app, write, check } = await mount(t);
  assert.equal((await refusal(app.reviewPublish())).reason, 'unchecked');
  app.editor.setProof({ status: 'fail', rev: app.editor.rev, laws: [] });
  assert.equal((await refusal(app.reviewPublish())).reason, 'unchecked');
  check();
  const review = await app.reviewPublish();
  app.editor.setProof(null);
  assert.equal((await refusal(app.publish(review))).reason, 'unchecked');
  check();
  write('Newer');
  await app.save();
  assert.equal((await refusal(app.reviewPublish())).reason, 'unchecked', 'a check is for one version');
  assert.deepEqual([server.sent().length, server.kinds().filter((kind) => kind === 'review').length], [0, 1]);
});

test('a host hands in its check with proofProvider, for one version at a time', async (t) => {
  const { app, write } = await mount(t);
  let ok = true;
  app.editor.proofProvider = async (/** @type {any} */ { rev }) => ({ rev, status: ok ? 'pass' : 'fail', laws: [] });
  await app.editor.proof();
  assert.equal(app.publishBlock, '');
  assert.equal((await app.reviewPublish()).first, false);
  write('Newer');
  await app.save();
  assert.equal(app.publishBlock, 'Check the page first, then publish.');
  ok = false;
  await app.editor.proof();
  assert.equal((await refusal(app.reviewPublish())).reason, 'unchecked');
});

test('a page made here, not in Barkpark, can’t be published', async (t) => {
  const host = document.createElement('div');
  document.body.append(host);
  const app = /** @type {any} */ (await mountAgilityEditor(host));
  t.after(() => { app.destroy(); host.remove(); });
  await assert.rejects(app.reviewPublish(), /Only a page in Barkpark/);
  await assert.rejects(app.publish({}), /Only a page in Barkpark/);
});

test('opening, looking, saving, reopening and waiting never publish', async (t) => {
  const { server, app, write, check } = await mount(t);
  check();
  await app.reviewPublish();
  await app.reopen();
  write('My words');
  await app.save();
  app.undo();
  await app.save();
  check();
  await app.reviewPublish();
  await pause(20);
  app.destroy();
  assert.deepEqual([server.sent(), server.rows.published], [[], fullPage()]);
});

test('two presses at once are one publish', async (t) => {
  const { server, app, check } = await mount(t);
  check();
  const review = await app.reviewPublish();
  const [one, two] = await Promise.all([app.publish(review), app.publish(review)]);
  assert.equal(one.rev, two.rev);
  await app.publish(review);
  assert.equal(server.sent().length, 1);
});

test('words written while the page is being published stay, and are saved as a new draft', async (t) => {
  const { server, app, write, check } = await mount(t);
  check();
  const review = await app.reviewPublish();
  server.hooks.before = (/** @type {any} */ call) => { if (call.kind === 'publish') write('Written meanwhile'); };
  await app.publish(review);
  server.hooks.before = null;
  assert.deepEqual([app.dirty, app.unsaved, app.published], [true, true, true]);
  assert.equal(words(server.rows.published), 'New words');
  await app.save();
  assert.equal(words(server.rows.draft), 'Written meanwhile');
  assert.equal(words(server.rows.published), 'New words');
});

for (const worked of [true, false]) {
  test(`no answer, and it ${worked ? 'worked' : 'didn’t arrive'}: pressing again asks Barkpark first`, async (t) => {
    const { server, app, check } = await mount(t);
    check();
    const review = await app.reviewPublish();
    server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
      if (call.kind !== 'publish') return run();
      server.hooks.answer = null;
      if (worked) await run();
      return lost();
    };
    assert.equal((await refusal(app.publish(review))).unconfirmed, true);
    assert.equal(app.unsaved, false, 'the words are in Barkpark, published or not');
    const before = server.log.length;
    await app.publish(review);
    assert.deepEqual(server.kinds().slice(before), worked ? ['rows'] : ['rows', 'publish']);
    assert.equal(app.published, true);
    assert.equal(words(server.rows.published), 'New words');
  });
}

test('a publish stopped after it arrived is found again', async (t) => {
  const { server, app, check } = await mount(t);
  check();
  const review = await app.reviewPublish(), stop = new AbortController();
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    const response = await run();
    if (call.kind !== 'publish') return response;
    server.hooks.answer = null;
    stop.abort();
    throw new DOMException('Stopped', 'AbortError');
  };
  assert.equal((await refusal(app.publish(review, stop.signal))).reason, 'unconfirmed');
  assert.equal((await refusal(app.reviewPublish())).reason, 'nothing');
  assert.deepEqual([app.published, server.sent().length], [true, 1]);
});

test('somebody else’s draft stops it, and the page on the screen stays', async (t) => {
  const { server, app, check } = await mount(t);
  check();
  const review = await app.reviewPublish();
  server.rows.draft = theirDraft();
  assert.equal((await refusal(app.publish(review))).reason, 'outdated');
  assert.equal((await refusal(app.reviewPublish())).name, 'DraftConflict');
  assert.equal(app.editor.section.blocks[1].text, 'New words');
  assert.deepEqual([server.rows.published, server.rows.draft], [fullPage(), theirDraft()]);
});

test('without the right, or on a server without reviews, the methods refuse and nothing gets public', async (t) => {
  for (const [setup, reason] of /** @type {[any, string][]} */ ([
    [{ mayPublish: false }, 'forbidden'], [{ version: 'in-use', mayPublish: false }, 'unsupported'],
  ])) {
    const { server, app, check } = await mount(t, setup);
    check();
    assert.equal((await refusal(app.reviewPublish())).reason, reason);
    assert.equal((await refusal(app.publish({ first: false }))).reason, 'outdated');
    assert.deepEqual([server.sent(), server.rows.published, server.rows.draft], [[], fullPage(), savedDraft()]);
  }
});
