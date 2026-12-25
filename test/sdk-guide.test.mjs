// Every sample in docs/SDK.md, run as it is written. The ones that throw words away or warn are run by an author who
// writes at the wrong moment: whatever happens, each word is in one of the editors, and leaving the page asks.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { document, run, SAMPLES, window } from '../test-support/guide-samples.mjs';
import * as sdk from '@agility/editor';
import * as barkpark from '@agility/editor/barkpark';
import * as fieldsPart from '@agility/editor/fields';
import * as layoutPart from '@agility/editor/layout';
import * as render from '@agility/editor/render';
import * as richText from '@agility/editor/rich-text';
import { initialPage, service } from '../test-support/field-flow-service.mjs';

const { mountAgilityEditor } = sdk, { Event } = window;
/** @param {any} t */
function box(t) {
  const host = document.createElement('div');
  document.body.append(host);
  t.after(() => host.remove());
  return host;
}

test('no sample in the guide is left out here', () => {
  assert.deepEqual(Object.keys(SAMPLES).sort(), ['barkpark', 'headings', 'leave', 'mount', 'parts', 'render', 'rich',
    'scene', 'section', 'theirs']);
});

test('the samples for a page of one’s own, for Barkpark, rich text, the parts and visitors run', async (t) => {
  const main = document.querySelector('main'), { section } = await run(['section'], {}, 'section');
  await run(['mount'], { mountAgilityEditor, section, fields: [], values: {} });
  assert.equal(main?.children.length, 0);
  assert.equal((await run(['render'], { ...render, section }, 'response')).response.status, 200);

  const sized = await run(['section', 'headings'], { mountAgilityEditor, container: box(t) }, 'app');
  assert.match(sized.app.editor.querySelector('[data-slot=agility-canvas]').getAttribute('style'), /--agility-h1-size/);
  sized.app.destroy();

  const server = service(), { token: _, id, ...rest } = server.options;
  const given = { ...rest, id, session: { accessToken: () => 'test-only' } };
  const real = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (server.options.request);
  t.after(() => { globalThis.fetch = real; });
  const { app } = await run(['barkpark'], { mountAgilityEditor, container: box(t), ...given }, 'app');
  assert.equal(app.unsaved, false);
  app.destroy();

  const { reopened } = await run(['rich'], richText, 'reopened');
  assert.match(JSON.stringify(reopened.serialize()), /example\.org\/coast/);
  const parts = await run(['parts'], { ...barkpark, ...fieldsPart, ...layoutPart, settings: server.options,
    container: box(t), sidebar: box(t) }, 'editor, viewport');
  assert.equal(parts.editor.section.blocks.length, 2);
  parts.viewport.destroy();
});

const THEIRS = 'Their words';
/** An author whose save was refused, as somebody else saved first; `go` lets the read of their version through. */
async function conflict(t) {
  const page = initialPage(), server = service(page), host = box(t), besideIt = box(t);
  /** @type {(() => void) | undefined} */ let go;
  const state = { hold: false };
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method !== 'GET') return Response.json({ error: { code: 'precondition_failed',
      details: { expected: 'a', actual: 'b' } } }, { status: 412 });
    if (state.hold) await new Promise((done, fail) => {
      go = () => done(undefined);
      init.signal?.addEventListener('abort', () => fail(init.signal.reason));
    });
    return server.options.request(url, init);
  };
  const app = await mountAgilityEditor(host, { barkpark: { ...server.options, request } });
  t.after(app.destroy);
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'p1', set: { text } }), 'Edited'));
  write('Mine one.');
  assert.equal((await app.save().catch((error) => error)).name, 'DraftConflict');
  Object.assign(page, { rev: 'b' });
  page.sections[0].blocks[1].text = THEIRS;
  const { openTheirs, warn, close } = await run(['theirs', 'leave'], { mountAgilityEditor, app, besideIt },
    'openTheirs, warn, close');
  /** @type {(() => void)[]} */ const opened = [];
  t.after(() => { opened.forEach((done) => done()); window.removeEventListener('beforeunload', warn); });
  const words = (/** @type {Element} */ place) => place.textContent ?? '';
  const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  const open = (id = 'p1') => {
    app.editor.focusBlock(id);
    host.querySelector(`[data-block-id=${id}]`)?.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return /** @type {HTMLTextAreaElement} */ (host.querySelector('[data-slot=agility-text]'));
  };
  const type = (/** @type {HTMLTextAreaElement} */ field, /** @type {string} */ text) => {
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { app, host, besideIt, state, go: () => go?.(), write, close,
    openTheirs: async () => { const done = await openTheirs(); opened.push(done); return done; },
    words, asks, open, type };
}

