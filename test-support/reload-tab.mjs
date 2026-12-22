// The standalone app in one browser tab that can be reloaded, over the real local server. A test decides what happens
// to the next save: stored with its answer held back, or never sent. Nothing here waits for a moment to pass by luck.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { startDevServer } from '../scripts/dev.mjs';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')),
  { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
await import('../src/element/bp-agility.js');
const template = document.body.cloneNode(true);

/** @param {import('node:test').TestContext} t */
export async function openReloadTab(t) {
  const server = await startDevServer(0);
  t.after(() => server.close());
  const talk = globalThis.fetch;
  /** @type {{ stores: boolean, done: (result: any) => void } | undefined} */ let next;
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ path, /** @type {RequestInit} */ init) => {
    const url = new URL(path, server.url);
    const fate = init?.method === 'PUT' ? next : undefined;
    if (!fate) return talk(url, init);
    next = undefined;
    const arrive = async () => {
      const answer = await talk(url, init);
      await answer.text();
      return answer.status;
    };
    fate.done(fate.stores ? await arrive() : arrive);
    // The page never hears back: it is gone before the answer is.
    return new Promise(() => {});
  });
  const fate = (/** @type {boolean} */ stores) =>
    /** @type {Promise<any>} */ (new Promise((done) => { next = { stores, done }; }));

  /** @type {any} */ let editor;
  // The editor counts its own edits up at once, so its `rev` doesn't say what the server has answered. This does.
  let heard = '';
  const reload = async () => {
    document.body.replaceWith(template.cloneNode(true));
    editor = document.querySelector('bp-agility');
    await bootStandalone(editor, [{ id: 'heard', mount: () => (draft) => { heard = draft.rev; } }]);
    assert.equal(editor.readOnly, false, 'the page opened');
  };
  const text = (/** @type {string} */ id) => document.getElementById(id).textContent;
  const draft = async () => (await talk(new URL('/api/draft', server.url))).json();
  window.sessionStorage.clear();
  await reload();
  return {
    get editor() { return editor; },
    /** The revision the server last told the page of. */
    get heard() { return heard; },
    reload, draft,
    /** The next save is stored and its answer never arrives. Resolves with the server's status once it is stored. */
    holdAnswer: () => fate(true),
    /** The next save never reaches the server. Resolves once the page has sent it, with a way to
     * let it arrive late, which gives the server's status. */
    loseSave: () => fate(false),
    heading: () => editor.section.blocks[0].heading,
    /** Edits the heading; the save starts by itself. @param {string} heading */
    edit(heading) {
      const { id } = editor.section.blocks[0];
      assert.ok(editor.apply({ op: 'patch-block', id, set: { heading } }, `Heading ${heading}`), 'the edit applied');
    },
    /** Waits until the page has heard that `rev` is saved. @param {string} rev */
    async saved(rev) {
      const deadline = performance.now() + 5000;
      while (editor.readOnly || heard !== rev) {
        if (performance.now() > deadline) assert.fail(`revision ${rev}: at ${heard}, ${text('draft-error')}`);
        await pause(5);
      }
    },
    /** Another tab changes the page. @param {(page: any) => void} change */
    async elsewhere(change) {
      const page = await draft();
      change(page);
      const { status } = await talk(new URL('/api/draft', server.url), { method: 'PUT', body: JSON.stringify(page) });
      assert.equal(status, 200);
    },
    /** What the page says and keeps about Undo, and what it says about saving. */
    state: () => ({
      note: text('reset-status'), error: text('draft-error'),
      undo: editor[STANDALONE_HISTORY]().steps('undo').length, redo: editor[STANDALONE_HISTORY]().steps('redo').length,
    }),
  };
}
