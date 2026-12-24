// What the first page round (scripts/dev-first-page-round.test.mjs) does by hand and sees: its own page and window, a
// press as a hand makes it, a made-up picture, what goes wrong in the page, and pictures of it in the log.
import { ok } from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { freePort, openTab } from '../../src/element/chrome-harness.mjs';
import { createNewPage } from '../../src/model/new-page.js';
import { EDITOR, until } from '../../test-support/dev-editor-tab.mjs';
import { startDevServer } from '../dev.mjs';
import { startTestChrome } from './chrome.mjs';

export const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
export const FIGURE = `${EDITOR}.section.blocks.find((b) => b.type === 'figure')`;
export const PICTURE = `document.querySelector('bp-agility [data-block-id="' + ${FIGURE}?.id + '"]')`;

/** A made-up picture: a sky, a sea and a sun, as a PNG file. */
export function picture(width = 640, height = 400) {
  const chunk = (/** @type {string} */ type, /** @type {Buffer} */ data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13), rows = Buffer.alloc((width * 3 + 1) * height);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sun = (x - 420) ** 2 + (y - 170) ** 2 < 3600;
    rows.set(sun ? [250, 210, 90] : y < 240 ? [240, 170, 140] : [40, 90, 130], y * (width * 3 + 1) + 1 + x * 3);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** What is drawn: every block's words, with those of an open box in their place, and whether the picture is seen. */
export const DRAWN = `(() => {
  const of = (el) => el ? (el.querySelector('textarea')?.value ?? el.innerText).trim() : null;
  const img = ${PICTURE}?.querySelector('img');
  return { title: of(${q('[data-block-id=h1] :is(h1, h2)')}), text: of(${q('[data-block-id=p1] p')}),
    caption: of(${PICTURE}?.querySelector('figcaption')), picture: !!img?.naturalWidth,
    width: Math.round(img?.getBoundingClientRect().width ?? 0) }; })()`;

/** Listens beside the test, on a line of its own: what goes wrong in the page, and a file picker that opens.
 * @param {string} browser the tab's DevTools address */
async function listener(browser) {
  const ws = new WebSocket(browser), wrong = /** @type {string[]} */ ([]);
  /** @type {((node: number) => void)[]} */ const waiting = [];
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });
  ws.onmessage = ({ data }) => {
    const { method, params } = JSON.parse(String(data));
    if (method === 'Runtime.exceptionThrown') {
      const { exception, text } = params.exceptionDetails;
      wrong.push(`thrown: ${exception?.description ?? text}`);
    }
    if (method === 'Runtime.consoleAPICalled' && /^(error|assert)$/.test(params.type))
      wrong.push(`console: ${params.args.map((/** @type {any} */ a) => a.value ?? a.description).join(' ')}`);
    if (method === 'Log.entryAdded' && params.entry.level === 'error')
      wrong.push(`log: ${params.entry.text} ${params.entry.url ?? ''}`);
    if (method === 'Page.fileChooserOpened') waiting.shift()?.(params.backendNodeId);
  };
  let id = 0;
  for (const [method, params] of /** @type {const} */ ([['Runtime.enable', {}], ['Log.enable', {}], ['Page.enable', {}],
    ['Page.setInterceptFileChooserDialog', { enabled: true }]]))
    ws.send(JSON.stringify({ id: ++id, method, params }));
  await sleep(300);
  return { wrong, close: () => ws.close(),
    picker: () => Promise.race([new Promise((/** @type {(node: number) => void} */ done) => waiting.push(done)),
      sleep(8000).then(() => { throw new Error('no file picker opens'); })]) };
}

/** The app as `npm run dev` gives it to an author, in a window with a mouse.
 * @param {import('node:test').TestContext} t */
export async function startPageTab(t) {
  const server = await startDevServer(0, undefined, undefined, undefined, createNewPage), port = await freePort();
  t.after(() => server.close());
  ok(await startTestChrome(t, port, { mouse: true }), 'the test owns Chrome');
  const tab = await openTab(port), { evaluate, send } = tab;
  t.after(() => tab.close());
  const draft = () => fetch(new URL('/api/draft', server.url)).then((res) => res.json());
  const wait = (/** @type {string} */ what) => until(() => evaluate(what).catch(() => false), what, 15000);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const target = (await send('Target.getTargetInfo')).targetInfo.targetId;
  const ear = await listener(`ws://127.0.0.1:${port}/devtools/page/${target}`);
  t.after(() => ear.close());
  /** Prints the window, or the whole page, as a picture, in lines the log can hold. @param {string} name */
  const show = async (name, whole = false) => {
    if (whole) await evaluate('scrollTo({ top: 0, behavior: "instant" })');
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
    const height = whole ? await evaluate('Math.min(2400, document.documentElement.scrollHeight)') : 900;
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 72, captureBeyondViewport: whole,
      ...(whole && { clip: { x: 0, y: 0, width: 1440, height, scale: 1 } }) });
    for (let at = 0, n = 0; at < data.length; at += 4000, n++)
      console.log(`SHOT ${name} ${String(n).padStart(4, '0')} ${data.slice(at, at + 4000)}`);
  };
  /** Presses once, as a hand does, on what the author sees there. `find` gives a part of the page, or a place in it.
   * @param {string} find */
  const hand = async (find) => {
    const where = `(() => { const at = ${find}; if (!at) return null; if (!at.getBoundingClientRect) return at;
      for (const block of ['nearest', 'center']) {
        at.scrollIntoView({ block, behavior: 'instant' });
        const r = at.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (at.checkVisibility() && at.contains(document.elementFromPoint(x, y))) return { x, y };
      }
      return null; })()`;
    let spot = null, was = '';
    for (const end = Date.now() + 10000; ; await sleep(60)) {
      spot = await evaluate(where);
      if (spot && JSON.stringify(spot) === was) break;
      was = JSON.stringify(spot);
      ok(Date.now() < end, `can't be pressed: ${find}`);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...spot });
    const left = { ...spot, button: 'left', clickCount: 1 };
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...left, buttons: 1 });
    await sleep(120);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...spot, button: 'left', clickCount: 1 });
    await sleep(120);
    // The hand goes on. The panel comes up only then (src/chrome/press-rest.js).
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.x + 12, y: spot.y });
  };
  return { ...tab, server, draft, wait, ear, show, hand };
}
