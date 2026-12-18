import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { openPage } from '../../judge/browser/cdp.mjs';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { resolvePlaces, tokenVar } from '../../src/canvas/grid.js';
import { createM1Page } from '../../src/model/m1-page.js';

const viewports = [
  { frame: 'wide', width: 1280, height: 800 },
  { frame: 'compact', width: 375, height: 812 },
];

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escape = (value) => String(value).replace(/[&<>"]/g, (char) => entities[char]);

/** @param {import('../../src/model/types.js').Block} block */
function renderBlock(block) {
  const id = `id="${escape(block.id)}"`;
  switch (block.type) {
    case 'heading':
      return `<h${block.level} ${id}>${escape(block.heading)}</h${block.level}>`;
    case 'paragraph':
      return `<p ${id}>${escape(block.text)}</p>`;
    case 'figure':
      assert.match(String(block.src), /^data:image\//);
      return `<figure ${id}>
  <svg role="img" aria-label="${escape(block.alt)}" viewBox="0 0 48 32" width="48" height="32">
    <image href="${escape(block.src)}" width="48" height="32"/>
  </svg>
  <figcaption>${escape(block.caption)}</figcaption>
</figure>`;
    case 'action':
      return `<a ${id} href="${escape(block.href)}">${escape(block.label)}</a>`;
    default: assert.fail(`unsupported block: ${block.type}`);
  }
}

/** @param {ReturnType<typeof createM1Page>} section */
function compilePage(section) {
  const { blocks, id, layout: { frames, grid } } = section;
  const frameCss = (frame) => {
    const places = resolvePlaces(section, frame);
    return [
      `section { grid-template-columns: repeat(${frames[frame].cols}, minmax(0, 1fr)); }`,
      ...blocks.map(({ id }, i) => `section > :nth-child(${i + 1}) { grid-area: ${places[id].area.join(' / ')}; }`),
    ].join('\n');
  };
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>M1 page</title>
<link rel="icon" href="data:,">
<style>
  :root { --agility-row-m: 3rem; --agility-gap-m: 1rem; }
  body { margin: 0; font: 1rem/1.5 system-ui, sans-serif; }
  section {
    display: grid;
    grid-auto-rows: minmax(${tokenVar(grid.row, 'row-m')}, auto);
    gap: ${tokenVar(grid.gap, 'gap-m')};
    padding: var(--agility-gap-m);
  }
  section > * { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  svg { display: block; width: 100%; height: auto; }
  a { place-self: start; }
  ${frameCss('compact')}
  @media (min-width: 768px) {
    ${frameCss('wide')}
  }
</style>
<main><section id="${escape(id)}">
${blocks.map(renderBlock).join('\n')}
</section></main>
</html>`;
}

/** @param {import('node:child_process').ChildProcess} child @param {NodeJS.Signals} signal */
function signalChrome(child, signal) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
    if (child.exitCode !== null || child.signalCode !== null) return;
    try { process.kill(child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
}

async function chromePort(profile, exited) {
  for (let i = 0; i < 200; i++) {
    const status = await Promise.race([exited, delay(100, null)]);
    assert.equal(status, null, 'Chrome exited during startup');
    try {
      const port = parseInt(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8'), 10);
      if (port > 0 && port <= 65535) return port;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  assert.fail('no Chrome DevTools port');
}

async function withChrome(run) {
  const chrome = findChrome();
  assert.ok(chrome, 'set CHROME to a Chrome or Chromium binary');
  const profile = mkdtempSync('/tmp/agility-perf-');
  try {
    const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
      '--disable-background-networking', '--disable-features=MacAppCodeSignClone', '--no-first-run', 'about:blank'],
    { detached: true, stdio: 'ignore', env: { ...process.env, TMPDIR: '/tmp/' } });
    const exited = once(child, 'close').then(([code, signal]) => signal ?? String(code), (error) => error.message);
    try {
      await run(await chromePort(profile, exited));
    } finally {
      signalChrome(child, 'SIGTERM');
      await Promise.race([exited, delay(2000, null, { ref: false })]);
      signalChrome(child, 'SIGKILL');
      assert.notEqual(await Promise.race([exited, delay(2000, null, { ref: false })]), null);
    }
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

// openPage handles commands. This socket receives events.
async function monitorPage(page, port) {
  const { targetInfo } = await page.send('Target.getTargetInfo');
  const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetInfo.targetId}`);
  const errors = [], failures = [], requests = [];
  let enabled = 0;
  const signal = AbortSignal.timeout(5000);
  try {
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      ws.onerror = () => reject(new Error('Chrome event stream failed'));
      ws.onopen = () => ['Runtime', 'Log', 'Network'].forEach((domain, i) => {
        ws.send(JSON.stringify({ id: i + 1, method: `${domain}.enable` }));
      });
      ws.onmessage = ({ data }) => {
        const { id, error, method, params } = JSON.parse(data);
        if (id) {
          if (error) reject(new Error(error.message));
          else if (++enabled === 3) resolve(undefined);
        } else if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails);
        else if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type)) {
          errors.push(params.args);
        } else if (method === 'Log.entryAdded' && params.entry.level === 'error') errors.push(params.entry);
        else if (method === 'Network.requestWillBeSent') requests.push(params.request.url);
        else if (method === 'Network.loadingFailed') failures.push(params);
        else if (method === 'Network.responseReceived' && params.response.status >= 400) failures.push(params.response);
      };
    });
    return { ws, errors, failures, requests };
  } catch (error) {
    ws.close();
    throw error;
  }
}

