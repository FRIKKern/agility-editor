// M4 PERF-1. The published-page budget (README at 5a428a39, docs/COVERAGE.md Y5) is zero script and
// CLS <= 0.02. Keep the additional LCP and document budgets from #236, now on the actual reader URLs.
// Prediction: both pages meet all four budgets at every width. Delaying HTML by 1250 ms breaks LCP.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openPage } from '../judge/browser/cdp.mjs';
import { startDevServer } from './dev.mjs';
import { barkuiBaseCss } from './lib/barkui-serve.mjs';
import { findChrome, freePort, startTestChrome } from './lib/chrome.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

const blocks = ['h1', 'p1', 'img', 'a1'];
const views = [
  { width: 375, height: 812, scheme: 'light' },
  { width: 390, height: 844, scheme: 'dark' },
  { width: 1280, height: 800, scheme: 'light' },
];

// CLS is the largest session sum, excluding recent input. A 1 s gap or a 5 s window starts a new session.
function cls(entries) {
  let start = 0, last = 0, sum = 0, largest = 0;
  for (const { startTime, value, hadRecentInput } of entries) {
    if (hadRecentInput) continue;
    if (!sum || startTime - last >= 1000 || startTime - start >= 5000) {
      sum = 0;
      start = startTime;
    }
    sum += value;
    last = startTime;
    largest = Math.max(largest, sum);
  }
  return largest;
}

test('PERF-1 counts the worst layout shift window, even after an input or a quiet gap', () => {
  const shift = (startTime, value, hadRecentInput = false) => ({ startTime, value, hadRecentInput });
  equal(cls([shift(110, 0.02), shift(300, 1, true), shift(1110, 0.01), shift(1200, 0.02)]), 0.03);
  equal(cls(Array.from({ length: 8 }, (_, i) => shift(100 + i * 900, 1))), 6);
});

// Evaluated by DevTools. Buffered observers include the first paint and shifts before load. Keep watching
// through image decode, font readiness and one more second, then drain any pending entries.
/** @param {Window & typeof globalThis} browser */
async function observe(browser) {
  const { document, innerWidth, innerHeight, PerformanceObserver, performance } = browser;
  const watch = (type) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) throw new Error('Missing observer: ' + type);
    const entries = [];
    const observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
    observer.observe({ type, buffered: true });
    return () => {
      entries.push(...observer.takeRecords());
      observer.disconnect();
      return entries;
    };
  };
  const shifts = watch('layout-shift');
  const paints = watch('largest-contentful-paint');
  await Promise.all([document.fonts.ready, ...Array.from(document.images, (img) => img.decode())]);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  /** @typedef {{ responseStatus: number }} Status */
  /** @typedef {PerformanceNavigationTiming & Status} Navigation */
  const [nav] = /** @type {Navigation[]} */ (performance.getEntriesByType('navigation'));
  /** @typedef {PerformanceResourceTiming & Status} Resource */
  const resources = /** @type {Resource[]} */ (performance.getEntriesByType('resource'));
  const drawn = Array.from(document.querySelectorAll('[data-live] [data-block]')).filter((el) => {
    const box = el.getBoundingClientRect();
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.width > 0 && box.height > 0;
  });
  return {
    url: nav.name, status: nav.responseStatus, bytes: nav.decodedBodySize, load: nav.loadEventEnd,
    width: innerWidth, height: innerHeight, dark: browser.matchMedia('(prefers-color-scheme: dark)').matches,
    overflow: document.documentElement.scrollWidth - innerWidth,
    blocks: drawn.map((el) => el.getAttribute('data-block')),
    images: Array.from(document.images, (img) => img.currentSrc),
    sheets: Array.from(document.styleSheets, (sheet) => sheet.href).filter(Boolean),
    scripts: document.querySelectorAll('script, link[as="script"], link[rel="modulepreload"]').length,
    handlers: Array.from(document.querySelectorAll('*')).some((el) =>
      el.getAttributeNames().some((name) => name.startsWith('on'))),
    scriptRequests: resources.filter((r) => r.initiatorType === 'script' || /\.m?js($|\?)/.test(r.name)).length,
    failed: resources.filter((r) => r.responseStatus !== 200).map((r) => r.name),
    lcp: paints().at(-1)?.startTime,
    shifts: shifts().map(({ startTime, value, hadRecentInput }) => ({ startTime, value, hadRecentInput })),
  };
}

async function measure(port, url, { width, height, scheme }) {
  const page = await openPage(port);
  try {
    await page.send('Network.enable');
    await page.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await page.send('Page.bringToFront');
    equal((await page.send('Page.navigate', { url })).errorText, undefined);
    const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
    for (let i = 0; i < 400; i++) {
      if (await page.evaluate(ready).catch(() => false)) return await page.evaluate(`(${observe})(window)`);
      await pause(50);
    }
    throw new Error('The reader did not load');
  } finally {
    await page.close();
  }
}

test('M4 PERF-1 on the live reader and the site home page', { timeout: 180000 }, async (t) => {
  ok(findChrome(), 'PERF-1 requires Chrome');
  ok(views.length > 0 && blocks.length > 0 && barkuiBaseCss.length > 0, 'nonempty corpus');
  const server = await startDevServer(0);
  t.after(() => server.close());
  const port = await freePort();
  ok(await startTestChrome(t, port), 'Chrome started');
  let measured = 0;
  for (const path of ['/live', '/site/']) {
    const url = new URL(path, server.url).href;
    const response = await fetch(url);
    equal(response.status, 200);
    equal(response.headers.get('content-security-policy'), "script-src 'none'");
    const bytes = (await response.arrayBuffer()).byteLength;
    const expected = path === '/live' ? blocks : ['site-name', ...blocks, 'site-note'];
    for (const view of views) {
      const { width, height, scheme } = view;
      const label = `${path} ${width}x${height} ${scheme}`;
      const m = await measure(port, url, view);
      const score = cls(m.shifts);
      t.diagnostic(`${label}: ${m.bytes} B, ${m.scripts} scripts, CLS ${score}, LCP ${m.lcp} ms, load ${m.load} ms`);
      equal(m.url, url);
      equal(m.status, 200);
      deepEqual([m.width, m.height, m.dark], [width, height, scheme === 'dark']);
      deepEqual(m.blocks, expected, label);
      deepEqual(m.images, [new URL(START_IMAGE, url).href]);
      for (const sheet of barkuiBaseCss) ok(m.sheets.includes(new URL(sheet, url).href), sheet);
      deepEqual(m.failed, [], 'all resources loaded');
      equal(m.overflow, 0);
      equal(m.bytes, bytes);
      ok(bytes > 0 && bytes <= 16384, `${label}: ${bytes} document bytes`);
      equal(m.scripts, 0);
      equal(m.handlers, false);
      equal(m.scriptRequests, 0);
      ok(Number.isFinite(score) && score <= 0.02, `${label}: CLS ${score} exceeds 0.02`);
      ok(m.load > 0, 'load event measured');
      ok(m.lcp > 0 && m.lcp < 1000, `${label}: LCP ${m.lcp} ms, expected 0 < LCP < 1000 ms`);
      measured++;
    }
  }
  equal(measured, 6, 'all six navigations measured');
});
