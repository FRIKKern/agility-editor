// View holds what an author seldom uses: the preview widths, Grid guides, Test text and Wide layout. It is a popover
// under its button, shut until pressed, and the button says what is switched on in it, in a place of one size.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CANT_OPEN, MISSING } from '../src/chrome/view-menu.js';
import { createViewportBar } from '../src/chrome/viewport-bar.js';

/** @param {{ phone?: boolean, forced?: boolean }} [look] */
function mount({ phone = false, forced = false } = {}) {
  const { window } = new JSDOM('<div data-slot=agility-bar></div>');
  /** @type {Map<string, EventTarget & { matches: boolean }>} */ const asked = new Map();
  Object.assign(window, { matchMedia: (/** @type {string} */ query) => {
    const media = Object.assign(new window.EventTarget(), { matches: query.includes('forced') ? forced : phone });
    asked.set(query, media);
    return media;
  } });
  const doc = window.document, noop = () => {};
  const { bar, button, sync, destroy } = createViewportBar(doc,
    { onWidthChange: noop, onToggleGuides: noop, onStressChange: noop });
  doc.querySelector('[data-slot=agility-bar]')?.append(bar);
  const popover = /** @type {HTMLElement & { open?: boolean }} */ (bar.querySelector('ui-popover'));
  const resize = (/** @type {boolean} */ to) => {
    const media = asked.get('(width < 600px)');
    if (media) { media.matches = to; media.dispatchEvent(new window.Event('change')); }
  };
  const room = () => `${popover.style.flex} ${popover.style.inlineSize}`;
  return { bar, button, popover, sync, destroy, resize, room };
}
const REST = /** @type {const} */ ({ width: 1440, usual: 1440, showGuides: false, stress: 'off' });

test('View is a popover like More, with every control under its name', () => {
  const { bar, button, popover } = mount();
  assert.deepEqual([popover.localName, button.parentElement?.localName, button.type], ['ui-popover',
    'ui-popover-trigger', 'button']);
  assert.equal(button.textContent, 'View');
  const content = popover.querySelector('ui-popover-content');
  assert.equal(content?.getAttribute('align'), 'start', 'under the start of its own button');
  assert.equal(content?.querySelector('ui-popover-title')?.textContent, 'View');
  assert.deepEqual([...content?.querySelectorAll('ui-segmented-control') ?? []].map((node) =>
    [node.getAttribute('aria-label'), node.previousElementSibling?.textContent]),
  ['Preview width', 'Grid guides', 'Wide layout'].map((name) => [name, name]));
  assert.equal(content?.querySelector('ui-field-label')?.textContent, 'Test text', 'the word on the button too');
  const wide = bar.querySelector('[aria-label="Wide layout"]')?.parentElement;
  assert.equal(wide?.style.display, 'none', 'offered only at large text');
});

test('the menu stays under its button, no higher than the room there, unless that is next to nothing', () => {
  const { button, popover } = mount(), root = button.ownerDocument.documentElement;
  const content = /** @type {HTMLElement} */ (popover.querySelector('ui-popover-content'));
  let bottom = 545;
  Object.defineProperty(root, 'clientHeight', { value: 844 });
  button.getBoundingClientRect = () => /** @type {DOMRect} */ ({ bottom });
  button.click();
  assert.equal(content.style.maxBlockSize, '275px', '8 px under the button and 16 px inside the window');
  bottom = 700;
  button.click();
  assert.match(content.style.maxBlockSize, /--available-height/, 'the part finds the better side');
});

test('Grid guides shows Off or On, not a button that looks the same either way', () => {
  const { bar, sync } = mount();
  const guides = bar.querySelector('[aria-label="Grid guides"]');
  assert.deepEqual([...guides?.querySelectorAll('ui-segmented-control-item') ?? []].map((item) => item.textContent),
    ['Off', 'On']);
  assert.equal(guides?.getAttribute('value'), 'off');
  sync({ ...REST, showGuides: true });
  assert.equal(guides?.getAttribute('value'), 'on');
});

const all = { ...REST, width: 768, stress: /** @type {const} */ ('missing'), showGuides: true };

