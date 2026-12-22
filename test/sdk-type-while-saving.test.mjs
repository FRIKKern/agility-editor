// An app that saves after every edit while its author types on: no letter waits for Barkpark's answer or is lost,
// `unsaved` is true whenever Barkpark lacks a word, and each paragraph is one Undo.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { service } from '../test-support/field-flow-service.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
document.hasFocus = () => true;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
const host = document.querySelector('main');
const quiet = async () => { for (let i = 0; i < 4; i++) await setImmediate(); };
const TEN = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam', 'Salt', 'Soap', 'Ink', 'Rope', 'Wax'];
const LAST = 'Another paragraph';

/** An app whose saves are answered when the test says so. @param {import('node:test').TestContext} t */
async function mount(t) {
  const backend = service();
  /** @type {(() => void)[]} */ const waiting = [];
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method === 'POST') await new Promise((done) => waiting.push(() => done(undefined)));
    return backend.options.request(url, init);
  };
  const app = await mountAgilityEditor(host, { barkpark: { ...backend.options, request } });
  t.after(app.destroy);
  const { editor } = app;
  let saving = false;
  /** @type {Error[]} */ const refused = [];
  async function save() {
    if (saving) return;
    saving = true;
    try { while (app.dirty) await app.save(); } catch (error) { refused.push(error); } finally { saving = false; }
  }
  editor.addEventListener('bp-agility:ops', save);
  const answer = async () => { waiting.shift()?.(); await quiet(); };
  const settle = async () => { while (waiting.length) await answer(); };
  const words = () => editor.section.blocks.map((/** @type {any} */ block) => block.text);
  const stored = () => backend.page.sections[0].blocks.map((/** @type {any} */ block) => block.text);
  const box = () => /** @type {any} */ (document.activeElement);
  /** Barkpark lacks something: the page differs, or a box holds words of its own. */
  const check = () => {
    const at = box(), typed = at?.localName === 'textarea' && at.value && !words().includes(at.value);
    if (typed || String(words()) !== String(stored())) assert.equal(app.unsaved, true, `${words()} / ${at?.value}`);
  };
  const key = async (/** @type {string} */ name) => {
    box().dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    await quiet();
    check();
  };
  const type = async (/** @type {string} */ text) => {
    for (const letter of text) {
      const at = box();
      if (at.localName === 'textarea' && !at.readOnly) {
        at.setRangeText(letter, at.selectionStart, at.selectionEnd, 'end');
        at.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await quiet();
      check();
    }
  };
  const open = async (/** @type {string} */ id) => { editor.focusBlock(id); await quiet(); await key('Enter'); };
  /** The page, what Barkpark holds, and the page opened again. */
  const agree = async (/** @type {string[]} */ want) => {
    assert.deepEqual([words(), stored(), app.unsaved], [want, want, false]);
    await app.reopen();
    assert.deepEqual(words(), want);
  };
  return { app, editor, backend, waiting, refused, save, answer, settle, words, stored, key, type, open, agree };
}

for (const every of [1, 2, 3, 5, 8, 13, 100]) test(`ten paragraphs, an answer after ${every} keys`, async (t) => {
  const { app, answer, settle, words, key, type, open, agree, refused } = await mount(t);
  let keys = 0;
  const pressed = async () => { if (++keys % every === 0) await answer(); };
  await open('h1');
  for (const paragraph of TEN) {
    await key('Enter');
    await pressed();
    for (const letter of paragraph) { await type(letter); await pressed(); }
  }
  await key('Escape');
  assert.deepEqual(words(), ['Draft', ...TEN, LAST], 'on the page before the last answer');
  await settle();
  for (let left = TEN.length - 1; left >= 0; left--) {
    app.undo();
    await settle();
    assert.deepEqual(words(), ['Draft', ...TEN.slice(0, left), LAST], 'one Undo for each');
  }
  for (const _ of TEN) { app.redo(); await settle(); }
  await agree(['Draft', ...TEN, LAST]);
  assert.deepEqual(refused, []);
});

/** One paragraph is on its way to Barkpark, and the caret is in a new one.
 * @param {import('node:test').TestContext} t */
async function during(t) {
  const page = await mount(t);
  await page.open('h1');
  await page.key('Enter');
  await page.type('One');
  await page.key('Enter');
  assert.equal(page.waiting.length, 1);
  return page;
}

test('Escape and a paragraph elsewhere during a save', async (t) => {
  const { type, key, open, settle, agree } = await during(t);
  await type('Two');
  await key('Escape');
  await open('p1');
  await type('!');
  await key('Escape');
  await settle();
  await agree(['Draft', 'One', 'Two', LAST + '!']);
});

test('straight to a paragraph elsewhere during a save', async (t) => {
  const { type, key, open, settle, agree } = await during(t);
  await type('Two');
  await open('p1');
  await type('!');
  await key('Escape');
  await settle();
  await agree(['Draft', 'One', 'Two', LAST + '!']);
});

for (const status of [500, 412]) test(`a save that ends in ${status} while the author types on`, async (t) => {
  const { app, backend, type, key, answer, settle, words, stored, agree, refused } = await during(t);
  await type('Tw');
  backend.fail(status);
  await answer();
  assert.deepEqual([refused.length, app.unsaved], [1, true]);
  await type('o');
  await key('Enter');
  await type('Three');
  await key('Escape');
  await settle();
  const want = ['Draft', 'One', 'Two', 'Three', LAST];
  assert.deepEqual([words(), stored(), app.unsaved], [want, ['Draft', LAST], true]);
  if (status === 412) return;
  backend.fail(0);
  const saved = app.save();
  await settle();
  await saved;
  await agree(want);
});
