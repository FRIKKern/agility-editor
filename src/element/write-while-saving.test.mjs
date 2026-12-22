// Writing goes on while the page is being saved: no letter waits for the answer, whenever it comes. The page, what is
// stored and the page after a reload agree, and each thing done is one Undo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { DraftConflict } from '../chrome/standalone-save-state.js';
import { initialPage } from '../../test-support/field-flow-service.mjs';
import { leaving } from '../../test-support/save-answers.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')),
  { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
document.hasFocus = () => true;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: (id) => id } });
await import('./bp-agility.js');
const body = document.body.cloneNode(true), quiet = async () => { for (let i = 0; i < 4; i++) await setImmediate(); };

/** A store that answers when it is told to. */
function slowStore() {
  let page = { id: 'story', rev: '1', section: initialPage().sections[0], fields: [], values: {} };
  /** @type {(() => void)[]} */ const waiting = [];
  return {
    fail: /** @type {Error | undefined} */ (undefined), saves: 0,
    get page() { return page; },
    get waiting() { return waiting.length; },
    load: async () => structuredClone(page),
    async save(/** @type {any} */ next) {
      this.saves++;
      const sent = structuredClone(next);
      await new Promise((done) => waiting.push(() => done(undefined)));
      if (this.fail) throw this.fail;
      assert.equal(sent.rev, page.rev, 'each save builds on the one before');
      page = { ...sent, rev: String(Number(page.rev) + 1) };
      return structuredClone(page);
    },
    async answer() { waiting.shift()?.(); await quiet(); },
    /** The reload is quicker than the save. */
    forget() { waiting.length = 0; },
    async settle() { while (waiting.length) await this.answer(); },
  };
}

/** @param {ReturnType<typeof slowStore>} store */
async function mount(store) {
  document.body.replaceWith(body.cloneNode(true));
  const editor = /** @type {any} */ (document.querySelector('bp-agility'));
  editor.draftStore = store;
  await bootStandalone(editor, []);
  const key = async (/** @type {string} */ name, props = {}) => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',
      { key: name, bubbles: true, cancelable: true, ...props }));
    await quiet();
  };
  const box = () => /** @type {any} */ (document.activeElement);
  /** Letters as a browser types them: only in a text that takes them. */
  const type = async (/** @type {string} */ words) => {
    for (const letter of words) {
      const at = box();
      if (at.localName === 'textarea' && !at.readOnly) {
        at.setRangeText(letter, at.selectionStart, at.selectionEnd, 'end');
        at.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await quiet();
    }
  };
  const words = () => editor.section.blocks.map((/** @type {any} */ block) => block.text);
  const open = async (/** @type {string} */ id) => { editor.focusBlock(id); await quiet(); await key('Enter'); };
  return { editor, key, type, words, open, box };
}

/** The page, the stored page and the page after a reload say the same. */
async function agree(/** @type {any} */ page, /** @type {any} */ store, /** @type {string[]} */ want) {
  assert.deepEqual(page.words(), want, 'the page');
  assert.deepEqual(store.page.section, page.editor.section, 'what is stored');
  const again = await mount(store);
  assert.deepEqual(again.words(), want, 'after a reload');
  return again;
}

const TEN = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam', 'Salt', 'Soap', 'Ink', 'Rope', 'Wax'];
for (const every of [1, 2, 3, 5, 8, 13, 100]) test(`ten short paragraphs, an answer after ${every} keys`, async () => {
  window.sessionStorage.clear();
  const store = slowStore(), page = await mount(store), start = page.words();
  let keys = 0;
  const pressed = async () => { if (++keys % every === 0) await store.answer(); };
  await page.open('h1');
  for (const paragraph of TEN) {
    await page.key('Enter');
    await pressed();
    for (const letter of paragraph) { await page.type(letter); await pressed(); }
  }
  await page.key('Escape');
  assert.deepEqual(page.words(), ['Draft', ...TEN, 'Another paragraph'], 'on the page before the last answer');
  await store.settle();
  assert.equal(page.editor.readOnly, false);
  let now = await agree(page, store, ['Draft', ...TEN, 'Another paragraph']);
  for (let left = TEN.length - 1; left >= 0; left--) {
    now.editor.undo();
    await store.settle();
    assert.deepEqual(now.words(), ['Draft', ...TEN.slice(0, left), 'Another paragraph'], 'one Undo for each');
  }
  assert.deepEqual(now.words(), start);
  for (let i = 0; i < TEN.length; i++) { now.editor.redo(); await store.settle(); }
  now = await agree(now, store, ['Draft', ...TEN, 'Another paragraph']);
});

/** One paragraph is on its way to the server, and the caret is in a new one. */
async function during() {
  window.sessionStorage.clear();
  const store = slowStore(), page = await mount(store);
  await page.open('h1');
  await page.key('Enter');
  await page.type('One');
  await page.key('Enter');
  assert.deepEqual([store.waiting, page.editor.readOnly], [1, true]);
  return { store, ...page, page };
}

test('Backspace in the new paragraph goes back to the one above, and the letters after it land there', async () => {
  const { store, key, type, page } = await during();
  await key('Backspace');
  await type('s');
  await key('Escape');
  await store.settle();
  await agree(page, store, ['Draft', 'Ones', 'Another paragraph']);
});

test('Enter twice leaves no empty paragraph, and the letters after it stay', async () => {
  const { store, key, type, page } = await during();
  await key('Enter');
  await type('Two');
  await key('Escape');
  await store.settle();
  await agree(page, store, ['Draft', 'One', 'Two', 'Another paragraph']);
});

