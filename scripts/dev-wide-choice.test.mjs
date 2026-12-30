// Large text and the Wide layout, in headless Chrome against the dev server. With CI_FONT=1 it runs with CI's text;
// with AGILITY_EVIDENCE_DIR set it saves a screenshot of each look.
// - At 200 % text the editor picks Compact at 1440 px, and "Wide layout" shows the Wide frame anyway: by keyboard,
//   pressed, said in the width line, focus kept, the canvas scrolling sideways inside the editor and not the page.
// - A text size changed while the editor is open re-picks its frame.
// - The published page (live-page.mjs) takes Wide from 48em in its own text, as /live does, and from 768 px at 100 %.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { createM1Page } from '../src/model/m1-page.js';
import { ciFont } from '../test-support/chrome-env.mjs';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { renderLiveCss, renderLiveHtml } from './lib/live-page.mjs';
import { VIEW } from '../test-support/view-tools.mjs';

const LOOK = `(() => {
  const canvas = document.querySelector('bp-agility [data-slot=agility-canvas], [data-section]');
  const editor = document.querySelector('bp-agility');
  const wide = document.querySelector('[data-slot=agility-viewport-tools] [aria-label="Wide layout"]');
  const root = document.documentElement;
  return {
    cols: getComputedStyle(canvas).gridTemplateColumns.split(' ').length,
    offered: !!wide && wide.parentElement.style.display !== 'none',
    on: wide?.getAttribute('value') ?? null,
    focused: !!wide && wide.contains(document.activeElement),
    line: document.querySelector('[data-slot=agility-viewport-status]')?.textContent.trim() ?? null,
    inside: editor ? editor.scrollWidth - editor.clientWidth : 0,
    sideways: root.scrollWidth - root.clientWidth,
  };
})()`;
const READY = `document.readyState === 'complete' && (document.querySelector('bp-agility')?.readOnly === false
  && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')
  || !!document.querySelector('[data-section]'))`;
const SETTLE = `document.fonts.ready.then(() => new Promise((done) =>
  requestAnimationFrame(() => requestAnimationFrame(done))))`;

/** The published page for `section`, its stylesheet inline, with an optional page style. */
const published = (section, pageStyle = '') => `data:text/html;base64,${Buffer.from(
  renderLiveHtml(section, { cssHrefs: [] }).replace('</head>',
    `<style>${renderLiveCss(section)}${pageStyle}</style></head>`)).toString('base64')}`;

/** @param {import('node:test').TestContext} t */
async function looker(t) {
  const tab = await journeyTab(t);
  await ciFont(tab.send);
  const rows = [];
  /** @param {string} url @param {{ width: number, font?: number, scheme: string, name: string }} at */
  const look = async (url, { width, font = 16, scheme, name }) => {
    await tab.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    if (url) {
      equal((await tab.send('Page.navigate', { url: new URL(url, tab.server.url).href })).errorText, undefined);
      for (let i = 0; i < 300 && !(await tab.evaluate(READY).catch(() => false)); i++) await pause(50);
      ok(await tab.evaluate(READY), `${name} is ready`);
    }
    await tab.evaluate(SETTLE);
    const seen = await tab.evaluate(LOOK);
    rows.push({ name: `${name} (${scheme})`, ...seen });
    await saveEvidence(tab, `${name}-${scheme}`.replace(/[^\w-]+/g, '-'));
    return seen;
  };
  // Opens View, then focuses Wide layout.
  const focusWide = () => tab.evaluate(`(() => {
    const view = document.querySelector(${JSON.stringify(VIEW)});
    if (view.getAttribute('aria-expanded') !== 'true') view.click();
    return new Promise((done) => setTimeout(() => {
      document.querySelector('[aria-label="Wide layout"] [tabindex="0"]').focus();
      done();
    }, 100));
  })()`);
  /** The arrows move the choice between Off and On. @param {'ArrowRight' | 'ArrowLeft'} key */
  const press = async (key) => {
    const windowsVirtualKeyCode = key === 'ArrowRight' ? 39 : 37;
    for (const type of ['rawKeyDown', 'keyUp']) {
      await tab.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode });
    }
  };
  /** @param {unknown} section */
  const draft = async (section) => {
    const sent = await fetch(new URL('/api/draft', tab.server.url), { method: 'PUT',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section }) });
    equal(sent.status, 200, 'the draft is set');
  };
  t.after(() => { console.log(JSON.stringify(rows)); });
  return { tab, look, press, draft, focusWide };
}

