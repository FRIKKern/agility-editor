// `app.unsaved` answers from what is on the page when it is asked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { storyPage } from '../test-support/save-answers.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
const host = document.querySelector('main');

async function mount(t) {
  const app = await mountAgilityEditor(host, { section: storyPage().sections[0] });
  t.after(app.destroy);
  const get = (/** @type {string} */ selector) => /** @type {any} */ (host.querySelector(selector));
  const key = (/** @type {any} */ target, /** @type {string} */ name) => target.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const type = (/** @type {any} */ box, /** @type {string} */ text) => {
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const press = (/** @type {string} */ label) =>
    get(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  const open = (/** @type {string} */ id) => {
    assert.ok(app.editor.focusBlock(id));
    key(get(`[data-block-id=${id}]`), 'Enter');
    return get('[data-slot=agility-text]');
  };
  return { app, get, key, type, press, open };
}

test('a cleared caption the canvas refused is still unsaved', async (t) => {
  const { app, get, type, open } = await mount(t);
  type(open('img'), '');
  assert.equal(app.unsaved, true);
  const box = get('[data-slot=agility-text]');
  app.editor.readOnly = true;
  app.setViewport('compact');
  // A browser blurs the box a render takes away. jsdom doesn't.
  if (!box.isConnected) box.dispatchEvent(new Event('blur'));
  await new Promise((done) => { setTimeout(done, 20); });
  const again = get('[data-slot=agility-text]');
  assert.ok(again && again !== box, 'the canvas put a new box in place of the refused one');
  assert.equal(again.value, '');
  assert.match(again.title, /not saved/);
  assert.equal(app.unsaved, true);
  app.editor.readOnly = false;
});
