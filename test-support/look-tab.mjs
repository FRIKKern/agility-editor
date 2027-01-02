// One Chrome tab on a dev server for a look test (scripts/dev-*-look.test.mjs): seed the draft, open a page in a
// theme at a width, switch surface and Email controls, read computed colours, and save a clipped capture of a part
// when a captures folder is given. Chrome, the tab and the server close in teardown, on a failure too.
import { equal, fail } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from '../scripts/dev.mjs';
import { startTestChrome, stopOwnedChrome } from '../scripts/lib/chrome.mjs';
import { freePort } from './chrome-env.mjs';
import { pressSurface } from './mail-frame.mjs';

export const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

/** WCAG relative luminance of a computed rgb() colour. @param {string} rgb */
export function luminance(rgb) {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((value) => {
    const c = Number(value) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two computed rgb() colours. */
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** Read until `matches`, or fail with the last value after 15 s. */
export async function until(read, matches) {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read().catch(() => undefined);
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

/** The colour a part shows against: its own or its nearest ancestor's background (an expression's function). */
export const BACKDROP = `(node) => { for (let at = node; at; at = at.parentElement) {
  const fill = getComputedStyle(at).backgroundColor;
  if (fill !== 'rgba(0, 0, 0, 0)' && fill !== 'transparent') return fill; }
  return getComputedStyle(document.documentElement).backgroundColor; }`;

/**
 * A dev server holding `blocks` (each with its wide and compact area) and a tab on it.
 * @param {import('node:test').TestContext} t @param {{ id: string, wide: number[], compact: number[] }[]} blocks
 * @param {string} [captures]
 * @param {{ prove?: Function, mouse?: boolean, scrollbars?: boolean }} [opts] `prove` (dev.mjs) lets Check page run
 * the proof; `mouse`: Chrome says it has one, where it otherwise says it has none, as a phone does; `scrollbars`: it
 * draws them, where it otherwise hides them. The tab has a port and a Chrome of its own, `pid`, so nobody else gets it
 */
export async function lookTab(t, blocks, captures, { prove, mouse, scrollbars } = {}) {
  const port = await freePort();
  const server = await startDevServer(0, prove && ((origin, draft) => prove(origin, draft, undefined, port)));
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  // `edit` may change the rest of the section, such as its saved article choice, before the write.
  const seed = async (list, edit = (_section) => {}) => {
    const url = new URL('/api/draft', server.url);
    const draft = await fetch(url).then((response) => response.json());
    edit(draft.section);
    draft.section.blocks = list.map(({ wide: _w, compact: _c, ...block }) => block);
    for (const frame of /** @type {const} */ (['wide', 'compact'])) {
      draft.section.layout.frames[frame].places = Object.fromEntries(list.map((b) => [b.id, { area: b[frame] }]));
    }
    equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
  };
  await seed(blocks);
  if (captures) await mkdir(captures, { recursive: true });
  pid = await startTestChrome(t, port, { mouse, scrollbars });
  tab = await openTab(port);
  const { send, evaluate, key } = tab;

  const view = async (width, theme, height = 1150) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
  };
  // Every visit is to a new page. The one before may stand at the same address and be just as ready, so a test could go
  // on in it until it is gone. It is left first, and what it kept in the tab's own storage stays.
  const open = async (path, ready, theme) => {
    const url = new URL(path, server.url).href;
    equal((await send('Page.navigate', { url: 'about:blank' })).errorText, undefined);
    await until(() => evaluate('location.href'), (href) => href === 'about:blank');
    equal((await send('Page.navigate', { url })).errorText, undefined);
    await until(() => evaluate(`location.href === ${JSON.stringify(url)}
      && document.readyState === 'complete' && (${ready})`), Boolean);
    await evaluate(`document.documentElement.dataset.colorScheme = '${theme}';
      const editor = document.querySelector('bp-agility');
      if (editor) editor.scheme = '${theme}';`);
  };
  const capture = async (name, selector) => {
    if (!captures) return;
    const rect = await evaluate(`(() => { const node = ${query(selector)};
      node.scrollIntoView({ block: 'center' }); const r = node.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()`);
    const pad = 12, x = Math.max(0, rect.x - pad), y = Math.max(0, rect.y - pad);
    const clip = { x, y, width: rect.width + 2 * pad, height: rect.height + 2 * pad, scale: 1 };
    const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    await writeFile(join(captures, `${name}.png`), Buffer.from(shot.data, 'base64'));
  };
  const choose = async (value) => {
    await pressSurface(tab, value);
    await until(() => evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control')}.value`),
      (surface) => surface === value);
  };
  /** Set an Email control: 'Email width' (desktop, mobile) or 'Dark-mode checks' (on, off). */
  const pick = async (label, name) => {
    const items = `#mail-preview [role=radiogroup][aria-label=${JSON.stringify(label)}] [role=radio]`;
    const radio = `[...document.querySelectorAll(${JSON.stringify(items)})]
      .find((item) => item.textContent.trim().toLowerCase() === ${JSON.stringify(name)})`;
    const checked = await until(() => evaluate(`(() => {
      const item = ${radio};
      if (!item?.checkVisibility() || item.getAttribute('aria-disabled') === 'true') return null;
      if (item.getAttribute('aria-checked') === 'true') return true;
      item.focus();
      return document.activeElement === item ? false : null;
    })()`), (ready) => typeof ready === 'boolean');
    // Keyboard input keeps its target when a layout update moves the control above the Email frame.
    if (!checked) await key(' ', 'Space');
    await until(() => evaluate(`${radio}?.getAttribute('aria-checked')`), (now) => now === 'true');
  };
  return { ...tab, pid, seed, view, open, capture, choose, pick };
}
