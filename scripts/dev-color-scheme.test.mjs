// The editor and /live follow the system colour setting live, in headless Chrome against the dev server (ADR 0010):
// switching the emulated prefers-color-scheme, with no reload, changes the editor chrome's and the live page's BarkUI
// token colours, while the Email body stays light as recipients first see it. In dark, text, muted text and the focus
// ring keep at least 4.5:1 on the ground. Set AGILITY_COLOR_SCHEME_CAPTURES to a folder to save the starting page and
// an every-block page in the editor and /live at 375 and 1280, light and dark, plus the Email panel at 1280.
import { deepEqual, equal, fail, notDeepEqual, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { everyBlockPage } from '../test-support/every-block-page.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_COLOR_SCHEME_CAPTURES;
const EDITOR_READY = "document.querySelector('bp-agility')?.readOnly === false";
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const MAIL = '#mail-preview [data-slot=agility-mail-content]';
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read().catch(() => undefined);
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

/** WCAG relative luminance of a computed `rgb()`/`rgba()` colour (opaque colours only). */
function luminance(colour) {
  const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
    .map((v) => v / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Each token's colour where `host` draws it, read through a probe so light-dark() resolves in host's scheme. */
const tokens = (host) => `(() => {
  const host = ${query(host)}, probe = document.createElement('span');
  host.append(probe);
  const read = (name) => { probe.style.color = 'var(' + name + ')'; return getComputedStyle(probe).color; };
  const out = Object.fromEntries(['--ui-background', '--ui-foreground', '--ui-muted-foreground', '--ui-border',
    '--ui-ring-border'].map((name) => [name, read(name)]));
  probe.remove();
  return out;
})()`;

/** The root's scheme attribute, its declared color-scheme and meta, and the drawn colours of `parts`. */
const look = (parts) => `(() => {
  const html = document.documentElement, style = (s) => getComputedStyle(document.querySelector(s));
  const parts = ${JSON.stringify(parts)};
  return {
    attribute: html.dataset.colorScheme, declared: getComputedStyle(html).colorScheme,
    meta: document.querySelector('meta[name=color-scheme]')?.content,
    colours: Object.fromEntries(parts.map((s) => [s,
      [style(s).backgroundColor, style(s).color, style(s).borderTopColor]])),
  };
})()`;

test('the editor and /live follow the system colour setting live; the Email body stays light', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  const emulate = (theme) => send('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: theme }] });
  const size = (width) => send('Emulation.setDeviceMetricsOverride',
    { width, height: 1150, deviceScaleFactor: 1, mobile: false });
  const open = async (path, ready) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)}
      && document.readyState === 'complete' && (${ready})`), Boolean);
  };
  const choose = async (value) => {
    await evaluate(`${query(SURFACE(value))}.scrollIntoView({ block: 'nearest' })`);
    await click(SURFACE(value));
    await until(() => evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control')}.value`),
      (surface) => surface === value);
  };
  const capture = async (name, selector) => {
    if (!CAPTURES) return;
    let clip;
    if (selector) {
      const r = await evaluate(`(() => { const r = ${query(selector)}.getBoundingClientRect();
        return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()`);
      clip = { ...r, scale: 1 };
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };

  // The editor, the Email panel open: one page load, the OS setting switched under it.
  await size(1280);
  await emulate('light');
  await open('/', EDITOR_READY);
  await choose('email');
  await until(() => evaluate(`${query(MAIL)}.childElementCount`), (n) => n > 0);
  const CHROME = ['html', 'bp-agility', 'bp-agility [data-slot=agility-block]', '.panel', '#mail-preview'];
  /** @type {Record<string, any>} */ const editor = {};
  for (const theme of ['light', 'dark', 'light']) {
    await emulate(theme);
    const seen = await evaluate(look([...CHROME, MAIL]));
    if (editor[theme]) {
      deepEqual(seen.colours, editor[theme].colours, `${theme}: switching back restores every colour`);
      continue;
    }
    editor[theme] = { ...seen, element: await evaluate(`${query('bp-agility')}.dataset.colorScheme`),
      tokens: await evaluate(tokens('bp-agility')), mail: await evaluate(tokens(MAIL)) };
  }
  const { light, dark } = editor;
  for (const [theme, seen] of Object.entries(editor)) {
    equal(seen.attribute, 'system', `${theme}: the page honours the system setting`);
    equal(seen.element, 'system', `${theme}: the editor honours the system setting`);
    equal(seen.declared, 'light dark', `${theme}: the root declares both schemes`);
    equal(seen.meta, 'light dark', `${theme}: the page tells the browser both schemes before CSS loads`);
  }
  for (const part of CHROME) notDeepEqual(light.colours[part], dark.colours[part], `${part} follows the scheme`);
  for (const name of Object.keys(light.tokens)) notDeepEqual(light.tokens[name], dark.tokens[name], name);
  ok(luminance(dark.colours.html[0]) < 0.05 && luminance(light.colours.html[0]) > 0.9, 'dark ground, light ground');
  deepEqual(dark.colours[MAIL], light.colours[MAIL], 'the Email body draws the same in either scheme');
  deepEqual(dark.mail, light.mail, 'the Email body keeps light tokens in either scheme');
  ok(luminance(dark.colours[MAIL][0]) > 0.9, `the Email body is light: ${dark.colours[MAIL][0]}`);
  ok(contrast(dark.colours[MAIL][0], dark.colours[MAIL][1]) >= 4.5, 'Email words read on the light body');

  /** @type {Record<string, number>} */ const ratios = {};
  for (const [theme, { tokens: tk, colours }] of Object.entries(editor)) {
    const ground = tk['--ui-background'];
    Object.assign(ratios, {
      [`${theme} text on page`]: contrast(colours.html[1], colours.html[0]),
      [`${theme} text on panel`]: contrast(colours['.panel'][1], colours.html[0]),
      [`${theme} text on canvas block`]: contrast(colours['bp-agility [data-slot=agility-block]'][1],
        colours['bp-agility [data-slot=agility-block]'][0]),
      [`${theme} muted text`]: contrast(tk['--ui-muted-foreground'], ground),
      [`${theme} focus ring`]: contrast(tk['--ui-ring-border'], ground),
    });
  }
  t.diagnostic(`contrast ${JSON.stringify(Object.fromEntries(Object.entries(ratios)
    .map(([k, v]) => [k, Math.round(v * 100) / 100])))}`);
  for (const [name, ratio] of Object.entries(ratios)) ok(ratio >= 4.5, `${name}: ${ratio.toFixed(2)}:1`);

  // /live, one load, the OS setting switched under it.
  const LIVE = ['html', '[data-slot=agility-block]', '[data-block]'];
  await emulate('light');
  await open('/live', `!!${query('[data-block]')}`);
  const live = {};
  for (const theme of ['light', 'dark']) {
    await emulate(theme);
    live[theme] = await evaluate(look(LIVE));
    equal(live[theme].attribute, 'system', `/live ${theme}: honours the system setting`);
    equal(live[theme].meta, 'light dark', `/live ${theme}: both schemes before CSS loads`);
  }
  for (const part of LIVE) notDeepEqual(live.light.colours[part], live.dark.colours[part], `/live ${part}`);
  deepEqual(live.dark.colours.html, dark.colours.html, '/live and the editor share the dark ground');

  // The evidence: the starting page and every block, editor and /live, 375 and 1280, light and dark.
  if (!CAPTURES) return;
  const { section, fields } = everyBlockPage();
  for (const [tag, page] of [['start', { section: createM1Page() }], ['every-block', { section, fields }]]) {
    const saved = await (await fetch(new URL('/api/draft', server.url),
      { method: 'PUT', body: JSON.stringify(page) })).json();
    ok(!saved.error, saved.error);
    for (const width of [375, 1280]) {
      for (const theme of ['light', 'dark']) {
        await size(width);
        await emulate(theme);
        await open('/', EDITOR_READY);
        await capture(`${tag}-editor-${width}-${theme}`);
        if (tag === 'start' && width === 1280) {
          await choose('email');
          await until(() => evaluate(`${query(MAIL)}.childElementCount`), (n) => n > 0);
          await capture(`email-panel-${width}-${theme}`, '#mail-preview');
          await choose('tui');
          await capture(`terminal-panel-${width}-${theme}`, '#tui-preview');
        }
        await open('/live', `!!${query('[data-block]')}`);
        await capture(`${tag}-live-${width}-${theme}`);
      }
    }
  }
});
