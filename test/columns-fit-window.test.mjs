// A page that gets a row of three needs more room for Wide, and one that loses it needs less. With the View bar, and as
// long as nobody has picked a size, the editor then shows the page as a fresh load in the same window would: also after
// Undo, and never before the text that is open is written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { startPage } from '../scripts/lib/start-page.mjs';
import { insertionOps } from '../src/chrome/palette-insertion.js';
import { instantiateTemplate } from '../src/core/block-templates.js';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
const screen = { width: 900 };
window.ResizeObserver = class { observe() {} disconnect() {} };
// jsdom lays nothing out: the editor is as wide as the window.
const width = node => node.localName === 'bp-agility' ? screen.width : 0;
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return width(this); } });
HTMLElement.prototype.getBoundingClientRect = function () { return new window.DOMRect(0, 0, width(this), 0); };
const { mountAgilityEditor } = await import('@agility/editor');
const HEADING = 'three-columns-first-heading-1';
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };

async function open(t, section) {
  const host = document.createElement('main');
  document.body.append(host);
  const app = await mountAgilityEditor(host, { section: structuredClone(section) });
  t.after(() => { app.destroy(); host.remove(); });
  await flush();
  const { editor } = app, canvas = editor.querySelector('[data-slot=agility-canvas]');
  const status = editor.querySelector('[data-slot=agility-viewport-status]');
  return { app, editor, host, box: () => canvas.querySelector('[data-slot=agility-text]'),
    shown: () => [editor.frame, canvas.dataset.frame, canvas.style.inlineSize, status.textContent,
      editor.querySelector('[data-slot=agility-view] button').textContent] };
}
/** Three columns from + Block, their first heading open for typing. */
async function add({ editor, host }) {
  const { section } = editor, button = document.createElement('div');
  const plan = instantiateTemplate('three-columns', { section, doc: {}, schema: { type: 'page', fields: [] } });
  button.tabIndex = 0;
  host.append(button);
  button.focus();
  assert.ok(editor.apply(insertionOps(section, plan), plan.label, HEADING, button));
  await flush();
}

for (const [at, before, after] of [[800, '768px', '768px'], [900, '768px', '768px'], [1000, '768px', '1000px'],
  [1280, '1280px', '1280px'], [390, '375px', '375px']]) {
  test(`at ${at} px, three columns and Undo leave the page as a fresh load shows it`, async t => {
    screen.width = at;
    const page = await open(t, startPage()), start = page.shown();
    assert.equal(start[2], before);
    await add(page);
    assert.equal(page.box()?.value, 'Write a heading', 'the heading is open');
    assert.deepEqual(page.shown(), start, 'nothing moves while it is written');
    page.box().value = 'Boats';
    page.box().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flush();
    assert.equal(page.box(), null);
    assert.equal(page.editor.section.blocks.find(({ id }) => id === HEADING).heading, 'Boats');
    assert.deepEqual(page.shown(), (await open(t, page.editor.section)).shown());
    assert.equal(page.shown()[2], after);
    while (page.editor.section.blocks.length > startPage().blocks.length) { page.editor.undo(); await flush(); }
    assert.deepEqual(page.shown(), start, 'after Undo');
  });
}

test('a size the author has picked stays, whatever the page gets', async t => {
  screen.width = 900;
  const page = await open(t, startPage());
  assert.ok(page.app.setViewport(1280));
  await add(page);
  page.box().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await flush();
  assert.deepEqual(page.shown().slice(0, 3), ['wide', 'wide', '1280px']);
});

test('View names the size the author picked from the first press, and none that the window gave', async t => {
  screen.width = 1440;
  const page = await open(t, startPage()), named = () => page.shown()[4];
  assert.equal(named(), 'View');
  assert.ok(page.app.setViewport(768));
  assert.equal(named(), 'View: 768 px');
  assert.ok(page.app.setViewport(1440));
  assert.equal(named(), 'View');
});