test('the author writes on after the refusal, and says yes later: all of it stands beside their version', async (t) => {
  const { app, host, besideIt, write, openTheirs, words, asks } = await conflict(t);
  assert.equal(asks(), true);
  write('Mine one. And a new sentence.');
  const done = await openTheirs();
  assert.match(words(host), /Their words/);
  assert.match(words(besideIt), /Mine one\. And a new sentence\./);
  assert.equal(app.unsaved, false, 'the page itself has nothing to lose');
  assert.equal(asks(), true, 'the words beside it have');
  done();
  assert.deepEqual([asks(), besideIt.children.length], [false, 0]);
});

test('the author has a text open at that moment: its words come along', async (t) => {
  const { host, besideIt, openTheirs, words, open, type } = await conflict(t);
  type(open(), 'Mine one. Half a sentence');
  await openTheirs();
  assert.match(words(host), /Their words/);
  assert.match(words(besideIt), /Mine one\. Half a sentence/);
});

test('the author writes while their version comes: nothing is replaced, and the next try takes it all', async (t) => {
  for (const how of ['a step', 'a text that is open']) {
    const { app, host, besideIt, state, go, write, openTheirs, words, asks, open, type } = await conflict(t);
    state.hold = true;
    const opening = openTheirs().then(() => assert.fail('it was opened'), (/** @type {Error} */ error) => error);
    await pause(5);
    const field = how === 'a step' ? null : open();
    if (field) type(field, 'Mine'); else write('Mine two.');
    go();
    assert.match((await opening).message, field ? /^A text was opened or changed while the page was being opened\. It is/
      : /^The page was changed while it was being opened\. It is still here, so try again\./, how);
    if (field) {
      assert.ok(document.activeElement === field, 'the author writes on in the same place');
      type(field, `${field.value} two.`);
    } else assert.match(words(host), /Mine two\./);
    assert.deepEqual([besideIt.children.length, app.unsaved, asks()], [0, true, true], how);
    state.hold = false;
    await openTheirs();
    assert.match(words(besideIt), /Mine two\./, how);
  }
});

test('an open form, or an editor of the app’s own with words in it, is finished first', async (t) => {
  const { app, host, besideIt, openTheirs, words } = await conflict(t);
  const own = document.createElement('div');
  own.dataset.agilityUnsaved = 'true';
  host.querySelector('[data-slot=agility-workspace]')?.append(own);
  await assert.rejects(openTheirs(), /Finish or cancel the edit that is open first\./);
  own.remove();
  app.editor.select(['p1']);
  /** @type {HTMLElement} */ (host.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]')).click();
  await assert.rejects(openTheirs(), /Apply or cancel the paragraph edit first\./);
  assert.match(words(host), /Mine one\./);
  assert.equal(besideIt.children.length, 0);
});

test('it happens twice: both of the author’s versions stand there, and leaving asks until both are done', async (t) => {
  const { besideIt, write, openTheirs, words, asks } = await conflict(t);
  const first = await openTheirs();
  write('Mine again.');
  const second = await openTheirs();
  assert.match(words(besideIt), /Mine one\.[\s\S]*Mine again\./);
  first();
  assert.equal(asks(), true);
  second();
  assert.equal(asks(), false);
});

test('an app that copies first, as the guide once said, is still handed what was written after the copy', async (t) => {
  const { app, write } = await conflict(t);
  const { section, fields, values } = app.editor, copy = structuredClone({ section, fields, values });
  write('Mine one. And a new sentence.');
  const { discarded } = await app.reopen({ discard: true });
  assert.doesNotMatch(JSON.stringify(copy), /new sentence/);
  assert.match(JSON.stringify(discarded), /And a new sentence\./);
});

test('what an editor hands over is taken back as it is, also a page that an app may not give', async (t) => {
  const { app, besideIt } = await conflict(t);
  app.editor.fields = /** @type {any} */ ([{ name: 'later', title: 'Later', type: 'a-type-from-later' }]);
  const { discarded } = await app.reopen({ discard: true });
  Object.assign(discarded, { fields: [{ name: 'later', title: 'Later', type: 'a-type-from-later' }] });
  const mine = await mountAgilityEditor(besideIt, discarded);
  assert.match(besideIt.textContent ?? '', /Mine one\./);
  mine.destroy();
});

test('the page is left as the sample leaves it, and nothing asks any more', async (t) => {
  const { app, host, close, asks } = await conflict(t);
  close();
  assert.deepEqual([asks(), app.unsaved, host.children.length], [false, false, 0]);
});

