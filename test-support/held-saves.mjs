// Someone writing while every save waits until the test answers it, without a browser: on Agility's own page (`own`)
// and in an app that mounts the editor and saves after each edit (`app`). Both give the same writer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { DraftConflict } from '../src/chrome/standalone-save-state.js';
import { initialPage, service } from './field-flow-service.mjs';
import { leaving } from './save-answers.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')),
  { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
document.hasFocus = () => true;
// jsdom reads no style of a ::before: it prints that with a stack each time, and answers with the element's own. The
// same answer here, unprinted: with every page of a file listening, one file printed 417,000 lines and ran out of time.
const { getComputedStyle } = window;
window.getComputedStyle = (/** @type {Element} */ el) => getComputedStyle.call(window, el);
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
// Before the editor is known here: it fills in its bar when it starts.
const body = document.body.cloneNode(true);
await import('../src/element/bp-agility.js');
const { mountPage } = await import('../src/element/standalone-leave.js');
export const FAILURES = /** @type {const} */ (['500', 'lost', 'refused', 'conflict']);
export const view = window;
export const quiet = async () => { for (let i = 0; i < 4; i++) await setImmediate(); };
const wordsOf = (/** @type {any} */ section) => section.blocks.map((/** @type {any} */ block) => block.text);

/** What Agility's own pages listen for in the window and the document, from when they open. A page there goes with its
 * window; here the next one gets the same window, and with all of them listening on, every key costs more than the one
 * before. @type {{ on: any, what: any[] }[]} */
let listening = [];
/** Notes the listeners a page adds while it opens, until the answer is called. */
function heard() {
  const back = [window, document].map((/** @type {any} */ on) => {
    const add = on.addEventListener;
    on.addEventListener = (/** @type {any[]} */ ...what) => {
      add.apply(on, what);
      listening.push({ on, what });
    };
    return () => { on.addEventListener = add; };
  });
  return () => { for (const each of back) each(); };
}
/** The pages before this one stop listening, once it is open. Only where this one listens for the same itself: what is
 * added once for a window (when-idle.js, fields-said.js) is not added again, and stays.
 * @param {typeof listening} before */
function stopOthers(before) {
  const same = (/** @type {any} */ a, /** @type {any} */ b) => a.on === b.on && a.what[0] === b.what[0]
    && typeof a.what[1] === 'function' && String(a.what[1]) === String(b.what[1]);
  const mine = listening;
  listening = [...before.filter((old) => {
    const again = mine.filter((each) => same(old, each));
    // The very same function is one listener, now this page's.
    if (again.length && again.every(({ what }) => what[1] !== old.what[1])) old.on.removeEventListener(...old.what);
    return !again.length;
  }), ...mine];
}

/** Answers wait for `answer`. */
function gate() {
  /** @type {(() => void)[]} */ const waiting = [];
  const answer = async () => { waiting.shift()?.(); await quiet(); };
  return {
    held: () => new Promise((done) => waiting.push(() => done(undefined))), answer,
    waiting: () => waiting.length, settle: async () => { await quiet(); while (waiting.length) await answer(); },
  };
}

/** Lets go of a text a test left open, before the next test. First of its `after`s. @param {any} t */
const clear = (t) => t.after(async () => {
  /** @type {any} */ (document.activeElement)?.blur();
  await new Promise((done) => { setTimeout(done, 1); });
  // A page listens to the document for good, so a form left open in it would go on asking before it is left.
  document.querySelector('[data-slot=agility-canvas]')?.replaceChildren();
  document.body.replaceChildren();
  await quiet();
});

/** @param {any} editor */
function writer(editor) {
  const box = () => /** @type {any} */ (document.activeElement);
  const key = async (/** @type {string} */ name, props = {}) => {
    box().dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props }));
    await quiet();
  };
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
  /** Where the next letter lands, or which block has the focus when no text is open. */
  const caret = () => {
    const at = box(), id = at.closest('[data-block-id]')?.dataset.blockId;
    return at.localName === 'textarea' ? [id, at.value, at.selectionStart, at.selectionEnd] : [id];
  };
  const open = async (/** @type {string} */ id) => { editor.focusBlock(id); await quiet(); await key('Enter'); };
  const words = () => /** @type {string[]} */ (wordsOf(editor.section));
  return { editor, box, key, type, caret, open, words };
}

/** Agility's own page. @param {import('node:test').TestContext} t
 * @param {Parameters<typeof bootStandalone>[1]} [panels] @param {{ watch?: boolean }} [also] */
