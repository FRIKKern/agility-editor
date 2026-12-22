// The Paper app as an author meets it: its own page, script and server, over a fake Barkpark with recorded answers.
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { JSDOM } from 'jsdom';
import { paperHandler } from '../examples/paper-consumer/server.mjs';
import { answering, leaving, NAME } from './save-answers.mjs';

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
Object.assign(globalThis, { document, customElements, DOMParser, HTMLElement, Event, CustomEvent, location,
  CSS: { escape: (/** @type {string} */ id) => id } });
const template = document.body.cloneNode(true);
const env = { BARKPARK_URL: 'https://example.org', BARKPARK_WORKSPACE: 'w', BARKPARK_PROJECT: 'p',
  BARKPARK_DATASET: 'test', BARKPARK_PAGE_ID: 'story', BARKPARK_TOKEN: 'test-only' };
export const HEAD = 'Barkpark draft · ';
export const NOT_SAVED = HEAD + 'Not saved. Your words are still here.\n';
export const TEXT = (/** @type {number} */ now) =>
  `${NAME}: the text can be at most 500 characters, now ${now}. Shorten it.`;
let run = 0;

/** @param {any} t @param {ReturnType<typeof answering>} [backend] a page's own, to open that page again */
export async function paper(t, backend = answering()) {
  document.body.replaceWith(template.cloneNode(true));
  const leave = leaving(window, t);
  const online = local(paperHandler(env, /** @type {any} */ (backend.options.request)));
  /** @type {any} */ let route = online;
  t.mock.method(globalThis, 'fetch', (path, init) => route(new URL(path, origin).href, init));
  await import('../examples/paper-consumer/app.js?refused=' + ++run);
  const get = (/** @type {string} */ selector) => document.querySelector(selector);
  const status = get('#status'), editor = get('bp-agility');
  assert.equal(status.dataset.state, 'ready', status.textContent);
  // Paper waits for an open form to close. One a failed test left open would keep the run alive.
  t.after(() => editor.replaceChildren());
  const state = (/** @type {string} */ next) => new Promise((accept, reject) => {
    const observer = new window.MutationObserver(() => {
      if (status.dataset.state === next) { observer.disconnect(); clearTimeout(late); accept(undefined); }
    });
    const late = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Paper never got to ${next}: ${status.textContent}`));
    }, 4000);
    observer.observe(status, { attributes: true, attributeFilter: ['data-state'] });
  });
  const write = (/** @type {string} */ text) =>
    assert.ok(editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  const words = () => editor.section.blocks[1].text;
  const kept = () => backend.page.sections[0].blocks[1].text;
  const press = (/** @type {string} */ label) =>
    get(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  const type = (/** @type {any} */ box, /** @type {string} */ text) => {
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { backend, press, type, get, status, editor, state, write, words, kept, leave,
    lose() { route = async () => { throw new TypeError('Failed to fetch'); }; }, find() { route = online; } };
}
