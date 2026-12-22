// A visit to another tab or another window of the same Chrome, to copy something there: the page under test is really
// left and come back to, with the browser's own events, and the clipboard is the browser's own.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

/** @typedef {{ html?: string, text: string }} Clip */

/** Opens the tab or window, copies `clip` there, closes it, and brings the page back to the front.
 * @param {{ port: number, send: (method: string, params?: object) => Promise<any> }} page
 * @param {string} url something of the same server @param {Clip} clip @param {'tab' | 'window'} [where] */
export async function copyElsewhere({ port, send }, url, clip, where = 'tab') {
  const { targetId } = await send('Target.createTarget', { url, newWindow: where === 'window' });
  const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetId}`);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error('no other tab')); });
  let seq = 0;
  const there = (/** @type {string} */ method, params = {}) => /** @type {Promise<any>} */ (new Promise((done) => {
    const id = ++seq;
    const heard = (/** @type {MessageEvent} */ m) => {
      const msg = JSON.parse(String(m.data));
      if (msg.id !== id) return;
      ws.removeEventListener('message', heard);
      done(msg.result);
    };
    ws.addEventListener('message', heard);
    ws.send(JSON.stringify({ id, method, params }));
  }));
  await there('Page.bringToFront');
  await sleep(600);
  const { result } = await there('Runtime.evaluate', { userGesture: true, returnByValue: true, expression: `(() => {
    const clip = ${JSON.stringify(clip)};
    document.addEventListener('copy', (ev) => { ev.preventDefault();
      if (clip.html) ev.clipboardData.setData('text/html', clip.html);
      ev.clipboardData.setData('text/plain', clip.text); }, { once: true });
    return document.execCommand('copy'); })()` });
  assert.equal(result.value, true, 'the other page could copy');
  ws.close();
  await send('Target.closeTarget', { targetId });
  await send('Page.bringToFront');
}

/** Ctrl+V, with whatever the browser's clipboard holds.
 * @param {(key: string, modifiers: number) => Promise<void>} press */
export async function pasteKey(press) {
  await press('v', 2);
  await sleep(400);
}