test('Enter in the middle, and undo in the fresh text, during a save', async () => {
  const { store, key, type, page, box } = await during();
  await type('Two three');
  box().setSelectionRange(3, 3);
  await key('Enter');
  await type('and');
  await key('Escape');
  assert.deepEqual(page.words(), ['Draft', 'One', 'Two', 'andthree', 'Another paragraph']);
  page.editor.focusBlock(page.editor.section.blocks[3].id);
  await store.settle();
  for (const want of [['Draft', 'One', 'Two', 'three', 'Another paragraph'], ['Draft', 'One', 'Another paragraph'],
    ['Draft', 'Another paragraph']]) {
    page.editor.undo();
    await store.settle();
    assert.deepEqual(page.words(), want);
  }
  await agree(page, store, ['Draft', 'Another paragraph']);
  const next = await during();
  await next.type('Two');
  await next.key('Enter');
  await next.key('z', { ctrlKey: true });
  assert.deepEqual(next.words(), ['Draft', 'One', 'Another paragraph'], 'at once, not after the save');
  await next.store.settle();
  await agree(next.page, next.store, ['Draft', 'One', 'Another paragraph']);
});

test('Escape and another paragraph, or a press straight on it, during a save', async () => {
  const first = await during();
  await first.type('Two');
  await first.key('Escape');
  await first.open('p1');
  await first.type('!');
  await first.key('Escape');
  await first.store.settle();
  await agree(first.page, first.store, ['Draft', 'One', 'Two', 'Another paragraph!']);
  const { store, type, open, key, page } = await during();
  await type('Two');
  await open('p1');
  await type('!');
  await key('Escape');
  await store.settle();
  await agree(page, store, ['Draft', 'One', 'Two', 'Another paragraph!']);
});

test('a save that fails meanwhile: the words stay, the page says so, and the next save takes them all', async () => {
  const { store, key, type, page, editor } = await during();
  await type('Tw');
  store.fail = new Error('Offline');
  await store.answer();
  assert.equal(editor.getAttribute('draft-unsaved'), '');
  assert.match(document.querySelector('#draft-error').textContent, /Your edits are still here/);
  await type('o');
  store.fail = undefined;
  await key('Escape');
  await store.settle();
  assert.equal(editor.hasAttribute('draft-unsaved'), false);
  await agree(page, store, ['Draft', 'One', 'Two', 'Another paragraph']);
});

test('a save that is refused meanwhile takes neither the caret nor a letter', async () => {
  const { store, key, type, words, editor } = await during();
  await type('Tw');
  store.fail = new DraftConflict('This page changed somewhere else, so your last edit wasn’t saved.');
  await store.answer();
  await type('o');
  await key('Enter');
  await type('Three');
  await key('Escape');
  assert.deepEqual(words(), ['Draft', 'One', 'Two', 'Three', 'Another paragraph']);
  assert.equal(editor.getAttribute('draft-unsaved'), 'conflict');
  assert.match(document.querySelector('#draft-error').textContent, /changed somewhere else/);
  assert.equal(store.waiting, 0, 'nothing is written over the other version');
});

test('a reload between two saves keeps the steps of the page that was stored, and no more', async () => {
  const { store, key, type } = await during();
  await type('Two');
  await key('Enter');
  await store.answer();
  assert.equal(store.waiting, 1, 'the second is on its way');
  store.forget();
  const again = await mount(store);
  assert.deepEqual(again.words(), ['Draft', 'One', 'Another paragraph']);
  again.editor.undo();
  await store.settle();
  assert.deepEqual(again.words(), ['Draft', 'Another paragraph']);
  assert.equal(again.editor.undo(), false);
});

test('only a writer’s step goes on during a save: everything else, and any other lock, still waits', async () => {
  const { store, editor, key } = await during();
  const before = editor.section;
  assert.equal(editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'No' } }), false);
  assert.deepEqual(editor.section, before);
  await key('Backspace');
  await key('Escape');
  await store.settle();
  assert.equal(document.querySelector('[data-slot=agility-text]'), null);
  editor.readOnly = true;
  editor.focusBlock('p1');
  document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(document.querySelector('[data-slot=agility-text]'), null);
});

test('leaving the page warns whenever something is not stored, also after a save that failed', async (t) => {
  const warns = leaving(window, t), { mountPage } = await import('./standalone-leave.js');
  window.sessionStorage.clear();
  const store = slowStore(), { editor, key, type, open, words, box } = await mount(store);
  mountPage(document, editor);
  const check = (/** @type {string} */ when) => {
    const typed = box().localName === 'textarea' && box().value;
    const lacking = typed || String(words()) !== String(store.page.section.blocks.map((block) => block.text));
    if (lacking) assert.equal(warns(), true, when);
  };
  await open('h1');
  for (const [i, paragraph] of TEN.entries()) {
    await key('Enter');
    check(`Enter before ${paragraph}`);
    for (const letter of paragraph) { await type(letter); check(`${letter} in ${paragraph}`); }
    store.fail = i === 4 ? new Error('Offline') : undefined;
    if (i % 2 === 0) await store.answer();
    check(`an answer after ${paragraph}`);
  }
  await key('Escape');
  check('Escape');
  await store.settle();
  assert.deepEqual(words(), ['Draft', ...TEN, 'Another paragraph']);
  assert.equal(warns(), false, 'all is stored');
});
