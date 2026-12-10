// The starting image on Web, /live, Email and Terminal (ADR 0008).
import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { inMailFrame } from '../test-support/mail-frame.mjs';
import { afterPaint, columnWords } from '../test-support/tui-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { START_IMAGE, startImage } from './lib/start-page.mjs';

const ALT = 'A triangle centered on a plain background.';
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const CAPTURES = process.env.AGILITY_START_IMAGE_CAPTURES;
const DESCRIBED = 'Figure — Image shown as its description: an email cannot carry an image saved inside the page. '
  + 'Give the image a web address to show it.';
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

test('the starting image shows on Web, /live, Email after Load images and a wide Terminal',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
    // The sandbox's opaque origin makes its image requests cross-site.
    const asked = [];
    const record = ({ request }) => {
      if (new URL(request.url, 'http://x').pathname === START_IMAGE) asked.push(request.headers['sec-fetch-site']);
    };
    subscribe('http.server.request.start', record);
    const server = await startDevServer(0);
    const port = await freePort();
    let pid, tab;
    t.after(async () => {
      unsubscribe('http.server.request.start', record);
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    for (const method of ['GET', 'HEAD']) {
      const image = await fetch(new URL(START_IMAGE, server.url), { method });
      equal(image.status, 200);
      equal(image.headers.get('content-type'), 'image/png');
      equal(image.headers.get('x-content-type-options'), 'nosniff');
      deepEqual(Buffer.from(await image.arrayBuffer()), method === 'GET' ? startImage().body : Buffer.alloc(0));
    }
    if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
    asked.length = 0;

    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    const nextFrame = 'new Promise((done) => requestAnimationFrame(() => done()))';
    const until = async (read, matches, what = 'value') => {
      let actual;
      for (let frame = 0; frame < 360; frame++) {
        actual = await read().catch(() => undefined);
        if (matches(actual)) return actual;
        await evaluate(nextFrame).catch(() => {});
      }
      fail(`Unexpected ${what}: ${JSON.stringify(actual)}`);
    };
    await send('Page.enable');
    const features = [{ name: 'prefers-color-scheme', value: 'light' }];
    // The width indicator must reach its selected item before a capture.
    if (CAPTURES) features.push({ name: 'prefers-reduced-motion', value: 'reduce' });
    await send('Emulation.setEmulatedMedia', { features });
    const size = (width) => send('Emulation.setDeviceMetricsOverride',
      { width, height: 1400, deviceScaleFactor: 1, mobile: false });
    const open = async (path, ready) => {
      const url = new URL(path, server.url).href;
      equal((await send('Page.navigate', { url })).errorText, undefined);
      await until(() => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
        && (${ready})`), Boolean, `${path} ready`);
    };
    const editor = () => open('/', `document.querySelector('bp-agility')?.readOnly === false`);
    const capture = async (name, selector) => {
      if (!CAPTURES) return;
      const rect = await evaluate(`(async () => { const node = ${query(selector)};
        node.scrollIntoView({ block: 'start' });
        await ${afterPaint};
        const r = node.getBoundingClientRect();
        return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; })()`);
      const clip = { x: Math.max(0, rect.x - 8), y: Math.max(0, rect.y - 8), width: rect.width + 16,
        height: Math.min(rect.height + 16, 2400), scale: 1 };
      const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };
    const choose = async (value) => {
      await evaluate(`${query(SURFACE(value))}.scrollIntoView({ block: 'nearest' })`);
      await click(SURFACE(value));
      await until(() => evaluate(`${query('[data-slot=agility-surface-bar] ui-segmented-control')}.value`),
        (surface) => surface === value);
    };
    // A click waits for paint after scrolling.
    const press = async (scope, words) => {
      const before = await evaluate(`(async () => {
        const button = [...document.querySelectorAll('${scope} [data-slot=button]')]
          .find((node) => node.textContent.trim() === ${JSON.stringify(words)});
        button.id = 'pressed';
        button.scrollIntoView({ block: 'center' });
        await ${afterPaint};
        return button.getAttribute('aria-pressed');
      })()`);
      await click('#pressed');
      await until(() => evaluate(`document.getElementById('pressed').getAttribute('aria-pressed')`),
        (state) => state !== before, `${words} pressed`);
      await evaluate(`document.getElementById('pressed').removeAttribute('id')`);
    };
    const loaded = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
      .map((img) => [img.getAttribute('src'), img.complete && img.naturalWidth])`;

    await size(1280);
    await editor();
    await until(() => evaluate(loaded('[data-block-id=img] img')), (v) => v?.[0]?.[1] === 360, 'canvas image');
    deepEqual(await evaluate(loaded('[data-block-id=img] img')), [[START_IMAGE, 360]]);
    await capture('web-1280', 'bp-agility');

    // Email, images off: the frame shows the alt text and asks the server for nothing.
    await choose('email');
    const frameImage = `[...document.images].map((img) => [img.getAttribute('src'), img.alt, img.naturalWidth])`;
    const settled = 'document.images.length === 1 && [...document.images].every((i) => i.complete)';
    await until(() => inMailFrame(port, settled), Boolean, 'email image settled');
    deepEqual(await inMailFrame(port, frameImage), [[START_IMAGE, ALT, 0]]);
    deepEqual(await evaluate(`(() => { const frame = ${query('#mail-preview iframe')};
      return [frame.getAttribute('sandbox'), /img-src 'none'/.test(frame.getAttribute('srcdoc'))]; })()`), ['', true]);
    ok(asked.length > 0, 'the canvas asked for the image');
    deepEqual(asked.filter((site) => site !== 'same-origin'), [], 'the email frame made no request before Load images');
    await capture('email-1280-images-off', '#mail-preview');

    await press('#mail-preview', 'Load images');
    await until(() => inMailFrame(port, frameImage), (v) => v?.[0]?.[2] === 360, 'loaded email image');
    deepEqual(asked.filter((site) => site !== 'same-origin'), ['cross-site'], 'one request, once allowed');
    await capture('email-1280-images-on', '#mail-preview');

    await size(375);
    await click('#mail-preview ui-segmented-control-item[value=mobile]');
    await until(() => inMailFrame(port, `[innerWidth, document.images[0]?.naturalWidth]`),
      (v) => v?.[0] === 375 && v[1] === 360, 'mobile email image');
    await capture('email-375-images-on', '#mail-preview');
    await press('#mail-preview', 'Load images');
    await until(() => inMailFrame(port, frameImage), (v) => v?.[0]?.[2] === 0, 'blocked mobile image');
    await capture('email-375-images-off', '#mail-preview');

    // Terminal draws art at 120 columns and a stand-in at 80.
    await size(1280);
    await choose('tui');
    const terminal = () => evaluate(`(() => { const pre = ${query('#tui-preview pre')};
      const cells = [...pre.querySelectorAll('span[aria-hidden=true]')];
      return { text: pre.textContent, picture: pre.querySelector('span[role=img]')?.getAttribute('aria-label') ?? null,
        cells: cells.reduce((sum, span) => sum + span.textContent.length, 0),
        painted: cells.every((span) => /linear-gradient/.test(span.style.background)),
        scrolls: pre.scrollWidth > pre.clientWidth,
        status: ${query('#tui-preview [data-slot=agility-tui-audit]')}.textContent };
    })()`);
    // The Differences list as a reader hears it.
    const reads = async (words) => (await send('Accessibility.getFullAXTree')).nodes
      .filter((node) => !node.ignored && node.role?.value === 'StaticText' && node.name?.value === words).length;
    const narrow = await until(terminal, (v) => v?.text.includes('Welcome'), 'terminal frame');
    match(narrow.text, new RegExp(`\\[figure: ${ALT.replace('.', '\\.')}\\]`));
    deepEqual([narrow.picture, narrow.cells, /▀/u.test(narrow.text)], [null, 0, false]);
    await capture('terminal-80', '#tui-preview');
    const widen = async () => {
      const widest = '#tui-preview ui-segmented-control-item[value="120"]';
      await evaluate(`${query(widest)}.scrollIntoView({ block: 'center' })`);
      await click(widest);
    };
    await widen();
    const wide = await until(terminal, (v) => v?.cells > 0, 'terminal art');
    deepEqual({ picture: wide.picture, cells: wide.cells, painted: wide.painted },
      { picture: ALT, cells: 24 * 8, painted: true });
    await until(() => reads('Figure — Drawn as block art, coarser than on Web.'), (count) => count === 1, 'art row');
    ok(!wide.text.includes('[figure: '), 'the art takes the stand-in\'s place');
    match(wide.text, /▀{24} +[│┃]\n[│┃] [^\n]*[│┃]  [│┃] {3}A study in simple shapes\./u, 'caption, right column');
    await until(terminal, (view) => view?.status === 'Keyboard order looks good. ' + (view?.scrolls
      ? 'Scroll sideways to see all 120 columns.' : 'Terminal layout looks good.'), '120-column layout status');
    await evaluate(`${query('#tui-preview pre')}.style.maxBlockSize = 'none'`);
    await capture('terminal-120', '#tui-preview');

    // /live serves the same image to its readers.
    await open('/live', 'true');
    const live = loaded('img[data-block=img], [data-block=img] img');
    await until(() => evaluate(live), (v) => v?.[0]?.[1] === 360, 'live image');
    await capture('live-1280', 'main');
    await size(375);
    await capture('live-375', 'main');

    // An embedded image has an Email description and Terminal art.
    const url = new URL('/api/draft', server.url);
    const saveFigure = async (src) => {
      const draft = await (await fetch(url)).json();
      draft.section.blocks.find(({ id }) => id === 'img').src = src;
      equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
    };
    const saved = `data:image/png;base64,${startImage().body.toString('base64')}`;
    await saveFigure(saved);
    await size(1280);
    await editor();
    await choose('email');
    await until(() => reads(DESCRIBED), (count) => count > 0, 'why Email describes it');
    await capture('email-1280-saved-image', '#mail-preview');
    await choose('tui');
    await widen();
    equal((await until(terminal, (v) => v?.cells > 0, 'saved-image art')).cells, 24 * 8);

    await saveFigure('/media/missing.png');
    await editor();
    await choose('tui');
    await widen();
    const parity = '[data-slot=agility-surface-parity]';
    await until(() => evaluate(`document.querySelector('${parity}:not([aria-busy])')?.textContent`),
      (text) => text?.includes('at 120 columns'), '120-column comparison');
    const missing = await terminal();
    ok(columnWords(missing.text, '[figure: ').includes(`[figure: ${ALT}]`.replace(/\s+/g, '')));
    deepEqual([missing.picture, missing.cells], [null, 0]);
    equal(await reads('Figure — Shown as a text stand-in.'), 1);
    await capture('terminal-120-missing', '#tui-preview');
  });