test('in one column the keys never lay a block over another; a row typed under Layout can, and says so', async (t) => {
  const { section } = await run(['section'], {}, 'section'), host = box(t);
  const app = await mountAgilityEditor(host, { section });
  t.after(app.destroy);
  const areas = () => Object.values(/** @type {any} */ (app.editor.section?.layout.frames.wide.places))
    .map(({ area }) => area.join());
  app.editor.focusBlock('p1');
  host.querySelector('[data-block-id=p1]')?.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
  await pause(5);
  assert.deepEqual(areas(), ['2,5,3,21', '1,5,2,21'], 'they change places');
  app.undo();
  const row = /** @type {HTMLInputElement} */ (host.querySelector('input[name=row]'));
  row.value = '1';
  for (const type of ['input', 'change']) row.dispatchEvent(new Event(type, { bubbles: true }));
  /** @type {HTMLElement} */ (host.querySelector('ui-button[aria-label="Apply layout"] [data-slot=button]')).click();
  assert.deepEqual(areas(), ['1,5,2,21', '1,5,2,21']);
  assert.match(host.querySelector('[data-slot=agility-place-said]')?.textContent ?? '', /^Covers /);
});

test('a form that can’t be applied, with a text box beside it: both stay, and nothing is opened', async (t) => {
  const { app, host, besideIt, openTheirs, open, type } = await conflict(t);
  app.editor.select(['p1']);
  /** @type {HTMLElement} */ (host.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]')).click();
  const form = /** @type {HTMLTextAreaElement} */ (host.querySelector('[role=group] textarea'));
  type(form, '');
  const field = open('h1');
  type(field, 'In the box');
  await assert.rejects(openTheirs(), /Apply or cancel the paragraph edit first\./);
  await pause(5);
  assert.deepEqual([form, field].map((each) => host.contains(each) && each.value), ['', 'In the box']);
  assert.equal(besideIt.children.length, 0, 'the place is taken away again');
});

test('without a place for the author’s version, their page stands', async (t) => {
  for (const how of ['none', 'not on the page']) {
    const { app, host, words, asks, besideIt } = await conflict(t);
    besideIt.remove();
    const { openTheirs } = await run(['theirs'], { mountAgilityEditor, app, besideIt: how === 'none' ? null : besideIt },
      'openTheirs');
    await assert.rejects(openTheirs());
    assert.match(words(host), /Mine one\./, how);
    assert.deepEqual([app.unsaved, asks()], [true, true], how);
  }
});

test('the place goes while their version is fetched, or can’t hold an editor: the words are there to read', async (t) => {
  const { state, go, besideIt, openTheirs, words, asks } = await conflict(t);
  state.hold = true;
  const opening = openTheirs();
  await pause(5);
  besideIt.remove();
  go();
  const done = await opening;
  assert.match(words(document.body), /Mine one\./);
  assert.equal(asks(), true);
  done();
  assert.doesNotMatch(words(document.body), /Mine one\./);
  const { app, besideIt: beside, asks: ask } = await conflict(t);
  const { openTheirs: failing } = await run(['theirs'], { app, besideIt: beside,
    mountAgilityEditor: async () => { throw new Error('no'); } }, 'openTheirs');
  const over = await failing();
  assert.match(words(beside), /Mine one\./);
  assert.equal(ask(), true);
  over();
  assert.equal(beside.children.length, 0);
});

test('an app that saves at each edit: what the author throws away is not stored', async (t) => {
  const page = initialPage(), server = service(page), app = await mountAgilityEditor(box(t), { barkpark: server.options });
  t.after(app.destroy);
  /** @type {string[]} */ const said = [];
  app.editor.addEventListener('bp-agility:ops', () => { app.save().catch(({ message }) => said.push(message)); });
  app.editor.focusBlock('p1');
  app.editor.querySelector('[data-block-id=p1]')?.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const field = /** @type {HTMLTextAreaElement} */ (app.editor.querySelector('[data-slot=agility-text]'));
  field.value = 'Thrown away';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  const { discarded } = await app.reopen({ discard: true });
  assert.match(JSON.stringify(discarded), /Thrown away/);
  await pause(5);
  assert.deepEqual([server.posts.length, said, app.unsaved], [0, ['A draft request is already in progress.'], false]);
});

test('an answer that never comes: at the time limit the author’s page stands, and can be saved again', async (t) => {
  const { app, state, host, besideIt, words } = await conflict(t);
  state.hold = true;
  const limit = new AbortController();
  const { openTheirs } = await run(['theirs'], { mountAgilityEditor, app, besideIt,
    AbortSignal: { timeout: () => limit.signal } }, 'openTheirs');
  const opening = openTheirs();
  await pause(5);
  limit.abort(new DOMException('Too late', 'TimeoutError'));
  await assert.rejects(opening, /^Error: Draft request canceled\.$/);
  assert.match(words(host), /Mine one\./);
  assert.equal(besideIt.children.length, 0);
  assert.equal((await app.save().catch((error) => error)).name, 'DraftConflict', 'the next request is let through');
});

