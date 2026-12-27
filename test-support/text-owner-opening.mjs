// What a page of the text-owner cases waits for while it opens. One that never opens says which step it stood on:
// what the browser asked for and never got, what was lost on the way and how, and what the server has of the same.
import assert from 'node:assert/strict';
import { EDITOR, until } from './dev-editor-tab.mjs';
import { some } from './text-owner-front.mjs';

const pathOf = (/** @type {string} */ url) => { try { return new URL(url).pathname; } catch { return url; } };

/** Keeps the books on what one page asks for, from the browser's own messages. @param {string} frame the main one */
export function books(frame) {
  /** @type {Map<string, { path: string, began: boolean }>} */ let open = new Map();
  let came = 0, last = performance.now();
  /** @type {string[]} */ let lost = [];
  /** @type {string[]} */ let threw = [];
  return {
    /** @param {{ method?: string, params?: any }} message */
    note({ method, params }) {
      if (method === 'Network.requestWillBeSent') {
        // A new page begins with its own document.
        if (params.type === 'Document' && params.frameId === frame && !params.redirectResponse) {
          open = new Map();
          came = 0;
          lost = [];
          threw = [];
        }
        open.set(params.requestId, { path: pathOf(params.request.url), began: false });
      } else if (method === 'Runtime.exceptionThrown') {
        const { exception, text } = params.exceptionDetails;
        threw.push(String(exception?.description ?? text).split('\n')[0]);
      } else {
        const one = open.get(params?.requestId);
        if (!one) return;
        if (method === 'Network.responseReceived') one.began = true;
        else if (method === 'Network.loadingFinished') came++;
        else if (method === 'Network.loadingFailed') lost.push(`${one.path} ${params.errorText}`);
        else return;
        if (method !== 'Network.responseReceived') open.delete(params.requestId);
      }
      last = performance.now();
    },
    /** In one line, as the red case shows only the first. */
    words() {
      const waits = [...open.values()], pick = (/** @type {boolean} */ began) =>
        some(waits.filter((one) => one.began === began).map(({ path }) => path));
      return [`${came} files came, the last news ${((performance.now() - last) / 1000).toFixed(1)} s ago`,
        lost.length && `lost: ${some(lost)}`, pick(false) && `no answer: ${pick(false)}`,
        pick(true) && `half an answer: ${pick(true)}`, threw.length && `threw: ${some(threw)}`]
        .filter(Boolean).join('; ');
    },
  };
}

/** @param {number} port of the Chrome @param {{ send: Function, evaluate: Function }} tab
 * @param {{ missing: () => string }} server @param {string} at @param {string} said where the page speaks */
export function opening(port, { send, evaluate }, server, at, said) {
  /** @type {WebSocket | undefined} */ let ws;
  /** @type {ReturnType<typeof books> | undefined} */ let kept;
  const shows = () => evaluate(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')
    && ${at === 'page' || `document.querySelector('${said}').dataset.state === 'ready'`}`).catch(() => false);
  /** What the page itself says, or that it doesn't answer. */
  const looks = () => evaluate(`[document.querySelector('${said}')?.textContent || 'says nothing', document.readyState,
    document.visibilityState, ${EDITOR} ? 'an editor' : 'no editor'].join(', ')`)
    .catch((/** @type {Error} */ error) => `the window does not answer (${error.message})`);
  return {
    /** Listens on a socket of its own, before the page is asked for. */
    async follow() {
      const { targetInfo: { targetId } } = await send('Target.getTargetInfo');
      const socket = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetId}`), notes = books(targetId);
      ws = socket;
      kept = notes;
      await new Promise((done, fail) => {
        socket.onopen = () => ['Network.enable', 'Runtime.enable'].forEach((method, i) =>
          socket.send(JSON.stringify({ id: i + 1, method })));
        socket.onmessage = ({ data }) => {
          const message = JSON.parse(String(data));
          if (message.id === 2) done(undefined);
          else if (message.method) notes.note(message);
        };
        socket.onerror = socket.onclose = () => fail(new Error(`no second DevTools socket on ${port}`));
      });
    },
    ready: () => until(shows, 'the page', 30000).catch(async () => assert.fail(
      `the page does not open: ${await looks()}. Browser: ${kept?.words()}. Server: ${server.missing()}`)),
    stop() { ws?.close(); },
  };
}
