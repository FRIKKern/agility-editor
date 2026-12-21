// The Paper app as an author meets it: its own page, script and server, over a fake Barkpark with recorded answers.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { answering, leaving, long, NAME, RAW } from '../test-support/save-answers.mjs';

const host = '127.0.0.1:4174', origin = 'http://' + host;
function local(handler) {
  return async (url, { method = 'GET', headers = {}, body } = {}) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      socket: { localPort: 4174 }, method, url: String(url).slice(origin.length),
      headers: { host, ...Object.fromEntries(new Headers(headers)) },
    });
    let status, response, fields;
    await handler(req, {
      writeHead(code, sent) { status = code; fields = sent; },
      end(data) { response = new Response(data, { status, headers: fields }); },
    });
    return response;
  };
}
const { window } = new JSDOM(await (await local(paperHandler({}))(origin + '/')).text(), { url: origin });
const { document, customElements, DOMParser, HTMLElement, Event, CustomEvent, location } = window;
Object.assign(globalThis, { document, customElements, DOMParser, HTMLElement, Event, CustomEvent, location });
const template = document.body.cloneNode(true);
const env = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
  BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
const HEAD = 'Barkpark draft · ';
const NOT_SAVED = HEAD + 'Not saved. Your words are still here.\n';
const TEXT = (/** @type {number} */ now) =>
  `${NAME}: the text can be at most 500 characters, now ${now}. Shorten it.`;
let run = 0;

async function paper(t) {
  document.body.replaceWith(template.cloneNode(true));
  const leave = leaving(window, t);
  const backend = answering();
  /** @type {any} */ let route = local(paperHandler(env, /** @type {any} */ (backend.options.request)));
  t.mock.method(globalThis, 'fetch', (path, init) => route(new URL(path, origin).href, init));
  await import('../examples/paper-consumer/app.js?refused=' + ++run);
  const get = (/** @type {string} */ selector) => document.querySelector(selector);
  const status = get('#status'), editor = get('bp-agility');
  assert.equal(status.dataset.state, 'ready', status.textContent);
  const state = (/** @type {string} */ next) => new Promise((accept) => {
    const observer = new window.MutationObserver(() => {
      if (status.dataset.state === next) { observer.disconnect(); accept(undefined); }
    });
    observer.observe(status, { attributes: true, attributeFilter: ['data-state'] });
  });
  const write = (/** @type {string} */ text) =>
    assert.ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  const words = () => editor.section.blocks[1].text;
  const kept = () => backend.page.sections[0].blocks[1].text;
  return { backend, get, status, editor, state, write, words, kept, leave,
    lose() { route = async () => { throw new TypeError('Failed to fetch'); }; } };
}

test('a draft saved with a broken rule is calm, names the field and clears with the next good save', async (t) => {
  const { backend, get, status, editor, state, write, kept, leave } = await paper(t);
  assert.equal(leave(), false, 'nothing is unsaved');
  backend.answer = 'production-several';
  write(long(612));
  assert.equal(leave(), true, 'the edit is not saved yet');
  await state('saved');
  assert.equal(kept(), long(612));
  const lines = status.textContent.split('\n');
  assert.deepEqual(lines.slice(0, 2), [HEAD + 'Saved', 'This must be fixed before the page can be published:']);
  assert.equal(lines[3], TEXT(612));
  assert.doesNotMatch(status.textContent, RAW);
  assert.equal(status.hasAttribute('data-not-saved'), false);
  assert.equal(leave(), false);
  const buttons = [...get('#go-to-fix').querySelectorAll('button')];
  assert.deepEqual(buttons.map((button) => button.textContent), ['Go to ' + NAME, 'Go to Action “Return to the top”']);
  buttons[0].click();
  assert.deepEqual(editor.selected, ['p1']);
  get('#reopen').click();
  await state('saved');
  assert.match(status.textContent, /^Barkpark draft · Reopened\nThis must be fixed/, 'reopening fixes nothing');
  backend.answer = undefined;
  write('Short');
  await state('saved');
  assert.equal(status.textContent, HEAD + 'Saved');
  assert.equal(get('#go-to-fix').hidden, true);
  assert.equal(leave(), false);
});

