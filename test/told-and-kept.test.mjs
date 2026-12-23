// An author is told when the page is locked while they have words in a box, and when a step can't be drawn, and the
// words are kept (docs/TEXT-OWNER.md, "Host sets readOnly" and "The page can't be drawn"). Without a browser; the same
// in one is in test-support/text-owner-meanwhile.mjs and text-owner-undrawn.mjs.
import { deepEqual, equal, match, ok, throws } from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { storyPage } from '../test-support/save-answers.mjs';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser,
  CSS: { escape: (/** @type {string} */ id) => id } });
const host = document.querySelector('main');
const LOCKED = 'This page can’t be edited now. Your words are still in the open';

async function mount(t) {
  const app = await mountAgilityEditor(host, { section: storyPage().sections[0] });
  t.after(app.destroy);
  const get = (/** @type {string} */ selector) => /** @type {any} */ (host.querySelector(selector));
  const key = (/** @type {string} */ name) => get('[data-slot=agility-text]').dispatchEvent(
    new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const type = (/** @type {any} */ box, /** @type {string} */ text) => {
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const press = (/** @type {string} */ label) =>
    get(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  const open = (/** @type {string} */ id) => {
    ok(app.editor.focusBlock(id));
    get(`[data-block-id=${id}]`).dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return get('[data-slot=agility-text]');
  };
  /** What stands in the bar. */
  const said = async () => {
    await setImmediate();
    return [...get('[data-slot=agility-said-line]').children].filter((node) => !node.hidden)
      .map((node) => node.textContent).join(' ');
  };
  return { app, get, key, type, press, open, said };
}

test('a lock over words in a text is told until it goes, and is not told twice', async (t) => {
  const { app, type, open, said } = await mount(t);
  const box = open('p1');
  type(box, 'Half a sentence');
  app.editor.readOnly = true;
  equal(await said(), `${LOCKED} text. Copy them, or wait.`);
  ok(app.unsaved);
  app.editor.readOnly = false;
  ok(!(await said()).includes('can’t be edited'));
  equal(box.value, 'Half a sentence');
});

test('a lock over words in the form is told, and goes with the words when the author cancels', async (t) => {
  const { app, get, type, press, said } = await mount(t);
  app.editor.select(['p1']);
  press('Edit paragraph');
  type(get('textarea[aria-label="Paragraph text"]'), 'Half a sentence');
  app.editor.readOnly = true;
  equal(await said(), `${LOCKED} form. Copy them, or wait.`);
  press('Cancel paragraph');
  equal(await said(), '');
  app.editor.readOnly = false;
});

test('a page that is only read-only, or with a box nobody wrote in, says nothing of words', async (t) => {
  const { app, open, said } = await mount(t);
  app.editor.readOnly = true;
  equal(await said(), '');
  app.editor.readOnly = false;
  open('p1');
  app.editor.readOnly = true;
  ok(!(await said()).includes('can’t be edited'));
  app.editor.readOnly = false;
});

/** The page can't be drawn, once. @param {import('node:test').TestContext} t */
function breaks(t) {
  t.mock.method(console, 'error', () => {});
  const make = document.createElement, broken = t.mock.method(document, 'createElement', function (name, ...rest) {
    if (name !== 'div') return make.call(this, name, ...rest);
    broken.mock.restore();
    throw new Error('It can’t be drawn.');
  });
}

test('a step that can’t be drawn is told of, stays in the page, and can be undone', async (t) => {
  const { app, key, type, open, said } = await mount(t);
  const before = app.editor.section.blocks[0].text, heard = [];
  app.editor.addEventListener('bp-agility:ops', () => heard.push('step'));
  type(open('p1'), 'Another sentence.');
  breaks(t);
  key('Escape');
  equal(await said(), 'The page couldn’t be drawn. The change is kept, and Undo takes it back.');
  deepEqual(heard, ['step'], 'whoever holds the editor hears of it, and can save it');
  const text = () => app.editor.section.blocks.find(({ id }) => id === 'p1').text;
  equal(text(), 'Another sentence.');
  ok(app.dirty);
  ok(app.editor.undo());
  equal(text(), before);
  ok(!(await said()).includes('drawn'), 'the page is drawn again');
});

test('a page that can’t be drawn as it is opened fails as it did', async (t) => {
  const { app } = await mount(t);
  breaks(t);
  throws(() => { app.editor.section = storyPage().sections[0]; }, /can’t be drawn/);
  match(app.editor.section.id, /./);
});
