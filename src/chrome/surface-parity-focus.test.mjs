import { equal } from 'node:assert/strict';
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

function setup() {
  const { document } = new JSDOM(`<nav><ui-segmented-control aria-label="Preview surface"></ui-segmented-control></nav>
    <h2 id="outside" tabindex="-1">Outside the preview</h2><section id="email"></section>
    <section id="tui" hidden></section>`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const parity = mountSurfaceParity($('nav'), { email: { region: $('#email') }, tui: { region: $('#tui') } }, () => {});
  const sync = (/** @type {object} */ saved) => { parity.sync(saved); return parity.settled(); };
  // Buttons name a block by its canvas words, never its id.
  const names = { img: image.alt, a1: action.label };
  const button = (/** @type {'img' | 'a1'} */ id) => $(`#email [aria-label^="Show ${names[id]} "] [data-slot=button]`);
  return { document, $, button, sync, parity };
}

test('a refreshed difference list keeps focus on the same block, then the first button, then its heading', async () => {
  const { document, $, button, sync } = setup();
  await sync(DIFFERENT);
  const original = button('a1');
  original.focus();
  await sync(DIFFERENT);
  equal(original.isConnected, false);
  equal(document.activeElement, button('a1'));
  await sync(page([intro, image]));
  equal(document.activeElement, button('img'));
  await sync(page([intro]));
  const heading = $('#email-differences');
  equal(document.activeElement, heading);
  equal(heading.getAttribute('tabindex'), '-1');
  equal(heading.textContent, 'Differences from Web');
});

test('a save leaves focus where the user moved it while the comparison was pending', async () => {
  const { document, $, button, sync } = setup();
  await sync(DIFFERENT);
  const old = button('a1');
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
  // Each Email check makes one preheader snippet per sheet (desktop and mobile).
  const snippets = () => segment.mock.calls.filter(({ arguments: [text] }) => text === preheader).length;

  await sync(draft);
  equal(snippets(), 2);
  button('a1').focus();
  for (const cols of [100, 120]) {
    parity.setTerminalWidth(cols);
    await parity.settled();
    equal(parity.line.textContent, `Email · 2 differences; Terminal · 1 difference at ${cols} columns`);
    equal(snippets(), 2);
    equal(document.activeElement, button('a1'));
  }
  await sync(draft);
  equal(snippets(), 4);
});
