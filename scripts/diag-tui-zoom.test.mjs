// TEMPORARY diagnostic for #314: repeats the text-zoom width click and logs what the page did. Never fails.
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const PORT = 22100 + process.pid % 1500;
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const WIDEST = '#tui-preview ui-segmented-control-item[value="120"]';
const afterPaint = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';

test('DIAG #314 text-zoom width click', { timeout: 240000, skip: !findChrome() }, async (t) => {
  const server = await startDevServer(0);
  const pid = await startChrome(PORT);
  const tab = await openTab(PORT);
  t.after(async () => { try { await tab.close(); } finally { await stopOwnedChrome(PORT, pid); await server.close(); } });
  const { send, evaluate, click } = tab;
  await send('Page.enable');
  const until = async (read, ok, n = 200) => { for (let i = 0; i < n; i++) { const v = await read(); if (ok(v)) return v; await setTimeout(50); } return null; };
  const results = [];
  for (let attempt = 0; attempt < 12; attempt++) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: server.url });
    await until(() => evaluate(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
    await send('Page.setFontSizes', { fontSizes: { standard: 20 } });
    await evaluate(`(() => {
      const T = () => Math.round(performance.now());
      const name = (el) => el?.tagName ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.getAttribute('value') ? '[' + el.getAttribute('value') + ']' : '') + (el.getAttribute('data-slot') ? '{' + el.getAttribute('data-slot') + '}' : '') : String(el);
      window.__log = [];
      for (const type of ['pointerdown', 'pointerup', 'click', 'valuechange', 'focusin', 'scroll']) document.addEventListener(type, (e) => __log.push([T(), type, name(e.target), e.clientX, e.clientY, Math.round(scrollY), e.detail?.value]), true);
      const ro = new ResizeObserver((es) => es.forEach((e) => __log.push([T(), 'resize', name(e.target), Math.round(e.contentRect.width), Math.round(e.contentRect.height), Math.round(scrollY)])));
      document.querySelectorAll('.details > *, nav, header, main, bp-agility').forEach((el) => ro.observe(el));
      new MutationObserver((ms) => __log.push([T(), 'mut', ms.length, name(ms[0].target)])).observe(document.querySelector('.details'), { childList: true, subtree: true, attributes: true, characterData: true });
      return 0;
    })()`);
    await evaluate(`document.querySelector(${JSON.stringify(TERMINAL)}).scrollIntoView({ block: 'nearest' })`);
    await click(TERMINAL);
    await until(() => evaluate(`!!document.querySelector(${JSON.stringify(WIDEST)})`), Boolean);
    await evaluate(`(async () => { document.querySelector(${JSON.stringify(WIDEST)}).scrollIntoView({ block: 'center' }); await ${afterPaint}; })()`);
    const before = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(WIDEST)}), r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
      __log.push([Math.round(performance.now()), 'RECT', x, y, Math.round(scrollY)]);
      const rows = [...el.parentNode.children].map((c) => { const b = c.getBoundingClientRect(); return [c.getAttribute('value'), Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; });
      return { x, y, hit: hit?.tagName + '[' + hit?.getAttribute?.('value') + ']' + hit?.getAttribute?.('data-slot'), rows, coarse: matchMedia('(pointer: coarse)').matches, anyCoarse: matchMedia('(any-pointer: coarse)').matches, hover: matchMedia('(hover: hover)').matches };
    })()`);
    await click(WIDEST);
    const after = await until(() => evaluate(`document.querySelector('#tui-preview pre').textContent.split('\\n')[0].length`), (n) => n === 120, 60);
    const log = await evaluate(`(async () => { await ${afterPaint}; return __log; })()`);
    const value = await evaluate(`document.querySelector('#tui-preview ui-segmented-control').value`);
    results.push({ attempt, ok: after === 120, value, before });
    console.log(`DIAG ${after === 120 ? 'OK' : 'MISS'} ${JSON.stringify({ attempt, value, before })}`);
    if (after !== 120 || attempt === 0) console.log(`DIAGLOG ${JSON.stringify(log)}`);
  }
  console.log(`DIAG SUMMARY ${results.filter((r) => !r.ok).length} missed of ${results.length}`);
});
