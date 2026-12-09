// The starting page's image shows on every Tier 1 surface (ADR 0008): Web and /live load it from the dev server, Email
// shows its alt text until "Load images" and the image after (the sandboxed frame fetches nothing before), and a wide
// Terminal draws it as half-block art above its caption while a narrow one keeps `[figure: alt]`. An image saved
// inside the page still reads as its description in Email, and the Differences list says why.
import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { inMailFrame } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { START_IMAGE, startImage } from './lib/start-page.mjs';

const ALT = 'A triangle centered on a plain background.';
const SURFACE = (value) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
const CAPTURES = process.env.AGILITY_START_IMAGE_CAPTURES;
const DESCRIBED = 'Figure — Image shown as its description: an email cannot carry an image saved inside the page. '
  + 'Give the image a web address to show it.';
const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, matches, what = 'value') {
  const end = Date.now() + 15000;
  for (;;) {
    const actual = await read().catch(() => undefined);
    if (matches(actual)) return actual;
    if (Date.now() >= end) fail(`Unexpected ${what}: ${JSON.stringify(actual)}`);
    await setTimeout(50);
  }
}

test('the starting image shows on Web, /live, Email after Load images and a wide Terminal',
  { timeout: 120000, skip: !findChrome() }, async (t) => {
    // Every request for the image, as the server saw it. The editor page asks from its own origin; the email frame's
    // opaque origin makes its requests cross-site.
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
    const image = await fetch(new URL(START_IMAGE, server.url));
    equal(image.headers.get('content-type'), 'image/png');
    deepEqual(Buffer.from(await image.arrayBuffer()), startImage().body, 'the server ships the model\'s own bytes');
    if (CAPTURES) await mkdir(CAPTURES, { recursive: true });
    asked.length = 0;

    pid = await startChrome(port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    await send('Page.enable');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    const size = (width) => send('Emulation.setDeviceMetricsOverride',
      { width, height: 1400, deviceScaleFactor: 1, mobile: false });
    const open = async (path, ready) => {
      const url = new URL(path, server.url).href;
      equal((await send('Page.navigate', { url })).errorText, undefined);
      await until(() => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
        && (${ready})`), Boolean, `${path} ready`);
    };
    const capture = async (name, selector) => {
      if (!CAPTURES) return;
      const rect = await evaluate(`(async () => { const node = ${query(selector)};
        node.scrollIntoView({ block: 'start' });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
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
    // A click waits two frames after scrolling, so a stale frame never takes it; the button reports its new state.
    const press = async (scope, words) => {
      const before = await evaluate(`(async () => {
        const button = [...document.querySelectorAll('${scope} [data-slot=button]')]
          .find((node) => node.textContent.trim() === ${JSON.stringify(words)});
        button.id = 'pressed';
        button.scrollIntoView({ block: 'center' });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return button.getAttribute('aria-pressed');
      })()`);
      await click('#pressed');
      await until(() => evaluate(`document.getElementById('pressed').getAttribute('aria-pressed')`),
        (state) => state !== before, `${words} pressed`);
      await evaluate(`document.getElementById('pressed').removeAttribute('id')`);
    };
    const loaded = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
      .map((img) => [img.getAttribute('src'), img.complete && img.naturalWidth])`;

    // Web: the canvas loads the served image from the editor's own origin.
    await size(1280);
    await open('/', `document.querySelector('bp-agility')?.readOnly === false`);
    await until(() => evaluate(loaded('[data-block-id=img] img')), (v) => v?.[0]?.[1] === 48, 'canvas image');
    deepEqual(await evaluate(loaded('[data-block-id=img] img')), [[START_IMAGE, 48]]);
    await capture('web-1280', 'bp-agility');

    // Email, images off: the frame shows the alt text and asks the server for nothing.
    await choose('email');
    const frameImage = `[...document.images].map((img) => [img.getAttribute('src'), img.alt, img.naturalWidth])`;
    await until(() => inMailFrame(port, frameImage), (v) => v?.length === 1, 'email image');
    await setTimeout(500);
    deepEqual(await inMailFrame(port, frameImage), [[START_IMAGE, ALT, 0]]);
    deepEqual(await evaluate(`(() => { const frame = ${query('#mail-preview iframe')};
      return [frame.getAttribute('sandbox'), /img-src 'none'/.test(frame.getAttribute('srcdoc'))]; })()`), ['', true]);
    ok(asked.length > 0, 'the canvas asked for the image');
    deepEqual(asked.filter((site) => site !== 'same-origin'), [], 'the email frame made no request before Load images');
    await capture('email-1280-images-off', '#mail-preview');

    // Images on: the frame fetches the image and draws it.
    await press('#mail-preview', 'Load images');
    await until(() => inMailFrame(port, frameImage), (v) => v?.[0]?.[2] === 48, 'loaded email image');
    deepEqual(asked.filter((site) => site !== 'same-origin'), ['cross-site'], 'one request, once allowed');
    await capture('email-1280-images-on', '#mail-preview');

    // Mobile email at 375 px, images still on, then off again.
    await size(375);
    await click('#mail-preview ui-segmented-control-item[value=mobile]');
    await until(() => inMailFrame(port, `[innerWidth, document.images[0]?.naturalWidth]`),
      (v) => v?.[0] === 375 && v[1] === 48, 'mobile email image');
    await capture('email-375-images-on', '#mail-preview');
    await press('#mail-preview', 'Load images');
    await until(() => inMailFrame(port, frameImage), (v) => v?.[0]?.[2] === 0, 'blocked mobile image');
    await capture('email-375-images-off', '#mail-preview');

    // Terminal: 80 columns keep the stand-in; 120 draw the art above the caption, painted and named for a reader.
    await size(1280);
    await choose('tui');
    const terminal = () => evaluate(`(() => { const pre = ${query('#tui-preview pre')};
      const cells = [...pre.querySelectorAll('span[aria-hidden=true]')];
      return { text: pre.textContent, picture: pre.querySelector('span[role=img]')?.getAttribute('aria-label') ?? null,
        cells: cells.reduce((sum, span) => sum + span.textContent.length, 0),
        painted: cells.every((span) => /linear-gradient/.test(span.style.background)),
        status: ${query('#tui-preview [data-slot=agility-tui-audit]')}.textContent };
    })()`);
    // The Differences list as a reader hears it.
    const reads = async (words) => (await send('Accessibility.getFullAXTree')).nodes
      .filter((node) => !node.ignored && node.role?.value === 'StaticText' && node.name?.value === words).length;
    const narrow = await until(terminal, (v) => v?.text.includes('Welcome'), 'terminal frame');
    match(narrow.text, new RegExp(`\\[figure: ${ALT.replace('.', '\\.')}\\]`));
    deepEqual([narrow.picture, narrow.cells, /▀/u.test(narrow.text)], [null, 0, false]);
    await capture('terminal-80', '#tui-preview');
    const widest = '#tui-preview ui-segmented-control-item[value="120"]';
    await evaluate(`${query(widest)}.scrollIntoView({ block: 'center' })`);
    await click(widest);
    const wide = await until(terminal, (v) => v?.cells > 0, 'terminal art');
    deepEqual({ picture: wide.picture, cells: wide.cells, painted: wide.painted },
      { picture: ALT, cells: 24 * 8, painted: true });
    await until(() => reads('Figure — Drawn as block art, coarser than on Web.'), (count) => count === 1, 'art row');
    ok(!wide.text.includes('[figure: '), 'the art takes the stand-in\'s place');
    match(wide.text, /▀{24} +│\n│ {3}A study in simple shapes\./u, 'the caption sits under the art');
    match(wide.status, /Terminal layout looks good\./);
    await evaluate(`${query('#tui-preview pre')}.style.maxBlockSize = 'none'`);
    await capture('terminal-120', '#tui-preview');

    // /live serves the same image to its readers.
    await open('/live', 'true');
    const live = loaded('img[data-block=img], [data-block=img] img');
    await until(() => evaluate(live), (v) => v?.[0]?.[1] === 48, 'live image');
    await capture('live-1280', 'main');
    await size(375);
    await capture('live-375', 'main');

    // An author's image saved inside the page: Email reads it as its description and says why; Terminal draws it.
    const url = new URL('/api/draft', server.url);
    const draft = await (await fetch(url)).json();
    const saved = `data:image/png;base64,${startImage().body.toString('base64')}`;
    draft.section.blocks.find(({ id }) => id === 'img').src = saved;
    equal((await fetch(url, { method: 'PUT', body: JSON.stringify(draft) })).status, 200);
    await size(1280);
    await open('/', `document.querySelector('bp-agility')?.readOnly === false`);
    await choose('email');
    await until(() => reads(DESCRIBED), (count) => count > 0, 'why Email describes it');
    await capture('email-1280-saved-image', '#mail-preview');
    await choose('tui');
    await evaluate(`${query(widest)}.scrollIntoView({ block: 'center' })`);
    await click(widest);
    equal((await until(terminal, (v) => v?.cells > 0, 'saved-image art')).cells, 24 * 8);
  });
