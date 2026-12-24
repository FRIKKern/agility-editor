// For the server-gone drafts: the app's own start page behind a small proxy that can go away and come back on the same
// address, an author with a mouse and keys, and a diary of what the page says.
import { ok } from 'node:assert/strict';
import { connect, createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort, openTab } from '../../src/element/chrome-harness.mjs';
import { createNewPage } from '../../src/model/new-page.js';
import { EDITOR, keyboard, until } from '../../test-support/dev-editor-tab.mjs';
import { startDevServer } from '../dev.mjs';
import { startTestChrome } from './chrome.mjs';

/** How the server is gone. refused: nobody listens there. hang: a request is taken and never answered; when the
 * server is back the old connections break (`drop`), go on (`resume`) or stay silent (`dead`). 502: something between
 * says that nobody is behind it. @typedef {'refused' | 'drop' | 'resume' | 'dead' | '502'} Kind */

const BAD = 'HTTP/1.1 502 Bad Gateway\r\ncontent-type: text/html\r\ncontent-length: 12\r\nconnection: close\r\n\r\n'
  + '<h1>502</h1>';
/** Pipes bytes, so while the server is there it is as without it. Only the port in what the browser says of its origin
 * is changed, or the server would refuse a save as another site's. @param {string} behind */
export async function pipe(behind) {
  const { port: to } = new URL(behind);
  /** @typedef {{ near: import('node:net').Socket, far: import('node:net').Socket, wait: (() => void)[],
   *   dead: boolean, cut: string }} Line */
  /** @type {Set<Line>} */ const lines = new Set();
  let port = '', /** @type {Kind | ''} */ gone = '', lose = '', saves = 0;
  const make = () => createServer((near) => {
    const far = connect(Number(to), '127.0.0.1');
    /** @type {Line} */ const line = { near, far, wait: [], dead: false, cut: '' };
    lines.add(line);
    const pass = (/** @type {() => void} */ go) => { if (gone || line.dead) line.wait.push(go); else go(); };
    near.on('data', (part) => {
      const text = part.toString('latin1');
      if (text.startsWith('PUT ')) {
        saves++;
        if (lose) [line.cut, lose] = [lose, ''];
      }
      if (gone === '502') return void near.end(BAD);
      const said = text.replaceAll(`http://127.0.0.1:${port}`, `http://127.0.0.1:${to}`);
      pass(() => far.write(Buffer.from(said, 'latin1')));
    });
    far.on('data', (part) => {
      if (line.cut === 'silent') return void near.destroy();
      // The answer begins, and breaks off: what a browser makes of that is always the same.
      if (line.cut) return void near.end(part.subarray(0, part.indexOf('\r\n\r\n') + 6), () => near.destroy());
      pass(() => near.write(part));
    });
    const over = () => { lines.delete(line); near.destroy(); far.destroy(); };
    for (const end of [near, far]) end.on('error', () => {});
    near.on('close', over);
    far.on('close', () => pass(over));
  });
  let server = make();
  const listen = () => new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(Number(port), '127.0.0.1', () => {
      port = String(/** @type {any} */ (server.address()).port);
      done(true);
    });
  });
  await listen();
  ok(port.length === to.length, 'the two ports are as long');
  const drop = () => { for (const { near } of lines) near.destroy(); };
  return {
    url: `http://127.0.0.1:${port}/`, get saves() { return saves; },
    /** The next save is stored, and its answer lost. `silent`: before a word of it, and then a browser may send the
     * same again by itself. @param {'begun' | 'silent'} how */
    loseAnswer(how) { lose = how; },
    get answerLost() { return !lose; },
    async leave(/** @type {Kind} */ kind) {
      gone = kind;
      if (kind === 'refused') server.close();
      if (kind === 'refused' || kind === '502') drop();
    },
    async back() {
      const kind = gone;
      gone = '';
      if (kind === 'refused') { server = make(); await listen(); }
      if (kind === 'drop') drop();
      if (kind === 'dead') for (const line of lines) line.dead = true;
      if (kind === 'resume') for (const { wait } of lines) for (const go of wait.splice(0)) go();
    },
    close() { drop(); server.close(); },
  };
}

const SAYS = `document.querySelector('[data-slot=agility-said-line]')?.innerText.replace(/\\s+/g, ' ').trim() ?? ''`;
const DIARY = `(() => { let was; window.diary = []; setInterval(() => { const now = ${SAYS};
  if (now !== was) window.diary.push([Date.now(), was = now]); }, 50); })()`;
const TEXTS = `[...document.querySelectorAll('bp-agility [data-block-id] :is(h1, p)')]
  .map((el) => (el.querySelector('textarea')?.value ?? el.innerText).trim())`;

/** @param {import('node:test').TestContext} t */
export async function lonelyAuthor(t) {
  ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const agent = { name: 'helper', token: 'test-only' }, port = await freePort();
  const dev = await startDevServer(0, undefined, undefined, agent, createNewPage), server = await pipe(dev.url);
  t.after(async () => { server.close(); await dev.close(); });
  ok(await startTestChrome(t, port, { mouse: true }), 'the test owns Chrome');
  const tab = await openTab(port), { send, evaluate } = tab, { press } = keyboard(tab);
  t.after(() => tab.close());
  const wait = (/** @type {string} */ what, ms = 15000) => until(() => evaluate(what).catch(() => false), what, ms);
  const draft = () => fetch(new URL('/api/draft', dev.url)).then((res) => res.json());
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const opened = `document.readyState === 'complete' && ${EDITOR}?.readOnly === false`;
  const open = async () => {
    const { errorText } = await send('Page.navigate', { url: server.url });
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
    ok(await evaluate('document.activeElement.selectionStart === document.activeElement.value.length'), 'at the end');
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
