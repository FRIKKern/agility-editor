// For the server-gone drafts: the app's own start page behind a small proxy that can go away and come back on the same
// address, an author with a mouse and keys, and a diary of what the page says.
import { ok } from 'node:assert/strict';
import { createServer, request as forward } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort, openTab } from '../../src/element/chrome-harness.mjs';
import { createNewPage } from '../../src/model/new-page.js';
import { EDITOR, until } from '../../test-support/dev-editor-tab.mjs';
import { startDevServer } from '../dev.mjs';
import { startTestChrome } from './chrome.mjs';
import { keyboard } from './keyboard-journey.mjs';

/** How the server is gone. refused: nobody listens there. hang: a request is taken and never answered; when the
 * server is back the old connections break (`drop`), go on (`resume`) or stay silent (`dead`). 502: something between
 * says that nobody is behind it. @typedef {'refused' | 'drop' | 'resume' | 'dead' | '502'} Kind */

/** A proxy with the same origin the whole time. @param {string} behind */
async function proxy(behind) {
  const to = new URL(behind), sockets = new Set(), held = new Set(), streams = new Set();
  let port = 0, /** @type {Kind | ''} */ gone = '', swallow = false, saves = 0;
  const pass = (/** @type {any} */ req, /** @type {any} */ res, /** @type {Buffer} */ body) => {
    const headers = { ...req.headers, host: to.host };
    if (headers.origin) headers.origin = to.origin;
    const next = forward(new URL(req.url, to), { method: req.method, headers }, (answer) => {
      if (req.method === 'PUT' && swallow) {
        // Stored, but the author's page never hears of it.
        swallow = false;
        answer.resume();
        return void req.socket.destroy();
      }
      res.writeHead(answer.statusCode, { ...answer.headers, connection: 'close' });
      if (/\/events/.test(req.url)) {
        const one = { req, dead: false };
        streams.add(one);
        res.on('close', () => { streams.delete(one); next.destroy(); });
        res.flushHeaders();
        /** @type {Buffer[]} */ const late = [];
        Object.assign(one, { go: () => { for (const part of late.splice(0)) res.write(part); } });
        answer.on('data', (part) => { if (one.dead || gone) late.push(part); else res.write(part); });
      } else answer.pipe(res);
    });
    next.on('error', () => req.socket.destroy());
    next.end(body);
  };
  const make = () => {
    const server = createServer(async (req, res) => {
      res.shouldKeepAlive = false; // Chrome sends again by itself on a connection it has used before.
      const parts = [];
      try { for await (const part of req) parts.push(part); } catch { return; }
      const body = Buffer.concat(parts);
      if (req.method === 'PUT') saves++;
      if (gone === '502') { res.writeHead(502, { 'content-type': 'text/html' }); return void res.end('<h1>502</h1>'); }
      if (gone) return void held.add({ req, go: () => pass(req, res, body) });
      pass(req, res, body);
    });
    server.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    return server;
  };
  let server = make();
  const listen = () => new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => { port = /** @type {any} */ (server.address()).port; done(true); });
  });
  await listen();
  return {
    url: `http://127.0.0.1:${port}/`, get saves() { return saves; },
    /** The answer to the next save is lost, after it was stored. */ loseAnswer() { swallow = true; },
    get answerLost() { return !swallow; },
    async leave(/** @type {Kind} */ kind) {
      gone = kind;
      if (kind === 'refused') server.close();
      if (kind === 'refused' || kind === '502') for (const socket of sockets) socket.destroy();
    },
    async back() {
      const kind = gone;
      gone = '';
      if (kind === 'refused') { server = make(); await listen(); }
      if (kind === 'drop') for (const socket of sockets) socket.destroy();
      if (kind === 'dead') for (const one of streams) one.dead = true;
      if (kind === 'resume') { for (const one of streams) one.go(); for (const one of held) one.go(); }
      held.clear();
    },
    close() { for (const socket of sockets) socket.destroy(); server.close(); },
  };
}

const SAYS = `document.querySelector('[data-slot=agility-said-line]')?.innerText.replace(/\\s+/g, ' ').trim() ?? ''`;
const DIARY = `(() => { let was; window.diary = []; setInterval(() => { const now = ${SAYS};
  if (now !== was) window.diary.push([Date.now(), was = now]); }, 50); })()`;
const TEXTS = `[...document.querySelectorAll('bp-agility [data-block-id] :is(h1, p)')]
  .map((el) => (el.querySelector('textarea')?.value ?? el.innerText).trim())`;