/** @param {Window & typeof globalThis} browser */
function observePage(browser) {
  const { document: doc, PerformanceObserver, performance } = browser;
  let cls = 0, lcp = null;
  const countShifts = (entries) => {
    for (const entry of entries) if (!entry.hadRecentInput) cls += entry.value;
  };
  const shifts = new PerformanceObserver((list) => countShifts(list.getEntries()));
  shifts.observe({ entryTypes: ['layout-shift'] });
  let firstPaint;
  const painted = new Promise((resolve) => { firstPaint = resolve; });
  const paints = new PerformanceObserver((list) => {
    lcp = list.getEntries().at(-1).startTime;
    firstPaint();
  });
  paints.observe({ type: 'largest-contentful-paint', buffered: true });

  Reflect.set(browser, 'readPerfProof', async () => {
    // Load includes the SVG image.
    if (doc.readyState !== 'complete') await new Promise((resolve) => browser.addEventListener('load', resolve));
    await doc.fonts.ready;
    await Promise.race([painted, new Promise((resolve) => setTimeout(resolve, 1500))]);
    const nextFrame = () => new Promise((resolve) => browser.requestAnimationFrame(resolve));
    await nextFrame();
    await nextFrame();
    await new Promise((resolve) => setTimeout(resolve, 0));
    countShifts(shifts.takeRecords());
    lcp = paints.takeRecords().at(-1)?.startTime ?? lcp;
    shifts.disconnect();
    paints.disconnect();
    const [nav] = /** @type {PerformanceNavigationTiming[]} */ (performance.getEntriesByType('navigation'));
    const section = doc.querySelector('main > section');
    const style = (el) => browser.getComputedStyle(el);
    return {
      cls, lcp, domContentLoaded: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, bytes: nav.decodedBodySize,
      width: browser.innerWidth, height: browser.innerHeight, scrollWidth: doc.documentElement.scrollWidth,
      columns: style(section).gridTemplateColumns.split(' ').length,
      blocks: Array.from(section.children, (el) => [el.id, style(el).gridArea]),
      clipped: Array.from(section.children).filter((el) => (
        el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight
      )).map((el) => el.id),
      scripts: doc.scripts.length,
    };
  });
}

async function measure(port, url, { width, height }) {
  const page = await openPage(port, { timeoutMs: 10000 });
  try {
    const { ws, errors, failures, requests } = await monitorPage(page, port);
    try {
      const { product } = await page.send('Browser.getVersion');
      await page.send('Page.enable');
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${observePage})(window)` });
      const { errorText } = await page.send('Page.navigate', { url });
      assert.equal(errorText, undefined);
      const metrics = await page.evaluate('window.readPerfProof()');
      assert.equal(ws.readyState, WebSocket.OPEN);
      return { metrics, product, errors, failures, requests };
    } finally {
      ws.close();
    }
  } finally {
    await page.close();
  }
}

test('PERF-1 on the live M1 page in headless Chrome', async (t) => {
  const section = createM1Page();
  const body = Buffer.from(compilePage(section));
  assert.ok(body.length > 0 && body.length <= 16384, `HTML and CSS: ${body.length} bytes`);
  const server = createServer((req, res) => {
    if (req.url !== '/') return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    }).end(body);
  });
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/`;
    await withChrome(async (port) => {
      for (const viewport of viewports) {
        const { frame, width, height } = viewport;
        await t.test(`${frame} ${width}x${height}`, async (t) => {
          const { metrics: m, product, errors, failures, requests } = await measure(port, url, viewport);
          const overflow = Math.max(0, m.scrollWidth - m.width);
          t.diagnostic(JSON.stringify({ chrome: product, bytes: m.bytes, cls: m.cls, lcpMs: m.lcp,
            domContentLoadedMs: m.domContentLoaded, loadMs: m.load, scrollWidth: m.scrollWidth, overflow,
            errors: errors.length, failedRequests: failures.length }));
          assert.deepEqual(errors, [], 'console or page errors');
          assert.deepEqual(failures, [], 'failed requests');
          assert.deepEqual(requests.filter((r) => !r.startsWith('data:')), [url]);
          assert.equal(m.bytes, body.length);
          assert.equal(m.scripts, 0);
          assert.equal(m.cls, 0);
          assert.ok(m.lcp > 0 && m.lcp < 1000, `LCP: ${m.lcp} ms`);
          assert.ok(m.domContentLoaded > 0 && m.load >= m.domContentLoaded);
          assert.deepEqual([m.width, m.height], [width, height]);
          assert.equal(overflow, 0);
          assert.deepEqual(m.clipped, []);
          assert.equal(m.columns, section.layout.frames[frame].cols);
          const places = resolvePlaces(section, frame);
          assert.deepEqual(m.blocks, section.blocks.map(({ id }) => [id, places[id].area.join(' / ')]));
        });
      }
    });
  } finally {
    await server[Symbol.asyncDispose]();
  }
});