test('a wide window says all that is on, the test text first', () => {
  const { button, sync } = mount();
  for (const [state, name] of /** @type {[object, string][]} */ ([
    [{}, 'View'], [{ width: 768 }, 'View: 768 px'], [{ showGuides: true }, 'View: grid'],
    [{ wide: true, frame: 'wide' }, 'View: wide'], [all, 'View: test text, 768 px, grid'], [{}, 'View'],
  ])) {
    sync({ ...REST, ...state });
    assert.equal(button.textContent, name);
    assert.equal(button.getAttribute('aria-label'), null);
  }
});

test('a phone says the first alone, and a screen reader hears them all', () => {
  const { button, sync, resize } = mount({ phone: true });
  sync(all);
  assert.deepEqual([button.textContent, button.getAttribute('aria-label')],
    ['View: test text', 'View: test text, 768 px, grid']);
  resize(false);
  assert.deepEqual([button.textContent, button.getAttribute('aria-label')], ['View: test text, 768 px, grid', null]);
});

test('a phone calls the grid by its name in the menu', () => {
  const { button, sync } = mount({ phone: true });
  sync({ ...REST, showGuides: true });
  assert.equal(button.textContent, 'View: guides');
});

test('its place keeps its size whatever is on, so the buttons after it stay put', () => {
  for (const phone of [false, true]) {
    const { sync, room } = mount({ phone });
    const before = room();
    sync(all);
    assert.equal(room(), before);
    assert.match(before, phone ? /^1 1 2\.75rem/ : /13rem$/);
  }
});

test('forced colours keep the button\'s own edge, which the cut corners would take', () => {
  assert.equal(mount({ forced: true }).button.style.clipPath, 'none');
});

test('taken down, it shuts', () => {
  const { popover, destroy } = mount();
  popover.open = true;
  destroy();
  assert.equal(popover.open, false);
});

test('without the popover part the menu stays shut, and the console says once what is missing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { window } = new JSDOM('<main></main>'), noop = () => {};
  /** @type {string[]} */ const told = [];
  Object.assign(window.console, { warn: (/** @type {string} */ words) => told.push(words) });
  Object.assign(window, { setTimeout: globalThis.setTimeout });
  Object.defineProperty(window.document, 'readyState', { value: 'complete' });
  const { bar } = createViewportBar(window.document,
    { onWidthChange: noop, onToggleGuides: noop, onStressChange: noop });
  t.mock.timers.tick(3000);
  assert.deepEqual(told, [MISSING]);
  assert.equal(bar.querySelector('ui-popover-content')?.hasAttribute('hidden'), true);
});

test('without the popover part View is off and says why; it works once the part comes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { window } = new JSDOM('<main></main>'), noop = () => {};
  Object.assign(window.console, { warn: noop });
  Object.assign(window, { setTimeout: globalThis.setTimeout });
  Object.defineProperty(window.document, 'readyState', { value: 'complete' });
  const { button, bar, destroy } = createViewportBar(window.document,
    { onWidthChange: noop, onToggleGuides: noop, onStressChange: noop });
  window.document.querySelector('main')?.append(bar);
  const state = () => [button.getAttribute('aria-disabled'), button.hasAttribute('data-disabled'), button.title];
  const usual = [null, false, 'Preview width, grid guides and test text'];
  assert.deepEqual(state(), usual, 'an app may load its parts late');
  t.mock.timers.tick(3000);
  assert.deepEqual(state(), ['true', true, CANT_OPEN]);
  button.focus();
  assert.ok(window.document.activeElement === button, 'the keyboard still gets there, to hear why');
  window.customElements.define('ui-popover', class extends window.HTMLElement {});
  await window.customElements.whenDefined('ui-popover');
  assert.deepEqual(state(), usual);
  destroy();
});

test('a menu that was taken down hears nothing of a part that comes later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { window } = new JSDOM('<main></main>'), noop = () => {};
  Object.assign(window.console, { warn: noop });
  Object.assign(window, { setTimeout: globalThis.setTimeout });
  Object.defineProperty(window.document, 'readyState', { value: 'complete' });
  const { button, destroy } = createViewportBar(window.document,
    { onWidthChange: noop, onToggleGuides: noop, onStressChange: noop });
  t.mock.timers.tick(3000);
  destroy();
  window.customElements.define('ui-popover', class extends window.HTMLElement {});
  await window.customElements.whenDefined('ui-popover');
  assert.equal(button.title, CANT_OPEN);
});