const scheme = 'light';
test('at 200 % text the author can still show and edit the Wide layout, and a changed text size re-picks the frame', {
  skip: !findChrome(), timeout: 180000,
}, async (t) => {
  const { tab, look, press, focusWide } = await looker(t);
  const usual = await look('/', { width: 1440, scheme, name: 'editor 1440 100%' });
  deepEqual([usual.cols, usual.offered, usual.sideways], [24, false, 0], 'at 100 % nothing is offered');
  for (const [size, cols] of /** @type {const} */ ([['200%', 8], ['', 24]])) {
    await tab.evaluate(`document.documentElement.style.fontSize = '${size}'`);
    for (let i = 0; i < 40 && (await tab.evaluate(LOOK)).cols !== cols; i++) await pause(50);
    const seen = await look('', { width: 1440, scheme, name: `editor 1440 page style ${size || 'removed'}` });
    deepEqual([seen.cols, seen.offered], [cols, cols === 8], `page style ${size || 'removed'}`);
    ok(seen.line.startsWith(`1440 px · ${cols === 8 ? 'Compact' : 'Wide'}`), seen.line);
  }
  const large = await look('/', { width: 1440, font: 32, scheme, name: 'editor 1440 200%' });
  ok(/^1440 px · Compact/.test(large.line), large.line);
  await focusWide();
  const open = await look('', { width: 1440, font: 32, scheme, name: 'editor 1440 200% View open' });
  deepEqual([open.cols, open.offered, open.on, open.focused], [8, true, 'off', true], 'auto pick at 200 %');
  await press('ArrowRight');
  for (let i = 0; i < 40 && (await tab.evaluate(LOOK)).cols !== 24; i++) await pause(50);
  const chosen = await look('', { width: 1440, font: 32, scheme, name: 'editor 1440 200% Wide chosen' });
  deepEqual([chosen.cols, chosen.on, chosen.focused, chosen.sideways], [24, 'on', true, 0], 'Wide chosen');
  ok(/^1440 px · Wide layout, as readers on a large screen see it · Your text size would pick Compact, so the/
    .test(chosen.line), chosen.line);
  const narrow = await look('', { width: 1024, font: 32, scheme, name: 'editor 1024 200% Wide chosen' });
  ok(narrow.inside > 0 && narrow.sideways === 0, `scrolls inside the editor: ${JSON.stringify(narrow)}`);
  await press('ArrowLeft');
  for (let i = 0; i < 40 && (await tab.evaluate(LOOK)).cols !== 8; i++) await pause(50);
  deepEqual(((s) => [s.cols, s.on])(await tab.evaluate(LOOK)), [8, 'off'], 'off again: Compact');
  const phone = await look('/', { width: 390, font: 32, scheme, name: 'editor 390 200%' });
  deepEqual([phone.cols, phone.sideways], [8, 0], '390 px at 200 %');
});

test('an empty page keeps the choice, and the published page takes Wide from 48em of its own text', {
  skip: !findChrome(), timeout: 180000,
}, async (t) => {
  const { tab, look, press, draft, focusWide } = await looker(t);
  const empty = structuredClone(createM1Page());
  empty.blocks = [];
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  const [label, section] = /** @type {const} */ (['empty', empty]);
  await draft(section);
  const seen = await look('/', { width: 1440, font: 32, scheme, name: `editor ${label} 1440 200%` });
  deepEqual([seen.cols, seen.sideways], [8, 0], `${label}: auto pick`);
  await focusWide();
  await press('ArrowRight');
  for (let i = 0; i < 40 && (await tab.evaluate(LOOK)).cols !== 24; i++) await pause(50);
  const chosen = await look('', { width: 1440, font: 32, scheme, name: `editor ${label} 1440 200% Wide` });
  deepEqual([chosen.cols, chosen.on, chosen.sideways], [24, 'on', 0], `${label}: Wide chosen`);
  const page = await look(published(section, 'html{font-size:200%}'),
    { width: 1440, scheme, name: `published ${label} 1440 page style 200%` });
  deepEqual([page.cols, page.sideways], [8, 0], `${label}: published`);
  for (const [width, font, cols] of /** @type {const} */ ([[767, 16, 8], [768, 16, 24], [768, 32, 8]])) {
    const name = `published ${width} ${font === 32 ? 'browser 200%' : '100%'}`;
    const seen = await look(published(createM1Page()), { width, font, scheme, name });
    deepEqual([seen.cols, seen.sideways], [cols, 0], name);
  }
});
