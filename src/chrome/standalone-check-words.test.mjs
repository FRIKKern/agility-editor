// What Check page says while it runs and when it can't run. Publish request waits on the running check instead of
// telling the author to run what they just ran, and a check that couldn't run says so in Check page's words.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { besideCheckPage, createChromeBar, NOT_CHECKED } from './bar.js';
import { bootStandalone } from './standalone-shell.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** Boots the shell with Publish request beside Check page; `answer` is what /api/proof gets back. */
async function fixture(t, /** @type {() => Response | Promise<Response>} */ answer) {
  const { doc, editor, elements, initial, fetch } = standaloneFixture(t);
  const { document } = new JSDOM('').window;
  const bar = createChromeBar(document, { frame: 'wide', onFrame() {}, onUndo() {}, onPublishRequest() {} });
  document.body.append(bar.bar);
  const group = /** @type {HTMLElement} */ (bar.bar.querySelector('[data-slot=agility-publish]'));
  besideCheckPage(group);
  const find = doc.querySelector;
  doc.querySelector = (selector) => selector === '[data-slot=agility-publish]' ? group : find(selector);
  const unchecked = { frame: 'wide', canUndo: false, undoTitle: '', readOnly: false, proofBlock: NOT_CHECKED };
  const sync = () => bar.sync(unchecked);
  let release = () => {};
  fetch.mock.mockImplementation(async (path, options) => {
    if (path === '/api/proof') return new Promise((resolve) => { release = () => resolve(answer()); });
    if (options?.method === 'PUT') return Response.json({ section: JSON.parse(options.body).section, rev: '2' });
    return Response.json(initial);
  });
  await bootStandalone(editor);
  sync();
  const check = () => {
    let completed = Promise.resolve();
    const detail = { waitUntil: (/** @type {Promise<void>} */ work) => { completed = work; } };
    elements.get('check').dispatchEvent(new CustomEvent('action', { detail }));
    return completed;
  };
  const button = group.querySelector('[data-slot=button]');
  const note = () => [group.querySelector('small')?.textContent, button?.getAttribute('title')];
  const said = () => [elements.get('proof-state').textContent, elements.get('proof-summary').textContent];
  const edit = async () => {
    editor.dispatchEvent(new CustomEvent('bp-agility:ops', { detail: {} }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { check, release: () => release(), sync, note, said, edit };
}

test('while Check page runs, Publish request waits for it; if it couldn’t run, it says so', async (t) => {
  const refused = 'Check page needs Chrome to measure the page, and none was found.';
  const answer = () => Response.json({ error: refused }, { status: 503 });
  const { check, release, sync, note, said } = await fixture(t, answer);
  deepEqual(note(), ['Run Check page first', 'Run Check page first']);
  const running = check();
  deepEqual(note(), ['Waiting for Check page', 'Waiting for Check page'], 'not "Run Check page first" mid-check');
  sync();
  deepEqual(note(), ['Waiting for Check page', 'Waiting for Check page'], 'and on a render while it runs');
  release();
  await running;
  deepEqual(said(), ['Couldn’t check', `This version wasn’t checked. ${refused}`],
    'the server’s reason, in plain words, and not "Blocked": nothing in the page was found wrong');
  const couldnt = 'Check page couldn’t run. Try again.';
  deepEqual(note(), [couldnt, couldnt], 'Publish request stays held, and says why');
  sync();
  equal(note()[0], couldnt, 'and on a render after');
  const again = check();
  equal(note()[0], 'Waiting for Check page', 'trying again waits on it again');
  release();
  await again;
  equal(note()[0], couldnt);
});

test('a Check page that can’t reach the server never talks about saving', async (t) => {
  const { check, release, sync, note, said, edit } = await fixture(t,
    () => Promise.reject(new TypeError('Failed to fetch')));
  const running = check();
  release();
  await running;
  deepEqual(said(), ['Couldn’t check',
    'Check page couldn’t reach the editor’s server, so this version wasn’t checked. Try again.']);
  equal(note()[0], 'Check page couldn’t run. Try again.');
  await edit();
  equal(said()[0], 'Not checked yet');
  sync();
  deepEqual(note(), ['Run Check page first', 'Run Check page first'], 'a new version has not been tried yet');
});