test('a refused save stands until it is solved, keeps the words and undo, and is read out once', async (t) => {
  const { backend, get, status, editor, state, write, words, kept, leave } = await paper(t);
  const before = words();
  backend.answer = 'strict-several';
  write(long(612));
  await state('error');
  assert.equal(status.textContent.startsWith(NOT_SAVED + 'Barkpark rejected this page.'), true, status.textContent);
  assert.ok(status.textContent.includes(TEXT(612)));
  assert.doesNotMatch(status.textContent, RAW);
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.equal(status.hasAttribute('data-not-saved'), true);
  assert.equal(get('#go-to-fix button').textContent, 'Go to ' + NAME);
  assert.equal(leave(), true);
  assert.equal(words(), long(612));
  assert.equal(kept(), before);

  write(long(611));
  assert.equal(status.dataset.state, 'dirty');
  assert.equal(status.textContent.startsWith(NOT_SAVED), true, 'the error stays while the author writes');
  await state('error');
  assert.ok(status.textContent.includes(TEXT(611)));
  assert.equal(status.getAttribute('aria-live'), 'off', 'only the count changed');

  editor.undo();
  assert.equal(words(), long(612));
  editor.undo();
  assert.equal(words(), before);
  assert.equal(status.textContent, HEAD + 'Saved', 'the saved page is back');
  assert.equal(leave(), false);
  editor.redo();
  backend.answer = undefined;
  await state('saved');
  assert.equal(kept(), long(612));
  assert.equal(status.textContent, HEAD + 'Saved');
  assert.equal(leave(), false);
});

test('Save tries again after a refusal, and says so if it is refused again', async (t) => {
  const { backend, get, status, state, write, kept, leave } = await paper(t);
  backend.answer = 'strict-too-long';
  write('Short');
  await state('error');
  assert.match(status.textContent, /The section’s title can be at most 80 characters\./);
  assert.equal(get('#go-to-fix').hidden, true, 'the title is not on the canvas');
  get('#save').click();
  assert.equal(status.textContent, NOT_SAVED.trim() + ' Trying again…');
  await state('error');
  assert.equal(status.getAttribute('aria-live'), 'polite');
  backend.answer = undefined;
  get('#save').click();
  await state('saved');
  assert.equal(kept(), 'Short');
  assert.equal(leave(), false);
});

for (const [answer, why] of [
  ['production-too-large', 'The page is too big for Barkpark: 11.5 MB, and it can be at most 10 MB. '
    + 'Use smaller images or shorten the page.'],
  ['production-too-many', 'Barkpark is getting too many saves right now. Try again in a moment.'],
  ['production-old-revision', 'This page changed elsewhere, so your last edit wasn’t saved. '
    + 'Your edits are still here. Copy your words, then reload this page to get the newer version.'],
  [() => new Response('<h1>Error</h1>', { status: 500 }),
    'Barkpark had a problem, so the save isn’t confirmed. Try again in a moment.'],
]) {
  test('Paper says why it is not saved: ' + why, async (t) => {
    const { backend, get, status, state, write, words, kept, leave } = await paper(t);
    backend.answer = /** @type {any} */ (answer);
    write('Words to keep');
    await state('error');
    assert.equal(status.textContent, NOT_SAVED + why);
    assert.equal(words(), 'Words to keep');
    assert.equal(leave(), true);
    backend.answer = undefined;
    get('#save').click();
    await state('saved');
    assert.equal(kept(), 'Words to keep');
    assert.equal(leave(), false);
  });
}

test('a lost connection keeps the warning until a save is confirmed, even after Undo', async (t) => {
  const { status, editor, state, write, leave, lose } = await paper(t);
  lose();
  write('Words to keep');
  await state('error');
  assert.equal(status.textContent, NOT_SAVED + 'Could not reach Barkpark. Check your connection and try again.');
  editor.undo();
  assert.equal(status.textContent.startsWith(NOT_SAVED), true, 'the lost save may have landed');
  assert.equal(leave(), true);
  await state('error');
});

test('too many saves: writing on waits for the pause Barkpark asked for, then saves once', async (t) => {
  const { backend, state, write, kept } = await paper(t);
  backend.answer = 'production-too-many';
  write('One');
  await state('error');
  backend.answer = undefined;
  write('Two');
  write('Three');
  await pause(600);
  assert.equal(backend.saves, 1, 'no save inside the pause');
  await state('saved');
  assert.equal(backend.saves, 2);
  assert.equal(kept(), 'Three');
});

test('nothing is sent again without an edit or Save', async (t) => {
  const { backend, state, write } = await paper(t);
  backend.answer = 'strict-several';
  write(long(612));
  await state('error');
  await pause(900);
  assert.equal(backend.saves, 1);
});

test('words typed in an open text box warn before leaving; an untouched or cancelled box does not', async (t) => {
  const { get, status, editor, leave } = await paper(t);
  const press = (/** @type {string} */ label) =>
    get(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  editor.select(['p1']);
  press('Edit paragraph');
  assert.equal(leave(), false);
  const box = get('textarea[aria-label="Paragraph text"]');
  box.value = 'Half a sentence';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  assert.equal(leave(), true);
  get('#save').click();
  assert.equal(status.textContent, HEAD + 'Apply or cancel the paragraph edit first, then save.');
  press('Cancel paragraph');
  assert.equal(leave(), false);
});
