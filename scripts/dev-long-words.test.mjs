// Words fit their block on a phone at 200 % text (WCAG 1.4.10), on the editor's canvas, on /live and on the published
// page (live-page.mjs, written into a tab on the dev server for its BarkUI styles and image), light and dark.
// At 320 and 390 px, with the text doubled by the browser or by a page style, no word runs past its block, a long
// lowercase word splits at a hyphen where Chrome can hyphenate, and a one-word heading steps down in size until it
// fits whole. The page has the start page's "Welcome", a long heading word, a long address as a link's words and a
// narrow two-column row. At 100 % text nothing hyphenates or steps down, and a word is split only where it has no room
// on a line of its own, as in a narrow column: the same in the editor as for readers.
// With CI_FONT=1 it runs with CI's text; AGILITY_WORD_SHOTS saves screenshots.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { ciFont } from '../test-support/chrome-env.mjs';
import { journeyTab } from '../test-support/journey-tab.mjs';
import { wordFit } from '../test-support/word-fit.mjs';
import { barkuiBaseCss } from './lib/barkui-serve.mjs';
import { findChrome } from './lib/chrome.mjs';
import { renderLiveCss, renderLiveHtml } from './lib/live-page.mjs';

const SHOTS = process.env.AGILITY_WORD_SHOTS;
const ADDRESS = 'https://example.com/neighbourhoodinformationcentre';
const CANVAS = 'main[data-live] .canvas, bp-agility [data-slot=agility-canvas]';
const PUBLISHED = '[data-section]';

/** The start page with a long heading word, a link whose words are a long address and a narrow two-column row. */
export function longWordsPage(section) {
  section.blocks.push(
    { id: 'long-h', type: 'heading', level: 2, heading: 'Neighbourhoods' },
    { id: 'left', type: 'paragraph', text: 'Accessibility everywhere' },
    { id: 'right', type: 'paragraph', text: 'Understandable information' },
    { id: 'long-link', type: 'link', label: ADDRESS, href: ADDRESS },
  );
  const rows = { compact: [14, 1, 5, 9], wide: [10, 2, 7, 12] };
  for (const [frame, [row, start, middle, end]] of Object.entries(rows)) {
    Object.assign(section.layout.frames[frame].places, {
      'long-h': { area: [row, start, row + 1, end] }, left: { area: [row + 1, start, row + 2, middle] },
      right: { area: [row + 1, middle, row + 2, end] }, 'long-link': { area: [row + 2, start, row + 3, end] },
    });
  }
}

const PAGE_STYLE = `(() => { const set = () => { const root = document.documentElement;
  if (root) root.style.fontSize = '200%'; return !!root; };
  if (!set()) new MutationObserver((_, seen) => { if (set()) seen.disconnect(); })
    .observe(document, { childList: true }); })()`;
const READY = {
  '/': `document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false`,
  '/live': `document.readyState === 'complete' && !!document.querySelector('main[data-live] .canvas')`,
};
READY['/published'] = READY['/live'].replace('main[data-live] .canvas', PUBLISHED);
/** The published page, its stylesheet inline, in place of the open document. */
const publish = (section, text) => `(() => {
  document.open(); document.write(${JSON.stringify(renderLiveHtml(section, { cssHrefs: barkuiBaseCss })
    .replace('</head>', `<style>${renderLiveCss(section)}</style></head>`))}); document.close();
  if (${text === 'page'}) document.documentElement.style.fontSize = '200%'; })()`;
// How the canvas's heading and first paragraph wrap ([hyphens, overflow-wrap, font size in px]), and whether the canvas
// is a size container.
const WRAPPING = `[...document.querySelectorAll('${CANVAS}, ${PUBLISHED}')].slice(0, 1).flatMap((canvas) => [
  ...['h1', 'p'].map((tag) => { const { hyphens, overflowWrap, fontSize } = getComputedStyle(canvas.querySelector(tag));
    return [hyphens, overflowWrap, parseFloat(fontSize)]; }), getComputedStyle(canvas).containerType])`;