export async function own(t, panels = [], also = {}) {
  const before = listening;
  listening = [];
  clear(t);
  const hold = gate(), warns = leaving(window, t);
  /** @type {any} */
  let page = { id: 'story', rev: '1', section: initialPage().sections[0], fields: [], values: {}, ...also };
  /** @type {Error | undefined} */ let failure;
  /** Whether somebody else has stored a change too. */ let others = false;
  window.sessionStorage.clear();
  async function mount() {
    document.body.replaceWith(body.cloneNode(true));
    const editor = /** @type {any} */ (document.querySelector('bp-agility'));
    editor.draftStore = {
      load: async () => structuredClone(page),
      async save(/** @type {any} */ next) {
        const sent = structuredClone(next);
        await hold.held();
        if (failure) throw failure;
        if (others && sent.rev !== page.rev) throw new DraftConflict('This page changed somewhere else.');
        assert.equal(sent.rev, page.rev, 'each save builds on the one before');
        page = { ...sent, rev: String(Number(page.rev) + 1) };
        return structuredClone(page);
      },
    };
    const done = heard();
    try {
      await bootStandalone(editor, panels);
      mountPage(document, editor);
    } finally { done(); }
    return editor;
  }
  const editor = await mount();
  stopOthers(before);
  return {
    ...writer(editor), ...hold, warns, stored: () => page.section,
    undo: () => editor.undo(), redo: () => editor.redo(),
    /** The next saves end so, until `fail('')`. */
    fail(/** @type {string} */ how) {
      failure = !how ? undefined : how === 'conflict' ? new DraftConflict('This page changed somewhere else.')
        : how === 'lost' ? new TypeError('Failed to fetch') : new Error('No room');
    },
    version: () => page.rev,
    /** Somebody else stores a change. @param {(page: any) => void} change */
    elsewhere(change) {
      others = true;
      page = structuredClone(page);
      change(page);
      page.rev = String(Number(page.rev) + 1);
    },
    unsaved: () => editor.hasAttribute('draft-unsaved'),
    /** What a new visit shows. */
    reopened: async () => wordsOf((await mount()).section),
    /** Load newer version, and yes to losing what isn't saved. */
    async renew() {
      const dialog = document.querySelector('#load-newer ~ ui-dialog, [data-slot=agility-conflict] + ui-dialog');
      document.querySelector('#load-newer').dispatchEvent(new Event('action'));
      await quiet();
      dialog.dispatchEvent(new CustomEvent('openchange', { detail: { value: false, returnValue: 'load' } }));
      await quiet();
    },
  };
}

/** An app over a fake Barkpark. @param {import('node:test').TestContext} t */
async function app(t) {
  clear(t);
  const hold = gate(), warns = leaving(window, t), backend = service();
  let failure = '';
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method === 'POST') await hold.held();
    if (init.method !== 'POST' || !failure) return backend.options.request(url, init);
    if (failure === 'lost') throw new TypeError('Failed to fetch');
    const status = { 500: 500, refused: 422, conflict: 412 }[failure];
    return Response.json({ error: { message: 'No room' } }, { status });
  };
  document.body.replaceChildren(document.createElement('main'));
  const mounted = await mountAgilityEditor(document.querySelector('main'),
    { barkpark: { ...backend.options, request } });
  t.after(mounted.destroy);
  const { editor } = mounted;
  let saving = false, refused = false;
  editor.addEventListener('bp-agility:ops', async () => {
    if (saving) return;
    saving = true;
    // As in the Paper app: one save at a time, and another when the author wrote on meanwhile.
    try {
      while (mounted.dirty) {
        const sent = JSON.stringify(editor.section);
        try { await mounted.save(); refused = false; } catch {
          refused = true;
          if (sent === JSON.stringify(editor.section)) return;
        }
      }
    } finally { saving = false; }
  });
  window.addEventListener('beforeunload', (/** @type {any} */ event) => {
    if (mounted.unsaved) event.preventDefault();
  });
  return {
    ...writer(editor), ...hold, warns, stored: () => backend.page.sections[0], undo: mounted.undo, redo: mounted.redo,
    fail(/** @type {string} */ how) { failure = how; },
    unsaved: () => refused && mounted.unsaved,
    reopened: async () => { await mounted.reopen(); return wordsOf(editor.section); },
    async renew() { await mounted.reopen({ discard: true }); await quiet(); },
  };
}

/** An app that is asked about each step (`accept`), and answers when the test lets it. Until then the editor takes no
 * other step. @param {import('node:test').TestContext} t */
export async function asks(t) {
  clear(t);
  const hold = gate(), page = initialPage().sections[0];
  let failure = '', rev = 1;
  const main = document.createElement('main');
  document.body.replaceChildren(main);
  const mount = (/** @type {any} */ section) => {
    const editor = /** @type {any} */ (document.createElement('bp-agility'));
    editor.accept = async () => {
      await hold.held();
      if (failure) throw new Error('No room');
      return { rev: String(++rev) };
    };
    main.replaceChildren(editor);
    Object.assign(editor, { rev: '1', section });
    return editor;
  };
  const editor = mount(page);
  return {
    ...writer(editor), ...hold, undo: () => editor.undo(), redo: () => editor.redo(),
    fail(/** @type {string} */ how) { failure = how; }, unsaved: () => false,
    reopened: async () => wordsOf(editor.section),
  };
}
export const WAYS = { 'Agility’s own page': own, 'an app': app };
