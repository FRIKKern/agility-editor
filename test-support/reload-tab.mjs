// The standalone app in one browser tab that can be reloaded, over the real local server or a stand-in for Barkpark.
// A test decides what happens to the next save or Reset: stored with its answer held back or cut off, never
// sent, or refused.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { startDevServer } from '../scripts/dev.mjs';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { barkparkDraft } from '../src/chrome/barkpark-draft.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { service } from './field-flow-service.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')),
  { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
await import('../src/element/bp-agility.js');
/** How the tab came to the page, as the browser tells it. */
let came = 'navigate';
window.performance.getEntriesByType = (/** @type {string} */ type) =>
  /** @type {any} */ (type === 'navigation' ? [{ type: came }] : []);
const template = document.body.cloneNode(true);

/** The words of a page, as Agility's own server and Barkpark hold them. @param {any} page */
const headingOf = (page) => (page.section ?? page.sections[0]).blocks[0];

/** Barkpark's page, over a stand-in that says its own revisions and adds `_type` to what it reads, as Barkpark does. */
function barkpark() {
  const backend = service();
  const typed = (/** @type {any} */ page) => ({ ...page, sections: page.sections.map((/** @type {any} */ each) => ({
    ...each, _type: 'section', blocks: each.blocks.map((/** @type {any} */ block) => ({ ...block, _type: block.type })),
  })) });
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method === 'GET') return Response.json({ result: typed(backend.page) });
    const { ifRevisionID } = JSON.parse(init.body).mutations[0].patch;
    return ifRevisionID === backend.page.rev ? backend.options.request(url, init)
      : Response.json({ error: { code: 'precondition_failed' } }, { status: 412 });
  };
  return { backend, request };
}

/** @param {import('node:test').TestContext} t
 * @param {{ barkpark?: boolean, agent?: { name: string, token: string } }} [on] */