/** @param {import('node:test').TestContext} t @param {((section: any) => void) | null} [edit] */
export async function wordLooker(t, edit = longWordsPage) {
  const tab = await journeyTab(t);
  const draftUrl = new URL('/api/draft', tab.server.url);
  const draft = await (await fetch(draftUrl)).json();
  edit?.(draft.section);
  equal((await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
  await ciFont(tab.send);
  await tab.send('Page.enable'); // without it Chrome never runs the page style
  let style = null;
  /** @param {string} path @param {number} width @param {'100' | 'browser' | 'page'} text @param {string} scheme */
  const look = async (path, width, text, scheme) => {
    if (style) await tab.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: style });
    style = text !== 'page' ? null
      : (await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_STYLE })).identifier;
    const font = text === 'browser' ? 32 : 16;
    await tab.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    const url = new URL(path === '/published' ? '/live' : path, tab.server.url).href;
    equal((await tab.send('Page.navigate', { url })).errorText, undefined);
    if (path === '/published') await tab.evaluate(publish(draft.section, text));
    for (let i = 0; i < 300 && !(await tab.evaluate(READY[path]).catch(() => false)); i++) await pause(50);
    ok(await tab.evaluate(READY[path]), `${path} is ready`);
    await tab.evaluate(`document.fonts.ready.then(() => new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done))))`);
    if (SHOTS) {
      await mkdir(SHOTS, { recursive: true });
      const name = `${edit ? 'long' : 'start'}-${path.slice(1) || 'canvas'}-${width}-${text}-${scheme}.png`;
      const { data } = await tab.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      await writeFile(join(SHOTS, name), Buffer.from(data, 'base64'));
    }
    const fit = path === '/published' ? wordFit(PUBLISHED, ':scope > *') : wordFit(CANVAS);
    return { ...await tab.evaluate(fit), wrapping: await tab.evaluate(WRAPPING) };
  };
  return Object.assign(look, { tab });
}

for (const scheme of ['light', 'dark']) {
  test(`at 200 % text on a phone every word stays in its block and "Welcome" stays whole (${scheme})`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const look = await wordLooker(t);
    for (const path of ['/', '/live', '/published']) {
      for (const text of /** @type {const} */ (['browser', 'page'])) {
        for (const width of [320, 390]) {
          const at = `${path} at ${width} px, 200 % text by the ${text}`;
          const seen = await look(path, width, text, scheme);
          deepEqual({ past: seen.past, sideways: seen.sideways }, { past: [], sideways: 0 }, at);
          // The one-word heading steps down until it fits whole: Chrome never hyphenates a capitalized word.
          ok(![...seen.broken, ...seen.hyphenated].includes('Welcome'), `${at}: "Welcome" splits`);
          const [[hyphens, wrap, size], [, , body], container] = seen.wrapping;
          deepEqual([hyphens, wrap, container], ['auto', 'anywhere', 'inline-size'], `${at}: the heading's wrapping`);
          ok(size >= body && size < body * 2, `${at}: the heading is ${size} px, the text ${body} px`);
          // A long lowercase word in the narrow row splits at a hyphen where this Chrome can hyphenate. At 320 px
          // /live's column holds about three letters, too few for any hyphenated part, so it is read at 390.
          const plain = seen.broken.includes('information');
          if (seen.hyphenates && width === 390) ok(!plain, `${at}: "information" splits with no hyphen`);
          else if (!seen.hyphenates) t.diagnostic(`${at}: this Chrome can't hyphenate English`);
        }
      }
      // At 100 % text nothing hyphenates or steps down. 'anywhere' splits only a word that is longer than its line, so
      // the words of the start page, which all have room, stay whole.
      const usual = await look(path, 390, '100', scheme);
      const want = [['manual', 'anywhere', 32], ['manual', 'anywhere', 16], 'normal'];
      deepEqual(usual.wrapping, want, `${path} at 390 px, 100 % text`);
      const narrow = ['Accessibility', 'everywhere', 'Understandable', 'information'];
      deepEqual(usual.broken.filter((word) => !narrow.includes(word) && !ADDRESS.includes(word)), [],
        `${path} at 390 px, 100 % text: only a word with no room is split`);
      deepEqual(usual.hyphenated, [], `${path} at 390 px, 100 % text: nothing hyphenated`);
    }
  });
}
