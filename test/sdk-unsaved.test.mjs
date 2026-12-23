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

test('unsaved is false after destroy, and nothing listens any more', async (t) => {
  const { app, get, type, open } = await mount(t);
  type(open('p1'), 'Half a sentence');
  assert.equal(app.unsaved, true);
  const root = get('[data-slot=agility-workspace]');
  app.destroy();
  assert.equal(app.unsaved, false);
  let told = 0;
  app.editor.addEventListener('bp-agility:unsaved', () => { told += 1; });
  const box = document.createElement('textarea');
  box.dataset.slot = 'agility-text';
  root.append(box);
  type(box, 'Later');
  await null;
  assert.equal(told, 0);
  assert.equal(app.unsaved, false);
});

test('unsaved is false right after a box closes, and Reopen works straight away', async (t) => {
  const { app, get, type, press, open } = await mount(t);
  app.editor.select(['p1']);
  press('Edit paragraph');
  type(get('textarea[aria-label="Paragraph text"]'), 'Half a sentence');
  assert.equal(app.unsaved, true);
  press('Cancel paragraph');
  assert.equal(app.unsaved, false);
  await app.reopen();
  type(open('p1'), 'Half a sentence');
  await assert.rejects(app.reopen(), /Save your changes/);
  await app.reopen({ discard: true });
  assert.equal(app.unsaved, false, 'the app has the words of the open text, so they are not in Recovered text too');
  await app.reopen();
});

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

test('an editor on the canvas says for itself whether it holds words', async (t) => {
  const { app, get } = await mount(t);
  let told = 0;
  app.editor.addEventListener('bp-agility:unsaved', () => { told += 1; });
  const box = document.createElement('div');
  box.dataset.slot = 'agility-text';
  box.setAttribute('data-agility-unsaved', 'false');
  get('[data-block-id=p1]').append(box);
  box.dispatchEvent(new Event('input', { bubbles: true }));
  assert.equal(app.unsaved, false, 'its own word counts, not a guess from an event');
  box.setAttribute('data-agility-unsaved', 'true');
  assert.equal(app.unsaved, true, 'a mark set by keyboard needs no event');
  await null;
  assert.equal(told, 1);
  box.setAttribute('data-agility-unsaved', 'false');
  assert.equal(app.unsaved, false);
  await null;
  assert.equal(told, 2);
  box.setAttribute('data-agility-unsaved', 'true');
  box.remove();
  assert.equal(app.unsaved, false);
});

test('unsaved counts a text that lost its place, which holds up no save and no reopening', async (t) => {
  const { app, get, type, key, open } = await mount(t), settled = () => new Promise((done) => { setTimeout(done, 30); });
  /** @type {boolean[]} */ const told = [];
  app.editor.addEventListener('bp-agility:unsaved', () => told.push(app.unsaved));
  app.editor.accept = async () => { throw new Error('No'); };
  type(open('p1'), 'Words of mine');
  key(get('[data-slot=agility-text]'), 'Escape');
  await settled();
  told.length = 0;
  await assert.rejects(app.reopen({ discard: true }), /Finish or cancel the edit that is open first/);
  assert.equal(get('[data-slot=agility-text]').value, 'Words of mine', 'the text the app has refused stays');
  assert.equal(get('[data-slot=agility-recovered]'), null);
  app.editor.section = storyPage().sections[0];
  await settled();
  assert.deepEqual([app.dirty, app.typing, app.toSave, app.unsaved], [false, false, false, true]);
  assert.ok(told.length > 0 && told.every(Boolean), 'an app is never told that it can let go');
  await app.save();
  await app.reopen();
  assert.equal(app.unsaved, true, 'they are still there to fetch');
  get('[data-slot=agility-recovered] [data-slot=button]').click();
  [...host.querySelectorAll('ui-dialog button')].find(({ textContent }) => textContent === 'Remove').click();
  assert.equal(app.unsaved, false);
  assert.equal(told.at(-1), false);
});
