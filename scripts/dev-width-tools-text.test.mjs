// View's tools and the first frame at 200 % text, in headless Chrome against the dev server, light and dark. With
// CI_FONT=1 it runs with CI's text; with AGILITY_EVIDENCE_DIR set it saves a screenshot of each look.
// - Open, the tools lie under their button, whole in the window, and cover neither it nor the header's controls,
//   nor the focus, at 390, 768 and 1440 px, on an empty page and a broken image too. Escape folds them and focus
//   goes back to View; Tab past the last tool folds them. The canvas under them is the editing area: a press or
//   focus there folds them.
// - The first frame painted is the one the width bar keeps: Compact at 768 and 1440 px, with 200 % browser text or
//   a 200 % page style; Wide at 1440 px at 100 %.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { createM1Page } from '../src/model/m1-page.js';
import { everyBlockPage } from '../test-support/every-block-page.mjs';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { VIEW } from '../test-support/view-tools.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

// What the open tools lie over: each visible control outside them and the canvas (in the header, the editor's bar
// or the inspector) that they share a point with and paint over there, and whether the focus or View is one.
const COVER = `(() => {
  const tools = document.querySelector('[data-slot=agility-view] [data-slot=popover-content]');
  const t = tools.getBoundingClientRect();
  const under = (node) => {
    const r = node.getBoundingClientRect();
    const x = (Math.max(r.left, t.left) + Math.min(r.right, t.right)) / 2;
    const y = (Math.max(r.top, t.top, 0) + Math.min(r.bottom, t.bottom, innerHeight)) / 2;
    const overlap = r.width && r.height && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top;
    return !!overlap && tools.contains(document.elementFromPoint(x, y));
  };
  const name = (node) => (node.getAttribute('aria-label') || node.textContent).trim().slice(0, 24);
  const controls = [...document.querySelectorAll('button, a[href], input, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((node) => !tools.contains(node) && !node.closest('[data-slot$=canvas]') && node.checkVisibility()
      // Drawn only while it has the focus (check-skip.js), and its panel is always in the window.
      && !node.closest('#check-skip:not(:focus-within)'));
  const active = document.activeElement;
  const view = document.querySelector(${JSON.stringify(VIEW)}).getBoundingClientRect();
  return {
    open: document.querySelector(${JSON.stringify(VIEW)}).getAttribute('aria-expanded'),
    covered: controls.filter(under).map(name),
    width: under(document.querySelector(${JSON.stringify(VIEW)})),
    focus: !!active && !tools.contains(active) && under(active),
    inTools: tools.contains(active), onWidth: active?.matches(${JSON.stringify(VIEW)}),
    whole: t.top >= 0 && t.bottom <= innerHeight + 1,
    tools: [Math.round(t.top), Math.round(t.bottom)], view: [Math.round(view.top), Math.round(view.bottom)],
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;
// Every distinct frame the canvas drew the page in, as its column count, from the first animation frame with blocks.
const RECORD = `(() => {
  const seen = (window.agilityFrames = []);
  const held = (window.agilityHeld = []);
  const step = () => {
    const editor = document.querySelector('bp-agility');
    const canvas = editor?.querySelector('[data-slot=agility-canvas]');
    const attr = editor?.getAttribute('frame');
    const now = attr && canvas?.checkVisibility() ? attr + ' ' + Math.round(canvas.getBoundingClientRect().width) : '';
    if (now && held.at(-1) !== now) held.push(now);
    const drawn = canvas?.checkVisibility() && canvas.querySelector('[data-slot=agility-block]');
    const cols = drawn ? getComputedStyle(canvas).gridTemplateColumns.split(' ').length : 0;
    if (cols > 1 && seen.at(-1) !== cols) seen.push(cols);
    if (performance.now() < 6000) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})()`;
const BIG = `new MutationObserver((_, watch) => {
  if (document.documentElement) { document.documentElement.style.fontSize = '200%'; watch.disconnect(); }
}).observe(document, { childList: true })`;
const READY = `document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
  && !!document.querySelector(${JSON.stringify(VIEW)})`;
const SETTLE = `document.fonts.ready.then(() => new Promise((done) =>
  requestAnimationFrame(() => requestAnimationFrame(done))))`;

/** @param {import('node:test').TestContext} t */
async function looker(t) {
  const tab = await journeyTab(t);
  const rows = [];
  // Every look is taken before any is judged, so a run lists all that differ, the before and after tables whole.
  const misses = [];
  /** @param {unknown} got @param {unknown} want @param {string} what */
  const check = (got, want, what) => {
    if (!isDeepStrictEqual(got, want)) misses.push(`${what}: ${JSON.stringify(got)}`);
  };
  t.after(() => { console.log(JSON.stringify(rows)); });
  /** @param {{ width: number, height: number, font?: number, scheme: string }} at */
  const load = async ({ width, height, font = 32, scheme }) => {
    await tab.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    equal((await tab.send('Page.navigate', { url: tab.server.url })).errorText, undefined);
    for (let i = 0; i < 300 && !(await tab.evaluate(READY).catch(() => false)); i++) await pause(50);
    ok(await tab.evaluate(READY), 'the editor is ready');
    await tab.evaluate(SETTLE);
  };
  /** @param {string} name */
  const cover = async (name) => {
    await tab.evaluate(SETTLE);
    const seen = await tab.evaluate(COVER);
    rows.push({ name, ...seen });
    await saveEvidence(tab, name.replace(/[^\w-]+/g, '-'));
    return seen;
  };
  /** @param {unknown} section */
  const draft = async (section) => {
    if (!section) return equal((await fetch(new URL('/api/reset', tab.server.url), { method: 'POST' })).ok, true);
    const sent = await fetch(new URL('/api/draft', tab.server.url), { method: 'PUT',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section }) });
    equal(sent.status, 200, 'the draft is set');
  };
  return { tab, rows, load, cover, draft, check, misses };
}

/** An empty page, and the every-block page with an image that fails to load. */
function pages() {
  const empty = structuredClone(createM1Page());
  empty.blocks = [];
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  const { section: broken } = everyBlockPage();
  const image = broken.blocks.find((block) => block.type === 'image');
  image.src = '/missing-picture.png';
  return /** @type {const} */ ([['every block', null], ['empty', empty], ['broken image', broken]]);
}

for (const scheme of ['light', 'dark']) {
  test(`at 200 % text View's open tools cover no control and not the focus (${scheme})`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const { tab, load, cover, draft, check, misses } = await looker(t);
    const open = async () => {
      await tab.evaluate(`document.querySelector(${JSON.stringify(VIEW)}).focus()`);
      await keyboard(tab.send).press('Enter');
      for (let i = 0; i < 40 && (await tab.evaluate(COVER)).open !== 'true'; i++) await pause(50);
    };
    for (const [label, section] of pages()) {
      await draft(section);
      for (const [width, height] of label === 'every block' ? [[390, 844], [768, 1024], [1440, 900]] : [[390, 844]]) {
        const name = `${label} ${width} 200% ${scheme}`;
        await load({ width, height, scheme });
        check((await tab.evaluate(COVER)).open, 'false', `${name}: folded in a window short for its text`);
        await open();
        const seen = await cover(`${name} View open`);
        check([seen.open, seen.covered, seen.width, seen.focus, seen.inTools, seen.whole, seen.sideways],
          ['true', [], false, false, true, true, 0], `${name}: open, covered, View/focus covered, focus in, whole`);
        check(seen.tools[0] >= seen.view[1] - 1, true, `${name}: the tools sit under their button`);
        await tab.key('Escape');
        const shut = await cover(`${name} Escape`);
        check([shut.open, shut.onWidth], ['false', true], `${name}: Escape folds them, focus back on View`);
        await open();
        await tab.evaluate(`[...document.querySelectorAll(
          '[data-slot=agility-viewport-tools] :is([data-slot=select-trigger], [tabindex="0"])',
        )].filter((node) => node.checkVisibility()).at(-1).focus()`);
        await tab.key('Tab');
        const past = await cover(`${name} Tab past the last tool`);
        check([past.open, past.inTools], ['false', false], `${name}: Tab past the last tool folds them`);
        // Seen, which it is with the focus, Go to Check page is not under the tools either.
        await open();
        // As Tab does: with nothing chosen the panel comes up as the key goes down (panel-away.js).
        await tab.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })),
          document.querySelector('#check-skip [data-slot=button]').focus()`);
        const skip = await cover(`${name} Go to Check page`);
        check([await tab.evaluate("!!document.activeElement.closest('#check-skip')"), skip.focus], [true, false],
          `${name}: Go to Check page has the focus and is not covered`);
      }
    }
    deepEqual(misses, []);
  });

  test(`the first frame painted is the one the width bar keeps (${scheme})`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { tab, rows, load, draft, check, misses } = await looker(t);
    await draft(null);
    // Without Page.enable, Linux Chrome never runs the recorder, and every look reads null.
    await tab.send('Page.enable');
    const { identifier } = await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
    for (const [width, text, cols] of /** @type {const} */ ([[1440, '100%', 24], [768, '100%', 0],
      [768, 'browser 200%', 8], [1440, 'browser 200%', 8],
      [768, 'page style 200%', 8], [1440, 'page style 200%', 8]])) {
      const style = text.startsWith('page') ? await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: BIG })
        : null;
      await load({ width, height: 900, font: text === 'browser 200%' ? 32 : 16, scheme });
      await pause(500);
      const [frames, held] = await tab.evaluate('[window.agilityFrames, window.agilityHeld]');
      rows.push({ name: `first frame ${width} ${text} ${scheme}`, frames, held });
      if (style) await tab.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: style.identifier });
      if (cols) check(frames, [cols], `${width} px at ${text}: frames painted, as columns`);
    }
    await tab.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    deepEqual(misses, []);
  });
}
