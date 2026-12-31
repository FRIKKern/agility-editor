// The ways into a new page in headless Chrome: a click, a finger's tap, an input method, a paste and a window that
// changes size. Every letter is there. And in forced colours neither word looks written.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createNewPage } from '../src/model/new-page.js';
import { devLooks } from '../test-support/dev-looks.mjs';
import { cursorIn, drawn, node, SAID, tap, WORDS } from '../test-support/new-page-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 150000 };

test('a click, a tap, a composed letter, a paste and a new window size: every letter is there', OPTIONS, async (t) => {
  const tab = await devLooks(t, createNewPage, true), { evaluate, wait, send, still, shot } = tab;
  const { press } = keyboard(send);
  const fresh = async (/** @type {import('../test-support/dev-looks.mjs').LOOKS[number]} */ look, cursor = true) => {
    // Another author's start: this tab has no steps from before.
    await evaluate('sessionStorage.clear()').catch(() => {});
    await fetch(new URL('/api/reset', tab.server.url), { method: 'POST' });
    await tab.open(look, null);
    await wait(cursor ? cursorIn('h1') : `${node('p1')}?.dataset.sample === 'text'`);
  };
  const words = () => evaluate(WORDS).then(JSON.parse);
  const insert = (/** @type {string} */ text) => send('Input.insertText', { text });

  await fresh([1440, 'wide', 'light', 16]);
  await insert('Mine');
  await tab.click('[data-block-id=p1]');
  await wait(cursorIn('p1'));
  await still();
  equal(await evaluate(cursorIn('p1')), true, 'also once the title is in the page');
  deepEqual(await evaluate('[document.activeElement.selectionStart, document.activeElement.selectionEnd]'), [0, 0]);
  await insert('Text');
  await send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
  await still();
  await insert(' goes on');
  await press('Escape');
  deepEqual(await words(), ['Mine', 'Text goes on']);

  await fresh([1440, 'wide', 'light', 16]);
  const compose = (/** @type {string} */ text) =>
    send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await compose('に');
  equal((await evaluate(drawn('h1'))).word, 'に');
  await compose('日');
  await insert('日本');
  await press('Enter');
  await wait(cursorIn('p1'));
  await insert('First line\n\nSecond line');
  await press('Escape');
  deepEqual(await words(), ['日本', 'First line\n\nSecond line']);

  // A phone from the start: a page that loses its mouse is laid out anew, and what is measured then has moved.
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await fresh([390, 'compact', 'light', 16], false);
  await tap(tab, 'h1');
  await insert('Mine');
  await tap(tab, 'p1');
  equal(/Enter|Esc|Tap/.test(await evaluate(SAID)), false, 'by touch nothing is said of how to go on');
  await still();
  equal(await evaluate(cursorIn('p1')), true, 'also once the title is in the page');
  await insert('By finger');
  await shot('new-8-by-finger');
  await press('Escape');
  deepEqual(await words(), ['Mine', 'By finger']);

  // The text first, and then the title.
  await fresh([390, 'compact', 'light', 16], false);
  await tap(tab, 'p1');
  await insert('Text first');
  await tap(tab, 'h1');
  await insert('Then its title');
  await press('Escape');
  deepEqual(await words(), ['Then its title', 'Text first']);
});

test('in forced colours the words are there', OPTIONS, async (t) => {
  const tab = await devLooks(t, createNewPage, true), { evaluate, wait, send, shot } = tab;
  await tab.open([1440, 'wide', 'light', 16], null);
  await wait(cursorIn('h1'));
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await shot('new-9-forced-colours');
  equal((await evaluate(drawn('p1'))).word, 'Start writing');
  const [title, start, ink] = await evaluate(`[[document.activeElement, '::placeholder'],
    [${node('p1')}.firstElementChild, '::before'], [document.body]].map((of) => getComputedStyle(...of).color)`);
  ok(start !== ink, `it looks written: ${ink}`);
  equal(start, title);
});