test('a plain reopen is as before: a text box with nothing written in it doesn’t stop it', async (t) => {
  const app = await mountAgilityEditor(box(t), { barkpark: service().options });
  t.after(app.destroy);
  app.editor.focusBlock('p1');
  app.editor.querySelector('[data-block-id=p1]')?.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.ok(app.editor.querySelector('[data-slot=agility-text]'));
  assert.equal('discarded' in await app.reopen(), false);
});

test('the author writes on in the box they had open as they said yes: it stays, and so does every letter', async (t) => {
  const { state, go, besideIt, openTheirs, open, words } = await conflict(t);
  const field = open();
  const letters = (/** @type {string} */ text) => { for (const letter of text) {
    assert.ok(document.activeElement === field, 'the author writes on in the same place');
    field.setRangeText(letter, field.selectionStart, field.selectionEnd, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  } };
  letters(' One');
  state.hold = true;
  const opening = openTheirs();
  letters(' two');
  await pause(5);
  letters(' three');
  go();
  await assert.rejects(opening, /^Error: A text was opened or changed while the page was being opened\./);
  letters(' four.');
  assert.equal(field.value, 'Mine one. One two three four.');
  state.hold = false;
  await openTheirs();
  assert.match(words(besideIt), /Mine one\. One two three four\./);
});

test('a text box with nothing new in it, in a window that isn’t in front, doesn’t stop it', async (t) => {
  const { host, open, openTheirs, words } = await conflict(t);
  open();
  document.hasFocus = () => false;
  t.after(() => { Reflect.deleteProperty(document, 'hasFocus'); });
  await openTheirs();
  assert.match(words(host), /Their words/);
});

test('a token, or a request of the app’s own, that never answers: the limit ends it, and the next one goes', async (t) => {
  for (const kind of ['token', 'request']) {
    const server = service(), limit = new AbortController(), never = () => new Promise(() => {});
    let hang = false;
    const app = await mountAgilityEditor(box(t), { barkpark: { ...server.options,
      token: () => hang && kind === 'token' ? /** @type {any} */ (never()) : 'test-only',
      request: (url, init) => hang && kind === 'request' ? /** @type {any} */ (never())
        : server.options.request(url, init) } });
    t.after(app.destroy);
    const besideIt = box(t), { openTheirs } = await run(['theirs'], { mountAgilityEditor, app, besideIt,
      AbortSignal: { timeout: () => limit.signal } }, 'openTheirs');
    app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'p1', set: { text: 'Mine.' } }), 'Edited');
    hang = true;
    const over = (/** @type {Promise<any>} */ work) => Promise.race([work.then(() => 'done', (error) => error),
      pause(50, 'it still waits')]);
    const opening = openTheirs();
    await pause(5);
    limit.abort();
    assert.equal((await over(opening)).message, 'Draft request canceled.', kind);
    assert.equal(besideIt.children.length, 0);
    const slow = new AbortController(), saving = app.save(slow.signal);
    await pause(5);
    slow.abort();
    const stopped = await over(saving);
    assert.equal(stopped.message, 'Draft request canceled.', kind);
    assert.equal(stopped.unconfirmed, kind === 'request', 'only what was sent may be stored');
    hang = false;
    assert.match(JSON.stringify(await app.save()), /Mine\./, kind);
    assert.equal(app.unsaved, false);
  }
});

test('the place is taken away just after the page is replaced: the words are on the page all the same', async (t) => {
  for (const steps of [0, 1, 2, 3, 4, 5, 6, 8, 12]) {
    const { app, besideIt, openTheirs, asks } = await conflict(t);
    app.editor.addEventListener('bp-agility:reopen', async () => {
      for (let i = 0; i < steps; i += 1) await null;
      besideIt.remove();
    });
    const done = await openTheirs();
    assert.match(document.body.textContent ?? '', /Mine one\./, `${steps}`);
    assert.equal(asks(), true);
    done();
    app.destroy();
    assert.doesNotMatch(document.body.textContent ?? '', /Mine one\./, `${steps}`);
  }
});

test('what isn’t a signal is named by save and reopen too, and nothing is sent', async (t) => {
  const server = service(), app = await mountAgilityEditor(box(t), { barkpark: server.options });
  t.after(app.destroy);
  app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'p1', set: { text: 'Mine.' } }), 'Edited');
  const says = { name: 'TypeError',
    message: '`signal` should be an AbortSignal, such as `new AbortController().signal`.' };
  await assert.rejects(app.save(/** @type {any} */ (new Event('click'))), says);
  await assert.rejects(app.reopen({ discard: true, signal: /** @type {any} */ (new AbortController()) }), says);
  assert.deepEqual([server.posts.length, app.unsaved], [0, true]);
  await app.save(/** @type {any} */ (null));
  assert.equal(server.posts.length, 1);
});