/** @param {import('node:test').TestContext} t */
export async function lonelyAuthor(t, { watched = true, through = true } = {}) {
  ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const agent = { name: 'helper', token: 'test-only' }, port = await freePort();
  const dev = await startDevServer(0, undefined, undefined, watched ? agent : undefined,
    createNewPage), server = await proxy(dev.url);
  t.after(async () => { server.close(); await dev.close(); });
  ok(await startTestChrome(t, port, { mouse: true }), 'the test owns Chrome');
  const tab = await openTab(port), { send, evaluate } = tab, { press } = keyboard(send);
  t.after(() => tab.close());
  const wait = (/** @type {string} */ what, ms = 15000) => until(() => evaluate(what).catch(() => false), what, ms);
  const draft = () => fetch(new URL('/api/draft', dev.url)).then((res) => res.json());
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const opened = `document.readyState === 'complete' && ${EDITOR}?.readOnly === false`;
  const open = async () => {
    const { errorText } = await send('Page.navigate', { url: through ? server.url : dev.url });
    await wait(opened, 20000).catch(async (error) => {
      const saw = await evaluate(`({ at: location.href, state: document.readyState, locked: ${EDITOR}?.readOnly,
        attributes: ${EDITOR}?.getAttributeNames(), defined: !!customElements.get('bp-agility'),
        error: document.querySelector('#draft-error')?.textContent, body: document.body?.innerText.slice(0, 300),
        waits: performance.getEntriesByType('resource').filter((one) => !one.responseEnd).map((one) => one.name),
        last: performance.getEntriesByType('resource').slice(-4).map((one) => [one.name, one.responseStatus]),
        count: performance.getEntriesByType('resource').length })`).catch(String);
      console.log(`GONE NOT OPEN ${errorText} ${JSON.stringify(saw)}`);
      throw error;
    });
    await evaluate(DIARY);
  };
  await open();
  // Every "Leave page?" that Chrome itself shows. openTab says yes to it.
  /** @type {string[]} */ const asked = [];
  const { targetInfo } = await send('Target.getTargetInfo');
  const ear = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetInfo.targetId}`);
  await new Promise((done, fail) => { ear.onopen = done; ear.onerror = fail; });
  ear.onmessage = ({ data }) => {
    const { method, params } = JSON.parse(String(data));
    if (method === 'Page.javascriptDialogOpening') asked.push(params.type);
  };
  ear.send(JSON.stringify({ id: 1, method: 'Page.enable' }));
  t.after(() => ear.close());

  const type = async (/** @type {string} */ words, gap = 40) => {
    for (const letter of words) { await press(letter); await sleep(gap); }
  };
  /** One press by mouse, and the hand goes on. @param {string} find */
  const hand = async (find) => {
    const spot = await evaluate(`(() => { const at = ${find}; at.scrollIntoView({ block: 'nearest' });
      const r = at.getBoundingClientRect(); return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2,
        on: at.contains(document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2)) }; })()`);
    ok(spot.on, `can be pressed: ${find}`);
    const { x, y } = spot, left = /** @type {const} */ ({ x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...left });
    await sleep(120);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...left });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 12, y });
    await sleep(120);
  };
  /** Presses a text's words, and goes to its end. @param {'h1' | 'p1'} id */
  const into = async (id) => {
    await hand(`document.querySelector('[data-block-id=${id}] :is(h1, p)')`);
    await wait(`document.activeElement?.matches('[data-block-id=${id}] [data-slot=agility-text]')`);
    await press('End');
  };
  const same = async () => JSON.stringify((await draft()).section)
    === await evaluate(`JSON.stringify(${EDITOR}.section)`);
  /** Whether the server gets what the page has, and after how long. */
  const stored = async (/** @type {number} */ ms) => {
    for (const start = Date.now(); Date.now() - start < ms; await sleep(100))
      if (await same() && !await evaluate(`!!document.querySelector('[data-slot=agility-text]')`))
        return Date.now() - start;
    return null;
  };
  const show = async (/** @type {string} */ name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    for (let at = 0, n = 0; at < data.length; at += 4000, n++)
      console.log(`SHOT ${name} ${String(n).padStart(4, '0')} ${data.slice(at, at + 4000)}`);
  };
  return { ...tab, press, type, hand, into, open, opened, wait, draft, server, stored, same, show, asked,
    texts: () => evaluate(TEXTS), says: () => evaluate(SAYS), diary: () => evaluate('window.diary'),
    warns: () => evaluate(`!dispatchEvent(new Event('beforeunload', { cancelable: true }))`),
    kept: async () => (await draft()).section.blocks.map((/** @type {any} */ b) => b.heading ?? b.text),
    /** The buttons in the place where the page speaks. */
    offers: () => evaluate(`[...document.querySelectorAll('[data-slot=agility-said-line] button')]
      .filter((b) => b.checkVisibility()).map((b) => b.textContent.trim())`),
    /** An agent changes the paragraph on the server itself. */
    async helper(/** @type {string} */ text) {
      const { rev } = await draft();
      const res = await fetch(new URL('/v1/data/doc/verification/page/drafts.m1-page/ops', dev.url), { method: 'POST',
        headers: { authorization: `Bearer ${agent.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ op: { op: 'patch-block', id: 'p1', patch: { text } }, ifRev: rev }) });
      ok(res.ok, 'the server takes the step of the agent');
    } };
}
/** @typedef {Awaited<ReturnType<typeof lonelyAuthor>>} Lonely */

export const TITLE = 'Harbour', TEXT = 'We row out.';
/** The page as it is before the server goes: a title and a text, both stored. @param {Lonely} a */
export async function begin(a) {
  await a.wait(`document.activeElement?.matches('[data-block-id=h1] textarea')`);
  await a.type(TITLE);
  await a.press('Enter');
  await a.wait(`document.activeElement?.matches('[data-block-id=p1] textarea')`);
  await a.type(TEXT);
  await a.press('Escape');
  ok(await a.stored(15000) !== null, 'the first words are stored');
}

/** Says how one question went, and keeps what is red. @param {string} name */
export function answers(name) {
  /** @type {string[]} */ const red = [];
  return { red, say(/** @type {string} */ what, /** @type {boolean} */ good, /** @type {unknown} */ saw) {
    if (!good) red.push(what);
    console.log(`GONE ${good ? 'GREEN' : 'RED'} [${name}] ${what} ${JSON.stringify(saw)}`);
  } };
}
