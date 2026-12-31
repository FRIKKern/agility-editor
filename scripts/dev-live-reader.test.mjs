// /live as a reader meets it, in headless Chrome against the dev server, on a page with every block kind: one main
// landmark that holds every heading in the author's order, a title and a language, nothing to Tab past before the
// words (so no skip link is needed), button words that print dark on paper, and no sideways scroll for a reader whose
// browser text is twice the usual size. With CI_FONT=1 on a Mac it runs with CI's wider text (CONTRIBUTING.md).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { contrast } from '../test-support/look-tab.mjs';
import { ciFont, freePort } from '../test-support/chrome-env.mjs';
import { everyBlockPage } from '../test-support/every-block-page.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PAPER = 'rgb(255, 255, 255)';
const PRINTED = `[...document.querySelectorAll('[data-slot=agility-action], [data-slot=agility-form-submit]')]
  .map((el) => { const { color, backgroundColor } = getComputedStyle(el);
    return { words: el.textContent, color, fill: backgroundColor }; })`;
// Every element in main with words of its own, and the colour they print in.
const WORDS = `[...document.querySelectorAll('main *')].filter((el) => [...el.childNodes]
  .some((node) => node.nodeType === 3 && node.textContent.trim()))
  .map((el) => ({ words: el.textContent.trim().slice(0, 30), color: getComputedStyle(el).color }))`;
const ROOM = `(() => { const width = document.documentElement.clientWidth;
  const past = [...document.querySelectorAll('[data-slot=agility-block]')]
    .filter((el) => el.getBoundingClientRect().right > width + 0.5).length;
  return { side: document.documentElement.scrollWidth - width, past,
    cols: getComputedStyle(document.querySelector('.canvas')).getPropertyValue('--agility-cols').trim() }; })()`;

// The gap the canvas draws between its columns, in px: its room less its tracks, over the gaps between them.
const GAP = `(() => { const canvas = document.querySelector('.canvas'), style = getComputedStyle(canvas);
  const tracks = style.gridTemplateColumns.split(' ').map(parseFloat);
  const room = canvas.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  return Math.round((room - tracks.reduce((sum, track) => sum + track)) / (tracks.length - 1) * 100) / 100; })()`;

/** @param {import('node:test').TestContext} t */
async function liveTab(t) {
  const port = await freePort();
  ok(port > 18000 || port < 8792, `port ${port}`);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  await ciFont(tab.send);
  const { section, fields } = everyBlockPage();
  section.blocks.push({ id: 'r-smaller', type: 'heading', level: 3, text: 'A smaller heading' });
  const body = JSON.stringify({ section, fields });
  equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
  const look = async (/** @type {number} */ width, media = '', scheme = 'light') => {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const features = [{ name: 'prefers-color-scheme', value: scheme }];
    await tab.send('Emulation.setEmulatedMedia', { media, features });
    equal((await tab.send('Page.navigate', { url: new URL('/live', server.url).href })).errorText, undefined);
    const deadline = Date.now() + 15000;
    while (!(await tab.evaluate(`document.readyState === 'complete' && !!document.querySelector('main h1')`)
      .catch(() => false))) {
      ok(Date.now() < deadline, '/live did not load');
      await setTimeout(50);
    }
    await tab.evaluate('document.fonts.ready.then(() => true)');
  };
  // The author's headings, as the page has them: + Block has more than one choice with a heading in it.
  const written = section.blocks.map((/** @type {any} */ { type, level, heading, text }) =>
    type === 'heading' && (heading ?? text) ? `${level} ${heading ?? text}` : '').filter(Boolean);
  return { ...tab, look, written };
}

test('/live has one main landmark with every heading in order, a title, a language and nothing to skip', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const { send, evaluate, look, written } = await liveTab(t);
  ok(written.length > 4 && written.includes('3 A smaller heading'), `${written}`);
  for (const width of [320, 1440]) {
    await look(width);
    deepEqual(await evaluate(`[document.title, document.documentElement.lang]`), ['Welcome', 'en'], `${width}`);
    await send('Accessibility.enable');
    const { nodes } = /** @type {{ nodes: any[] }} */ (await send('Accessibility.getFullAXTree'));
    const shown = nodes.filter((node) => !node.ignored);
    const roles = shown.map((node) => node.role?.value);
    deepEqual(roles.filter((role) => ['main', 'banner', 'navigation', 'contentinfo', 'region', 'complementary']
      .includes(role)), ['main'], `${width}: one landmark, main`);
    const level = (node) => node.properties?.find((p) => p.name === 'level')?.value.value;
    const headings = shown.filter((node) => node.role?.value === 'heading');
    deepEqual(headings.map((node) => `${level(node)} ${node.name.value}`), written,
      `${width}: the author's headings, in order`);
    equal(await evaluate(`[...document.querySelectorAll('h1, h2, h3, h4, h5, h6')]
      .every((h) => h.closest('main'))`), true, `${width}: every heading is in main`);
    // Skip to content: the first Tab stop is already the page's own first link, inside main, so there is nothing to
    // skip and no skip link to add.
    await evaluate('document.activeElement?.blur()');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    deepEqual(await evaluate(`[document.activeElement.textContent, !!document.activeElement.closest('main'),
      document.activeElement === document.querySelector('main a[href]')]`), ['Return to the top', true, true]);
  }
});

test('/live prints its words dark, and button words with no fill, from a light or a dark screen', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const { evaluate, look } = await liveTab(t);
  for (const scheme of ['light', 'dark']) {
    await look(768, 'print', scheme);
    const printed = await evaluate(PRINTED);
    ok(printed.length >= 4, `${scheme}: buttons and the form's Submit`);
    for (const { words, color, fill } of printed) {
      const at = `${scheme} ${words}: ${color} on ${fill}`;
      equal(fill, 'rgba(0, 0, 0, 0)', `no fill to leave out: ${at}`);
      ok(contrast(color, PAPER) >= 4.5, `dark on paper: ${at}`);
    }
    for (const { words, color } of await evaluate(WORDS)) {
      ok(contrast(color, PAPER) >= 4.5, `${scheme} ${words}: ${color} on paper`);
    }
    await look(768, '', scheme);
    ok((await evaluate(PRINTED)).every(({ fill }) => fill !== 'rgba(0, 0, 0, 0)'), `${scheme}: the screen keeps fills`);
  }
});

test('/live never scrolls sideways for a reader with twice the usual text, and keeps 768 px at the usual size', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const { send, evaluate, look } = await liveTab(t);
  for (const [width, cols] of /** @type {const} */ ([[767, '8'], [768, '24'], [1440, '24']])) {
    await look(width);
    deepEqual(await evaluate(ROOM), { side: 0, past: 0, cols }, `${width} at 16 px`);
  }
  // Text enlarged by a page style, which media queries don't count: at 768 the wide frame's gaps must still fit.
  for (const width of [320, 390, 768, 1440]) {
    await look(width);
    equal(await evaluate(GAP), 16, `${width} at 100 %: the author's gaps`);
    await evaluate(`document.documentElement.style.fontSize = '200%'`);
    const { side, past } = await evaluate(ROOM);
    deepEqual({ side, past }, { side: 0, past: 0 }, `${width} at 200 % text by a page style`);
  }
  // The browser's own text size (Settings › Font size), which media queries count em in.
  await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  for (const width of [768, 1024, 1440]) {
    await look(width);
    deepEqual(await evaluate(ROOM), { side: 0, past: 0, cols: '8' }, `${width} at 32 px`);
  }
  await look(1536);
  equal((await evaluate(ROOM)).cols, '24', '1536 at 32 px is wide');
});
