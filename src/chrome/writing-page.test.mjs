// Agility's own page as a sheet: the bar comes when the mouse is near its place, and what is away stands in More.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon, setTimeout as pause } from 'node:timers/promises';
import { layTheSheet, mountWritingPage } from './writing-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function page() {
  const dom = new JSDOM(`<header class="top"></header>
    <ui-popover id="more"><ui-popover-content><ui-popover-title>Page</ui-popover-title><i id="reset"></i>
    </ui-popover-content></ui-popover>
    <bp-agility><div data-slot="agility-bar"><div data-slot="segmented-control" value="wide"><b value="wide">Wide</b>
    <b value="compact">Compact</b></div><div data-slot="agility-view">
    <ui-button aria-label="View">
    <button data-slot="button">View</button></ui-button></div></div>
    <div data-slot="agility-canvas"></div></bp-agility>`);
  const win = dom.window, doc = win.document;
  const find = (/** @type {string} */ part) => /** @type {HTMLElement} */ (doc.querySelector(part));
  const bar = find('[data-slot=agility-bar]');
  bar.getBoundingClientRect = () =>
    /** @type {DOMRect} */ ({ top: 53 - win.scrollY, bottom: 102 - win.scrollY });
  layTheSheet(doc);
  mountWritingPage(doc, find('bp-agility'));
  const point = (/** @type {number} */ clientY, pointerType = 'mouse') => doc.dispatchEvent(
    Object.assign(new win.MouseEvent('pointermove', { clientY }), { pointerType }));
  return { win, doc, bar, point, canvas: find('[data-slot=agility-canvas]') };
}

test('the bar comes near the mouse, never for a finger, for the row over it, or for words the page has there', () => {
  const { win, bar, point } = page(), wanted = () => bar.hasAttribute('data-wanted');
  const at = (/** @type {number} */ y, /** @type {string} */ hand) => { point(y, hand); return wanted(); };
  assert.deepEqual([at(400), at(110), at(400), at(60, 'touch')], [false, true, false, false]);
  assert.deepEqual([at(60), at(20)], [true, false], 'the row at the top is not the bar');
  Object.defineProperty(win, 'scrollY', { value: 1, configurable: true });
  assert.equal(at(60), false, 'the page has scrolled');
});

test('View, opened from More, keeps the bar there until it is shut', () => {
  const { doc, bar, point } = page(), view = bar.querySelector('[data-slot=agility-view] ui-button');
  /** @type {HTMLElement} */ (doc.querySelector('#more [aria-label=View] [data-slot=button]')).click();
  view.setAttribute('data-open', '');
  point(400);
  assert.ok(bar.hasAttribute('data-wanted'));
  view.removeAttribute('data-open');
  const { CustomEvent } = doc.defaultView;
  view.dispatchEvent(new CustomEvent('openchange', { bubbles: true, detail: { value: false } }));
  assert.ok(!bar.hasAttribute('data-wanted'), 'also by touch, where no mouse goes away');
});

test('while a text is open the page says so, and how it was opened', async () => {
  const { doc, canvas } = page(), root = doc.documentElement;
  const open = async (/** @type {boolean} */ byKey) => {
    canvas.toggleAttribute('data-keys', byKey);
    const box = canvas.appendChild(doc.createElement('div'));
    box.dataset.slot = 'agility-text';
    await soon();
    const said = [root.hasAttribute('data-writing'), box.dataset.by];
    canvas.setAttribute('data-keys', 'before');
    await soon();
    assert.equal(box.dataset.by, said[1], 'a letter typed in it changes nothing');
    box.remove();
    await soon();
    return [...said, root.hasAttribute('data-writing')];
  };
  assert.deepEqual([await open(false), await open(true)], [[true, 'press', false], [true, 'key', false]]);
});