export async function openReloadTab(t, { barkpark: onBarkpark = false, agent } = {}) {
  let server = await startDevServer(0, undefined, undefined, agent);
  t.after(() => server.close());
  const leave = () => window.dispatchEvent(new Event('pagehide'));
  t.after(() => { leave(); });
  const remote = onBarkpark ? barkpark() : undefined;
  const talk = globalThis.fetch;
  /** @typedef {'held' | 'lost' | 'cut' | number} Fate */
  /** @type {{ how: Fate, done: (it: any) => void } | undefined} */ let next;
  let unread = false;
  /** @param {any} path @param {any} init @param {() => Promise<Response>} send */
  const through = async (path, init, send) => {
    if (unread && !init?.method) { unread = false; throw new TypeError('Failed to fetch'); }
    const fate = init?.method === 'PUT' || init?.method === 'POST' ? next : undefined;
    if (!fate) return send();
    next = undefined;
    const arrive = async () => {
      const answer = await send();
      await answer.text();
      return answer.status;
    };
    if (typeof fate.how === 'number') {
      fate.done(fate.how);
      return Response.json({ error: 'No.' }, { status: fate.how });
    }
    fate.done(fate.how === 'lost' ? arrive : await arrive());
    if (fate.how === 'cut') throw new TypeError('Failed to fetch');
    // The page never hears back: it is gone before the answer is.
    return new Promise(() => {});
  };
  t.mock.method(globalThis, 'fetch', (/** @type {string} */ path, /** @type {RequestInit} */ init) =>
    through(path, init, () => talk(new URL(path, server.url), init)));
  const fate = (/** @type {Fate} */ how) =>
    /** @type {Promise<any>} */ (new Promise((done) => { next = { how, done }; }));

  /** @type {any} */ let editor;
  // The editor counts its own edits up at once, so its `rev` doesn't say what the server answered. This does.
  let heard = '';
  /** @type {(fields: any[]) => void} */ let setFields;
  const open = async (/** @type {string} */ type) => {
    came = type;
    const shut = unread;
    leave();
    document.body.replaceWith(template.cloneNode(true));
    editor = document.querySelector('bp-agility');
    if (remote) {
      editor.draftStore = barkparkDraft({ ...remote.backend.options, request: /** @type {any} */ ((
        /** @type {any} */ url, /** @type {any} */ init) => through(url, init, () => remote.request(url, init))) });
    }
    await bootStandalone(editor, [{ id: 'heard', mount: (ctx) => {
      ({ setFields } = ctx);
      return (draft) => { heard = draft.rev; };
    } }]);
    assert.equal(editor.readOnly, shut, 'it opened if it was read');
  };
  const reload = () => open('reload');
  const text = (/** @type {string} */ id) => document.getElementById(id).textContent;
  const draft = async () => remote ? structuredClone(remote.backend.page)
    : (await talk(new URL('/api/draft', server.url))).json();
  const put = async (/** @type {any} */ page) => {
    const { status } = await talk(new URL('/api/draft', server.url), { method: 'PUT', body: JSON.stringify(page) });
    assert.equal(status, 200);
  };
  const until = async (/** @type {() => any} */ done, /** @type {() => string} */ what) => {
    const deadline = performance.now() + 5000;
    while (!done()) {
      if (performance.now() > deadline) assert.fail(what());
      await pause(5);
    }
  };
  const yes = (/** @type {any} */ dialog, /** @type {string} */ value) => dialog.dispatchEvent(
    new CustomEvent('openchange', { detail: { value: false, returnValue: value } }));
  // What the server tells of an agent's steps. Each page listens for itself.
  /** @type {any} */ (window).EventSource = class {
    closed = new AbortController();
    /** @param {string} path */ constructor(path) {
      t.after(() => this.close());
      talk(new URL(path, server.url), { signal: this.closed.signal }).then(async ({ body }) => {
        for await (const part of body.pipeThrough(new TextDecoderStream())) {
          for (const [, data] of part.matchAll(/^data: (.*)$/gm)) this.onmessage({ data });
        }
      }).catch(() => {});
    }
    /** @type {(event: { data: string }) => void} */ onmessage = () => {};
    close() { this.closed.abort(); }
  };
  window.sessionStorage.clear();
  await open('navigate');
  return {
    get editor() { return editor; },
    /** The revision the server last told the page of. */
    get heard() { return heard; },
    reload, draft,
    /** From a link or the address. */
    visit: () => open('navigate'),
    /** The author went to another page and pressed Back. */
    back: () => open('back_forward'),
    /** The next save is stored and its answer never arrives. Resolves with the server's status once it is stored. */
    holdAnswer: () => fate('held'),
    /** The next save never reaches the server. Resolves once the page has sent it, with a way to
     * let it arrive late, which gives the server's status. */
    loseSave: () => fate('lost'),
    /** The next save is stored, and the connection breaks before the answer. */ cutAnswer: () => fate('cut'),
    /** The next save is refused. @param {number} status */ refuse: (status) => fate(status),
    /** No answer to the next read. */ failRead() { unread = true; },
    heading: () => headingOf(editor).heading ?? headingOf(editor).text,
    /** Edits the heading; the save starts by itself. @param {string} heading */
    edit(heading) {
      const { id, type } = editor.section.blocks[0];
      const set = type === 'heading' ? { heading } : { text: heading };
      assert.ok(editor.apply({ op: 'patch-block', id, set }, `Heading ${heading}`), 'the edit applied');
    },
    /** Fills the heading from a new field, as the panel does. */
    bind() {
      setFields([...editor.fields, { name: 'headliner', title: 'Headliner', type: 'string' }]);
      const { id } = editor.section.blocks[0];
      assert.ok(editor.apply({ op: 'set-block-binding', id, field: 'headliner' }, 'Filled from Headliner'));
    },
    /** Waits until the page knows that `rev` is saved. @param {string} rev */
    saved: (rev) => until(() => !editor.readOnly && heard === rev,
      () => `revision ${rev}: at ${heard}, ${text('draft-error')}`),
    /** Waits until the page says this about saving. @param {RegExp} words */
    says: (words) => until(() => words.test(text('draft-error') + text('reset-status'))
      && !editor.hasAttribute('draft-saving'), () => `${words}: ${text('draft-error')}`),
    /** Another tab changes the page. @param {(page: any) => void} change */
    async elsewhere(change) {
      const page = await draft();
      change(page);
      if (!remote) return put(page);
      const { sections, fields, values } = page, { options } = remote.backend;
      await options.request('https://example.org/w/w/p/p/v2025-02-19/data/mutate/test', { method: 'POST',
        headers: { authorization: 'Bearer test-only', 'content-type': 'application/json' },
        body: JSON.stringify({ mutations: [{ patch: { id: 'drafts.story', ifRevisionID: page.rev,
          set: { sections, fields, values } } }] }) });
    },
    /** An agent changes the first paragraph, and the page takes the step in. @param {string} words */
    async agentWrites(words) {
      const { rev, section } = await draft(), { id } = section.blocks.find((/** @type {any} */ { text }) => text);
      const { status } = await talk(new URL('/v1/data/doc/verification/page/drafts.m1-page/ops', server.url), {
        method: 'POST', headers: { authorization: `Bearer ${agent.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ op: { op: 'patch-block', id, patch: { text: words } }, ifRev: rev }) });
      assert.equal(status, 200);
      await until(() => heard === String(Number(rev) + 1), () => `the agent's step: at ${heard}`);
    },
    /** The server starts over (as `next`) with another page, at revision `rev`.
     * @param {number} rev @param {(page: any) => void} change */
    async restart(rev, change, next = startDevServer(0)) {
      await server.close();
      server = await next;
      const page = await draft();
      delete page.rev;
      change(page);
      while (Number((await draft()).rev) < rev) await put(page);
    },
    /** Presses Reset, and says yes. */ reset: () => yes(document.getElementById('reset-dialog'), 'reset'),
    /** Presses Undo reset, and yes. */
    undoReset() {
      document.getElementById('undo-reset').dispatchEvent(new Event('action'));
      const dialog = /** @type {any} */ (document.querySelector('#reset-dialog + ui-dialog'));
      if (dialog.open) yes(dialog, 'undo');
    },
    /** Presses Load newer version, and says yes. */
    load() {
      document.getElementById('load-newer').dispatchEvent(new Event('action'));
      const dialog = /** @type {any} */ (document.querySelector('[data-slot=agility-conflict] + ui-dialog'));
      if (dialog.open) yes(dialog, 'load');
    },
    /** What this tab keeps in the browser, as text for another tab. */
    kept: () => JSON.stringify({ ...window.sessionStorage }),
    /** A tab with what `kept` gave: the other tab after Duplicate, or this one again. @param {string} kept */
    async duplicate(kept) {
      window.sessionStorage.clear();
      for (const [key, value] of Object.entries(JSON.parse(kept))) window.sessionStorage.setItem(key, value);
      await open('back_forward');
    },
    /** What the page says and keeps about Undo, and what it says about saving. */
    state: () => ({
      note: text('reset-status'), error: text('draft-error'),
      undo: editor[STANDALONE_HISTORY]().steps('undo').length, redo: editor[STANDALONE_HISTORY]().steps('redo').length,
    }),
  };
}
