import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {object[]} blocks */
const page = (blocks) => ({ id: 'story', type: 'section', blocks });
const intro = { id: 'intro', type: 'paragraph', text: 'A trail guide.' };
const image = { id: 'img', type: 'figure', src: 'data:image/png;base64,AAAA', alt: 'A square' };
const action = { id: 'a1', type: 'action', label: 'Back up', href: '#nowhere' };
const DIFFERENT = page([intro, image, action]);

function setup(/** @type {(id: string) => void} */ show = () => {}) {
  const { document } = new JSDOM(`<nav><ui-segmented-control aria-label="Preview surface"></ui-segmented-control></nav>
    <h2 id="outside" tabindex="-1">Outside the preview</h2><section id="email"></section>
    <section id="tui" hidden></section>`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const parity = mountSurfaceParity($('nav'), { email: { region: $('#email') }, tui: { region: $('#tui') } }, show);
  const sync = (/** @type {object} */ saved) => { parity.sync(saved); return parity.settled(); };
  const button = (/** @type {string} */ label) =>
    $(`#email [aria-label="Show ${label} on the Web canvas"] [data-slot=button]`);
  return { document, $, button, sync, parity };
}

test('figures with the same name get matching ordinals in parity rows and Show buttons', async () => {
  /** @type {string[]} */ const shown = [];
  const { document, $, sync } = setup((id) => shown.push(id));
  const first = { ...image, id: 'first-img', alt: '' };
  const second = { ...first, id: 'second-img' };
  const labels = (/** @type {string} */ region) =>
    [...document.querySelectorAll(`#${region} li ui-button`)].map((button) => button.getAttribute('aria-label'));
  const buttons = (/** @type {string[]} */ names) => names.map((name) => `Show ${name} on the Web canvas`);
  await sync(page([first, second]));
  for (const region of ['email', 'tui']) deepEqual(labels(region), buttons(['Image 1', 'Image 2']));
  deepEqual([...document.querySelectorAll('#tui li > span')].map((row) => row.textContent),
    ['Image 1 — Shown as a text stand-in.', 'Image 2 — Shown as a text stand-in.']);
  $('#email li:nth-child(2) [data-slot=button]').click();
  $('#tui li:first-child [data-slot=button]').click();
  deepEqual(shown, ['second-img', 'first-img']);

  await sync(page([first, second, { ...first, id: 'named-img', label: 'Image 2' }]));
  for (const region of ['email', 'tui']) deepEqual(labels(region), buttons(['Image 1', 'Image 3', 'Image 2']));
});

test('a refreshed difference list keeps focus on the same block, then the first button, then its heading', async () => {
  const { document, $, button, sync } = setup();
  await sync(DIFFERENT);
  const original = button('Back up');
  original.focus();
  await sync(page([intro, image, { ...action, label: 'Go back' }]));
  equal(original.isConnected, false);
  equal(document.activeElement, button('Go back'));
  await sync(page([intro, image]));
  equal(document.activeElement, button('A square'));
  await sync(page([intro]));
  const heading = $('#email-differences');
  equal(document.activeElement, heading);
  equal(heading.getAttribute('tabindex'), '-1');
  equal(heading.textContent, 'Differences from Web');
});

test('a save leaves focus where the user moved it while the comparison was pending', async () => {
  const { document, $, button, sync } = setup();
  await sync(DIFFERENT);
  const old = button('Back up');
  old.focus();
  equal(document.activeElement, old);
  const settled = sync(DIFFERENT);
  const outside = $('#outside');
  outside.focus();
  await settled;
  equal(document.activeElement, outside);
});

test('Terminal width changes reuse one Email check per saved snapshot and keep the focused Email block', async (t) => {
  const { document, button, sync, parity } = setup();
  const preheader = 'A trail guide in your inbox.';
  const draft = { ...DIFFERENT, preheader };
  const segment = t.mock.method(Intl.Segmenter.prototype, 'segment');
  // Each Email check reads the preheader through the shared segmenter twice, a snippet per sheet (desktop, mobile).
  // The envelope's budget (mail-inbox-copy.js) segments with a method taken at load, so this mock never sees it.
  const snippets = () => segment.mock.calls.filter(({ arguments: [text] }) => text === preheader).length;

  await sync(draft);
  equal(snippets(), 2);
  button('Back up').focus();
  for (const cols of [100, 120]) {
    parity.setTerminalWidth(cols);
    await parity.settled();
    equal(parity.line.textContent, '1 problem on Web · Email: 2 differences from Web · Terminal: 2');
    equal(snippets(), 2);
    equal(document.activeElement, button('Back up'));
  }
  await sync(draft);
  equal(snippets(), 4);
});

test('a refresh preserves the focused finding when two rows show the same block', async () => {
  const seen = [];
  const { document, $, sync } = setup((/** @type {string} */ id, ...args) => seen.push([id, ...args]));
  const draft = page([{ ...action, label: 'Name this link' }]);
  const starter = () => $('#email li:last-child [data-slot=button]');
  await sync(draft);
  starter().focus();
  await sync(draft);
  equal(document.activeElement, starter());
  starter().click();
  deepEqual(seen, [[action.id, 'email', {
    blockId: action.id, message: 'Still uses starter words.', fix: 'label',
  }]]);
});