test('the air a phone keeps over an open text goes when the window widens, and when the text closes', async () => {
  const { window: win } = new JSDOM('<header class="top"></header><bp-agility><div data-slot="agility-bar"></div>'
    + '<div data-slot="agility-canvas"></div></bp-agility>'), { document: doc } = win, root = doc.documentElement;
  const canvas = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-canvas]'));
  let width = 390, scrollY = 0;
  const turned = /** @type {(() => void)[]} */ ([]);
  Object.defineProperty(win, 'scrollY', { get: () => scrollY });
  Object.assign(win, { scrollBy: ({ top }) => { scrollY = Math.max(0, scrollY + top); },
    matchMedia: () => ({ matches: false, addEventListener: (_, run) => { turned.push(run); } }) });
  const kept = () => parseFloat(root.style.getPropertyValue('--kept')) || 0;
  // As in writing-page.css: on a phone the header, 110 px, is away while a text is open.
  const top = () => (width < 600 && root.hasAttribute('data-writing') ? 0 : 110) + 48 + kept() - scrollY;
  canvas.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: top() });
  layTheSheet(doc);
  mountWritingPage(doc, /** @type {HTMLElement} */ (doc.querySelector('bp-agility')));
  const turn = (/** @type {number} */ to) => { width = to; for (const run of turned) run(); };
  const open = async (byHand = true) => {
    if (byHand) canvas.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    else canvas.dispatchEvent(new win.Event('keydown', { bubbles: true }));
    canvas.appendChild(doc.createElement('div')).dataset.slot = 'agility-text';
    await soon();
    return [top(), kept()];
  };
  const close = async () => {
    canvas.dispatchEvent(new win.Event('keydown', { bubbles: true }));
    canvas.replaceChildren();
    await soon();
    return [top(), kept()];
  };
  assert.deepEqual([await open(), await close()], [[158, 110], [158, 0]], '390 px all the way');
  assert.deepEqual([await open(false), await close()], [[48, 0], [158, 0]], 'by key the text goes up, with no air');
  assert.equal(scrollY, 0);
  await open();
  turn(844);
  assert.deepEqual([top(), kept()], [158, 0], 'turned with the text open');
  assert.deepEqual(await close(), [158, 0]);
  assert.deepEqual([await open(), await close()], [[158, 0], [158, 0]], 'the next text');
  await open();
  turn(390);
  const back = top();
  assert.deepEqual(await close(), [back, 0], 'turned to a phone with the text open');
  scrollY = 0;
  await open(false);
  turn(844);
  scrollY = 40;
  const seen = top();
  assert.deepEqual(await close(), [seen, 0], 'opened by key, turned and scrolled: the words stand still');
});

test('while a press is on nothing comes back, and the next text finds the page as it was', async () => {
  const { win, doc, canvas } = page(), root = doc.documentElement;
  const open = () => { canvas.appendChild(doc.createElement('div')).dataset.slot = 'agility-text'; };
  const point = (/** @type {string} */ type) => canvas.dispatchEvent(new win.Event(type, { bubbles: true }));
  const writing = async () => { await soon(); return root.hasAttribute('data-writing'); };
  open();
  assert.equal(await writing(), true);
  point('pointerdown');
  canvas.replaceChildren();
  assert.equal(await writing(), true, 'the finger is down');
  point('pointerup');
  point('click');
  open();
  await pause(350);
  assert.equal(await writing(), true, 'the next text is open');
  point('pointerdown');
  canvas.replaceChildren();
  point('pointerup');
  await pause(350);
  assert.equal(await writing(), false, 'and a press beside the words closes it');
  open();
  await soon();
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    if (type === 'click') canvas.replaceChildren();
    doc.body.dispatchEvent(new win.Event(type, { bubbles: true }));
  }
  await pause(20);
  assert.equal(await writing(), false, 'pressed outside the page, the tools are back with the click');
  open();
  await soon();
  point('pointerdown');
  canvas.replaceChildren();
  assert.equal(await writing(), true);
  doc.body.dispatchEvent(new win.Event('keydown', { bubbles: true }));
  assert.equal(await writing(), false, 'a release that never came is over with the next key');
});

