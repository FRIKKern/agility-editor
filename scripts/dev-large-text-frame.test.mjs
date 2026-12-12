// The wide frame only where words fit, in headless Chrome against the dev server, light and dark. Wide needs 48em of
// room in the canvas's own text: 768 px at the usual 16 px, 1536 px at 32 px. At 200 % text, set by the browser or by
// a page style, the editor's canvas and /live pick Compact at 768 and 1440, no word breaks inside itself with no
// hyphen or runs past its block, and nothing scrolls sideways. At 100 % text 768 px is still Wide. Just past 48em, at
// 125, 150 and 200 % text, /live and the published page set each block in its frame's columns, not a narrow band.
// With CI_FONT=1 it runs with CI's text.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { ciFont } from '../test-support/chrome-env.mjs';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { wordFit } from '../test-support/word-fit.mjs';
import { resolvePlaces } from '../src/canvas/frames.js';
import { createM1Page } from '../src/model/m1-page.js';
import { findChrome } from './lib/chrome.mjs';
import { renderLiveCss, renderLiveHtml } from './lib/live-page.mjs';

// The canvas's frame and columns and the bar's line. Words that split with no hyphen or run past their block, and
// sideways scroll, are read by wordFit: a hyphenated split (large text, prose.js) is a fit.
const CANVAS = 'main[data-live] .canvas, bp-agility [data-slot=agility-canvas]';
const LOOK = `(() => {
  const canvas = document.querySelector(${JSON.stringify(CANVAS)});
  const cols = getComputedStyle(canvas).gridTemplateColumns.split(' ').length;
  const line = document.querySelector('[data-slot=agility-viewport-status]');
  return { cols, frame: canvas.dataset.frame ?? (cols < 24 ? 'compact' : 'wide'), ...${wordFit(CANVAS)},
    line: line?.textContent.trim() ?? null };
})()`;
// A page style that doubles the text from the moment the page has an <html>, before any of its scripts run.
const PAGE_STYLE = `(() => { const set = () => { const root = document.documentElement;
  if (root) root.style.fontSize = '200%'; return !!root; };
  if (!set()) new MutationObserver((_, seen) => { if (set()) seen.disconnect(); })
    .observe(document, { childList: true }); })()`;
// Each block's width and the width of the columns its frame gives it, in px, and the frame the columns say.
const section = createM1Page();
const spans = Object.fromEntries(['compact', 'wide'].map((frame) => [frame,
  section.blocks.map(({ id }) => resolvePlaces(section, frame)[id].area).map(([, left, , right]) => [left, right])]));
const SPANS = `(() => {
  const canvas = document.querySelector('[data-section]'), style = getComputedStyle(canvas);
  const tracks = style.gridTemplateColumns.split(' ').map(parseFloat);
  const room = canvas.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const gap = (room - tracks.reduce((sum, track) => sum + track)) / (tracks.length - 1);
  const frame = tracks.length < 24 ? 'compact' : 'wide';
  return { frame, track: tracks[0], blocks: ${JSON.stringify(spans)}[frame].map(([left, right], i) => ({
    width: canvas.children[i].getBoundingClientRect().width,
    span: tracks.slice(left - 1, right - 1).reduce((sum, track) => sum + track) + gap * (right - left - 1) })) };
})()`;
const PUBLISHED = `data:text/html;base64,${Buffer.from(renderLiveHtml(section, { cssHrefs: [] })
  .replace('</head>', `<style>${renderLiveCss(section)}</style></head>`)).toString('base64')}`;
const READY = {
  [PUBLISHED]: `document.readyState === 'complete' && !!document.querySelector('[data-section]')`,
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
  /**
   * @param {string} path @param {number} width @param {'100' | 'browser' | 'page'} text @param {string} scheme
   * @param {number} [font] the browser's text for 'browser', in px @param {string} [what] what to read
   */
  return async (path, width, text, scheme, font = text === 'browser' ? 32 : 16, what = LOOK) => {
    if (style) await tab.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: style });
    style = text !== 'page' ? null
      : (await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_STYLE })).identifier;
    await tab.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    equal((await tab.send('Page.navigate', { url: new URL(path, tab.server.url).href })).errorText, undefined);
    for (let i = 0; i < 300 && !(await tab.evaluate(READY[path]).catch(() => false)); i++) await pause(50);
    ok(await tab.evaluate(READY[path]), `${path} is ready`);
    await tab.evaluate(`document.fonts.ready.then(() => new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done))))`);
    return tab.evaluate(what);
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

// The word fit makes the section a container at large text; the frame queries name the body, so its blocks still take
// the frame the page picked. Light only: the scheme moves no block.
test('just past 48em at large text, /live and the published page set each block in its frame columns', {
  skip: !findChrome(), timeout: 180000,
}, async (t) => {
  const look = await looker(t);
  const frames = new Set(), narrow = [], rows = [];
  t.after(() => { console.log(JSON.stringify(rows)); });
  for (const path of [PUBLISHED, '/live']) {
    const page = path === '/live' ? '/live' : 'the published page';
    /** @typedef {[width: number, text: 'browser' | 'page', font: number]} At */
    const looks = [960, 1152, 1536, 1544].flatMap((width) => [20, 24, 32]
      .map((font) => /** @type {At} */ ([width, 'browser', font])));
    looks.push([1536, 'page', 16], [1544, 'page', 16]);
    for (const [width, text, font] of looks) {
      const seen = await look(path, width, text, 'light', font, SPANS);
      const at = `${page} at ${width} px, ${text === 'page' ? '200 % by a page style' : `${font * 100 / 16} %`}`;
      frames.add(seen.frame);
      equal(seen.blocks.length, section.blocks.length, at);
      rows.push({ at, frame: seen.frame, widths: seen.blocks.map(({ width: drawn }) => Math.round(drawn)) });
      for (const [i, { width: drawn, span }] of seen.blocks.entries()) {
        if (drawn < span * 0.9 || drawn < seen.track) {
          narrow.push(`${at}, ${seen.frame}: block ${i + 1} is ${Math.round(drawn)} of its ${Math.round(span)} px`);
        }
      }
    }
  }
  deepEqual(narrow, [], 'every block spans its frame columns');
  deepEqual([...frames].sort(), ['compact', 'wide'], 'both frames are seen');
});
