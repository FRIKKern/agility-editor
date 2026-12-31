// A window resized across the breakpoint moves an open editor between Wide and Compact, as a fresh load at that width
// would, until the author picks a size; destroy stops every resize observer the editor started.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
const screen = { width: 1440 };
/** @type {Set<{ callback: Function, targets: Element[], live: boolean }>} */
const observers = new Set();
window.ResizeObserver = class {
  constructor(callback) { this.entry = { callback, targets: [], live: true }; observers.add(this.entry); }
  observe(target) { this.entry.targets.push(target); }
  disconnect() { this.entry.live = false; this.entry.targets = []; }
};
// jsdom lays nothing out: the editor is as wide as the window, and the canvas only as wide as its own width.
const width = node => node.localName === 'bp-agility' ? screen.width : 0;
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return width(this); } });
HTMLElement.prototype.getBoundingClientRect = function () { return new window.DOMRect(0, 0, width(this), 0); };
const { mountAgilityEditor } = await import('@agility/editor');

const flush = () => new Promise(resolve => setImmediate(resolve));
async function resize(next) {
  screen.width = next;
  for (const { callback, targets, live } of [...observers]) {
    if (live) callback(targets.map(target => ({ target, contentRect: { width: width(target) } })));
  }
  await flush();
}
const section = () => ({
  type: 'section', id: 'paper',
  blocks: [
    { type: 'paragraph', id: 'intro', text: 'Our weekend guide to the coast.' },
    { type: 'paragraph', id: 'summary', text: 'Select this paragraph to reuse the introduction.' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: {
      wide: { cols: 24, ref: true, places: { intro: { area: [1, 2, 4, 16] }, summary: { area: [4, 8, 7, 22] } } },
      compact: { cols: 8, pin: { by: 'owner', reason: 'Stack the paragraphs.' },
        places: { intro: { area: [1, 1, 4, 8] }, summary: { area: [4, 1, 7, 9] } } },
    },
  },
});

async function open(t, at = 1440) {
  screen.width = at;
  observers.clear();
  const host = document.querySelector('main');
  const app = await mountAgilityEditor(host, { section: section() });
  t.after(app.destroy);
  const { editor } = app;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const status = editor.querySelector('[data-slot=agility-viewport-status]');
  const shown = () => [editor.frame, canvas.style.inlineSize, status.textContent];
  /** A committed BarkUI value: the part takes it, then says so. */
  const choose = async (label, value) => {
    const part = editor.querySelector(`ui-segmented-control[aria-label="${label}"]`);
    part.value = value;
    part.dispatchEvent(new CustomEvent('valuechange', { detail: { value } }));
    await flush();
  };
  return { app, editor, canvas, shown, choose };
}

test('a fresh load picks Wide at 1440 px and Compact at 390 px', async t => {
  const wide = await open(t, 1440);
  assert.deepEqual(wide.shown(), ['wide', '1440px', '1440 px · Wide']);
  wide.app.destroy();
  assert.deepEqual((await open(t, 390)).shown(), ['compact', '375px', '375 px · Compact']);
});

test('an open Wide session follows the window to Compact and back, with Wide places untouched', async t => {
  const { editor, canvas, shown } = await open(t);
  const before = structuredClone(editor.section);
  assert.deepEqual(shown(), ['wide', '1440px', '1440 px · Wide']);
  await resize(390);
  assert.deepEqual(shown(), ['compact', '375px', '375 px · Compact']);
  assert.equal(canvas.dataset.frame, 'compact');
  // No sideways scroll: the Compact canvas is narrower than the window and capped to the room there is.
  assert.ok(parseFloat(canvas.style.inlineSize) <= 390);
  assert.match(canvas.style.maxInlineSize, /^calc\(100% \+/);
  assert.deepEqual(editor.section.layout.frames.wide, before.layout.frames.wide);
  await resize(1440);
  assert.deepEqual(shown(), ['wide', '1440px', '1440 px · Wide']);
  assert.equal(canvas.style.maxInlineSize, '');
  assert.deepEqual(editor.section, before, 'following the window edits nothing');
});

test('Wide or Compact clicked in Screen size holds through later resizes', async t => {
  const { editor, shown, choose } = await open(t, 390);
  await choose('Screen size', 'wide');
  assert.equal(editor.frame, 'wide');
  for (const next of [1440, 390, 1280]) {
    await resize(next);
    assert.equal(editor.frame, 'wide', `${next} px`);
  }
  // Compact in a wide window takes the widest Compact width, as before.
  await choose('Screen size', 'compact');
  assert.deepEqual(shown(), ['compact', '430px', '430 px · Compact']);
  for (const next of [1440, 390]) {
    await resize(next);
    assert.deepEqual(shown(), ['compact', '430px', '430 px · Compact'], `${next} px`);
  }
});

test('a preview width or setViewport holds through later resizes too', async t => {
  const first = await open(t);
  await first.choose('Preview width', '768');
  await resize(390);
  assert.deepEqual(first.shown(), ['wide', '768px', '768 px · Wide']);
  first.app.destroy();
  const second = await open(t, 390);
  assert.ok(second.app.setViewport('compact'));
  await resize(1440);
  assert.deepEqual(second.shown(), ['compact', '375px', '375 px · Compact']);
});

test('destroy stops every resize observer and a later resize changes nothing', async t => {
  const { app, editor, canvas } = await open(t);
  assert.ok([...observers].some(({ targets }) => targets.includes(editor)));
  app.destroy();
  assert.deepEqual([...observers].filter(({ live }) => live), []);
  await resize(390);
  assert.equal(editor.getAttribute('frame'), 'wide');
  assert.equal(canvas.style.inlineSize, '');
  assert.equal(document.querySelector('main').children.length, 0);
});

test('a width the window picks takes the focus from the width that had it, and only then', async t => {
  const { editor } = await open(t);
  const control = editor.querySelector('ui-segmented-control[aria-label="Preview width"]');
  const items = [...control.querySelectorAll('[value]')];
  // BarkUI makes each item a focusable radio; jsdom has no BarkUI, so the test does.
  for (const item of items) item.tabIndex = -1;
  const focused = () => document.activeElement.getAttribute('value');
  items.find(item => item.getAttribute('value') === '1440').focus();
  await resize(390);
  assert.equal(focused(), '375');
  await resize(1440);
  assert.equal(focused(), '1440');
  editor.querySelector('[data-slot=agility-canvas]').tabIndex = -1;
  editor.querySelector('[data-slot=agility-canvas]').focus();
  await resize(390);
  assert.equal(document.activeElement.dataset.slot, 'agility-canvas', 'focus elsewhere stays where it is');
});

test('at large text, View says the width beside Wide layout, and none the author never picked', async t => {
  document.body.style.fontSize = '32px';
  t.after(() => { document.body.style.fontSize = ''; });
  const { editor, choose } = await open(t);
  const said = () => editor.querySelector('[data-slot=agility-view] button').textContent;
  assert.deepEqual([editor.frame, said()], ['compact', 'View']);
  await choose('Wide layout', 'on');
  assert.deepEqual([editor.frame, said()], ['wide', 'View: wide']);
  await choose('Preview width', '768');
  assert.deepEqual([editor.frame, said()], ['wide', 'View: 768 px, wide']);
  await choose('Preview width', '1440');
  assert.equal(said(), 'View: wide');
});

test('the bar reads Wide or Compact, Undo and Redo, then View, on the screen and by Tab', async t => {
  const { editor } = await open(t);
  const bar = editor.querySelector('[data-slot=agility-bar]');
  const found = [...bar.querySelectorAll('[aria-label="Screen size"], [aria-label=Undo], [aria-label=Redo], '
    + '[data-slot=agility-view] > ui-popover-trigger')].map(node => node.getAttribute('aria-label') ?? 'View');
  assert.deepEqual(found, ['Screen size', 'Undo', 'Redo', 'View']);
});