test('Enter goes on without a frame from a text without one, and a chosen block opened by Enter has one', async () => {
  const { win, doc, canvas } = page();
  const text = async (/** @type {Element | null} */ from) => {
    from?.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    canvas.replaceChildren();
    const next = canvas.appendChild(doc.createElement('div'));
    next.dataset.slot = 'agility-text';
    await soon();
    return next;
  };
  const first = await text(null);
  assert.equal(first.dataset.by, 'press');
  canvas.setAttribute('data-keys', '');
  const second = await text(first);
  assert.equal(second.dataset.by, 'press');
  assert.equal((await text(canvas)).dataset.by, 'key');
});

test('the row stays while View shows something else than the page as it is', async () => {
  const { doc, bar } = page(), view = doc.querySelector('[data-slot=agility-view]');
  const button = /** @type {HTMLElement} */ (view.querySelector('button'));
  assert.equal(view.hasAttribute('data-on'), false);
  button.textContent = 'View: test text';
  await soon();
  assert.ok(bar.querySelector('[data-on]'));
  button.textContent = 'View';
  await soon();
  assert.equal(view.hasAttribute('data-on'), false);
});

test('More has the page layout and View, and they do what the bar does', async () => {
  const { doc, bar } = page(), more = doc.querySelector('#more');
  const pressed = /** @type {string[]} */ ([]);
  bar.addEventListener('click', ({ target }) => pressed.push(/** @type {Element} */ (target).textContent ?? ''));
  const layout = /** @type {any} */ (more.querySelector('[aria-label="Page layout"]'));
  assert.equal(layout.getAttribute('value'), 'wide');
  bar.querySelector('[data-slot=segmented-control]').setAttribute('value', 'compact');
  await soon();
  assert.equal(layout.getAttribute('value'), 'compact');
  layout.value = 'wide';
  layout.dispatchEvent(new doc.defaultView.CustomEvent('valuechange', { detail: { value: 'wide' } }));
  await soon();
  /** @type {HTMLElement} */ (more.querySelector('[aria-label=View] [data-slot=button]')).click();
  assert.deepEqual(pressed, ['Wide', 'View']);
  assert.ok(bar.hasAttribute('data-wanted'), 'and the bar is seen, with the menu under its button');
  assert.equal(more.querySelector('ui-popover-content').lastElementChild.id, 'reset', 'Reset stands last');
});

for (const [from, to] of [['compact', 'wide'], ['wide', 'compact']]) {
  test(`More lets the author choose ${to} again after the bar refused it`, async () => {
    const { doc, bar, win } = page(), sizes = bar.querySelector('[data-slot=segmented-control]');
    const layout = /** @type {any} */ (doc.querySelector('#more [aria-label="Page layout"]'));
    sizes.setAttribute('value', from);
    await soon();
    assert.equal(layout.getAttribute('value'), from);
    layout.value = from;
    let clicks = 0;
    sizes.querySelector(`[value="${to}"]`).addEventListener('click', () => {
      if (++clicks === 2) sizes.setAttribute('value', to);
    });
    const choose = async () => {
      if (layout.value === to) return;
      layout.dispatchEvent(new win.CustomEvent('valuechange', { detail: { value: to } }));
      layout.value = to;
      layout.setAttribute('value', to);
      await soon();
    };
    const shown = () => [clicks, sizes.getAttribute('value'), layout.getAttribute('value'), layout.value];
    await choose();
    assert.deepEqual(shown(), [1, from, from, from]);
    await choose();
    assert.deepEqual(shown(), [2, to, to, to]);
  });
}

test('the look has no colour of its own, and every rule asks for this page', () => {
  const css = readFileSync(new URL('./writing-page.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[\da-f]{3,8}\b|rgb|hsl/i);
  for (const [line] of css.matchAll(/^[^\s@}].*\{$/gm)) assert.match(line, /^:root\[data-sheet\]/);
});
