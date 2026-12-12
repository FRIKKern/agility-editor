import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { pngPixels } from '../test-support/png-pixels.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const LOOKS = /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]);
const STATUS = '#proof-label + [role=status]';
const CHECK = '#check [data-slot=button]';
const TERMINAL = '#tui-preview pre';
const EMAIL = '[data-slot=agility-mail-preview-panel]';
const DARK = `${EMAIL} [aria-label="Dark-mode checks"]`;
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function reader(t) {
  ok(findChrome(), 'Chrome is required for reader polish evidence');
  const port = await freePort();
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { evaluate, send, click, key } = tab;
  async function wait(expression) {
    const deadline = Date.now() + 15000;
    while (!(await evaluate(expression).catch(() => false))) {
      ok(Date.now() < deadline, expression);
      await setTimeout(40, undefined, { signal: t.signal });
    }
  }
  async function open() {
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await wait(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false
      && ${q('[data-slot=agility-surface-parity]')}?.getAttribute('aria-busy') === null`);
  }
  /** @param {(typeof LOOKS)[number]} look */
  async function look([width, value]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    deepEqual(await evaluate('[innerWidth, matchMedia("(prefers-color-scheme: dark)").matches]'),
      [width, value === 'dark']);
  }
  async function surface(value, visible) {
    await click(`[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`);
    await wait(`${q(visible)}?.checkVisibility()`);
  }
  async function shot(selector, name) {
    const clip = await evaluate(`(async () => {
      await document.fonts.ready;
      // The whole frame: the preview it sits in scrolls inside a box of its own.
      ${q(selector)}.closest('[data-slot=agility-preview-dock] > *')?.style.setProperty('max-height', 'none');
      const { x, y, width, height } = ${q(selector)}.getBoundingClientRect();
      window.__clip = [x + scrollX, y + scrollY];
      return { x: Math.round(x + scrollX), y: Math.round(y + scrollY),
        width: Math.floor(width), height: Math.floor(height), scale: 1 };
    })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    const png = Buffer.from(data, 'base64');
    const dir = process.env.AGILITY_READER_POLISH_EVIDENCE;
    if (dir) await writeFile(join(dir, `${name}.png`), png);
    return png;
  }
  return { ...tab, open, look, surface, wait, shot, draft: new URL('/api/draft', server.url), key };
}


// TEMPORARY probe (window 30): the Terminal look right after a width change, the old way and the new. Not for merge.
const SETTLED = `${q('[data-slot=agility-surface-parity]')}?.getAttribute('aria-busy') === null`;
const RECT = `(() => { const r = ${q(TERMINAL)}.getBoundingClientRect(); return [r.x + scrollX, r.y + scrollY]; })()`;
for (const mode of ['old', 'shifted']) {
  test(`PROBE terminal seam ${mode}`, { timeout: 900000 }, async (t) => {
    const out = [];
    for (let i = 0; i < Number(process.env.PROBE_N || 10); i++) {
      await t.test(`${mode} ${i}`, async (t) => {
        const page = await reader(t);
        await page.open();
        await page.surface('tui', TERMINAL);
        await page.click('[aria-label="Terminal width"] ui-segmented-control-item[value="120"]');
        if (mode === 'shifted') await page.wait(SETTLED);
        await page.look(LOOKS[0]);
        const { line, cell, bottom } = await page.evaluate(`(() => {
          const pre = ${q(TERMINAL)}, style = getComputedStyle(pre), rows = pre.textContent.split('\\n');
          return { line: parseFloat(style.lineHeight), cell: parseFloat(style.fontSize) * 0.63,
            bottom: rows.findIndex((row) => row.startsWith('┗')) };
        })()`);
        const busy = await page.evaluate(`!(${SETTLED})`);
        let rows = pngPixels(await page.shot(TERMINAL, `probe-${mode}-${i}`));
        if (mode === 'shifted') {
          // As if the frame had moved up 100 px after the measure, as the Air saw while the check was busy.
          const [x, y] = await page.evaluate('window.__clip');
          const clip = { x: Math.round(x), y: Math.round(y) + 100, width: 340, height: 218, scale: 1 };
          const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
          rows = pngPixels(Buffer.from(data, 'base64'));
        }
        const after = await page.evaluate(RECT);
        const clip = await page.evaluate(`window.__clip`);
        const contrast = (pixel, ground) => Math.max(...pixel.map((value, k) => Math.abs(value - ground[k])));
        let gap = -1;
        for (let y = Math.ceil(line * 0.7); y < Math.floor(line * (bottom + 0.3)); y++) {
          const row = rows[y];
          if (!row.slice(0, Math.ceil(cell)).some((p) => contrast(p, row[Math.ceil(cell) + 1]) > 12)) { gap = y; break; }
        }
        out.push({ i, busy, clip, after, moved: Math.abs(after[1] - clip[1]) >= 1, gap });
      });
    }
    t.diagnostic(`PROBE ${mode}: moved ${out.filter((o) => o.moved).length} of ${out.length}, ` +
      `gap ${out.filter((o) => o.gap >= 0).length} of ${out.length}, busy ${out.filter((o) => o.busy).length}`);
    for (const o of out) t.diagnostic(`PROBE ${mode} ${JSON.stringify(o)}`);
  });
}
