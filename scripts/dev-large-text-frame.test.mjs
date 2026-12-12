// The wide frame only where words fit, in headless Chrome against the dev server, light and dark. Wide needs 48em of
// room in the canvas's own text: 768 px at the usual 16 px, 1536 px at 32 px. At 200 % text, set by the browser or by
// a page style, the editor's canvas and /live pick Compact at 768 and 1440, no word breaks inside itself or runs past
// its block, and nothing scrolls sideways. At 100 % text 768 px is still Wide. With CI_FONT=1 it runs with CI's text.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { ciFont } from '../test-support/chrome-env.mjs';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

// The canvas's frame and columns, the words that break inside themselves or run past their block, and sideways scroll.
const LOOK = `(() => {
  const canvas = document.querySelector('main[data-live] .canvas, bp-agility [data-slot=agility-canvas]');
  const cols = getComputedStyle(canvas).gridTemplateColumns.split(' ').length;
  const broken = [], past = [];
  for (const block of canvas.querySelectorAll('[data-slot=agility-block]')) {
    const right = block.getBoundingClientRect().right;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      for (const word of walker.currentNode.data.matchAll(/\\S+/g)) {
        const range = document.createRange();
        range.setStart(walker.currentNode, word.index);
        range.setEnd(walker.currentNode, word.index + word[0].length);
        const boxes = [...range.getClientRects()].filter((box) => box.width > 0.5);
        if (new Set(boxes.map((box) => Math.round(box.top))).size > 1) broken.push(word[0]);
        if (boxes.some((box) => box.right > right + 0.5)) past.push(word[0]);
      }
    }
  }
  const line = document.querySelector('[data-slot=agility-viewport-status]');
  return { cols, frame: canvas.dataset.frame ?? (cols < 24 ? 'compact' : 'wide'), broken, past,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    line: line?.textContent.trim() ?? null };
})()`;
// A page style that doubles the text from the moment the page has an <html>, before any of its scripts run.
const PAGE_STYLE = `(() => { const set = () => { const root = document.documentElement;
  if (root) root.style.fontSize = '200%'; return !!root; };
  if (!set()) new MutationObserver((_, seen) => { if (set()) seen.disconnect(); })
    .observe(document, { childList: true }); })()`;
const READY = {
  '/': `document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`,
  '/live': `document.readyState === 'complete' && !!document.querySelector('main[data-live] .canvas')`,
};

/** @param {import('node:test').TestContext} t */
async function looker(t) {
  const tab = await journeyTab(t);
  await ciFont(tab.send);
  await tab.send('Page.enable'); // without it Chrome never runs the page style
  let style = null;
  /** @param {string} path @param {number} width @param {'100' | 'browser' | 'page'} text @param {string} scheme */
  return async (path, width, text, scheme) => {
    if (style) await tab.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: style });
    style = text !== 'page' ? null
      : (await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_STYLE })).identifier;
    const font = text === 'browser' ? 32 : 16;
    await tab.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    equal((await tab.send('Page.navigate', { url: new URL(path, tab.server.url).href })).errorText, undefined);
    for (let i = 0; i < 300 && !(await tab.evaluate(READY[path]).catch(() => false)); i++) await pause(50);
    ok(await tab.evaluate(READY[path]), `${path} is ready`);
    await tab.evaluate(`document.fonts.ready.then(() => new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done))))`);
    return tab.evaluate(LOOK);
  };
}

for (const scheme of ['light', 'dark']) {
  test(`at 200 % text the canvas and /live take Compact where Wide's columns would break words (${scheme})`, {
    skip: !findChrome(), timeout: 180000,
  }, async (t) => {
    const look = await looker(t);
    for (const path of ['/', '/live']) {
      for (const text of /** @type {const} */ (['browser', 'page'])) {
        for (const width of [768, 1440]) {
          const at = `${path} at ${width} px, 200 % text by the ${text}`;
          const seen = await look(path, width, text, scheme);
          deepEqual({ frame: seen.frame, broken: seen.broken, past: seen.past, sideways: seen.sideways },
            { frame: 'compact', broken: [], past: [], sideways: 0 }, at);
          if (path === '/') ok(/ · Compact(, fit to the window)?$/.test(seen.line), `${at}: ${seen.line}`);
        }
      }
      const usual = await look(path, 768, '100', scheme);
      deepEqual([usual.frame, usual.cols], ['wide', 24], `${path} at 768 px, 100 % text`);
    }
    // /live has 1680 / 32 = 52.5em of room there, so it keeps Wide.
    equal((await look('/live', 1680, 'page', scheme)).frame, 'wide', '/live at 1680 px, 200 % text by a page style');
  });
}
