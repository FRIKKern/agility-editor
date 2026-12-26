// Never merged: the typing part of measure-in-sight.mjs, which says what it is for.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const LETTERS = 51;

// Counts frames as judge/browser/m1-feel.mjs does, from a key to the frame that has its letter.
const TYPED = `(section => {
  const editor = document.createElement('bp-agility');
  editor.section = section;
  document.querySelector('#mount').append(editor);
  const box = () => document.querySelector('[data-slot="agility-text"]');
  let frame = 0, last, interval, next;
  const gaps = [];
  (function tick(stamp) {
    if (last && gaps.length < 9 && gaps.push(stamp - last) === 9) interval = gaps.sort((a, b) => a - b)[4];
    frame += interval ? Math.max(1, Math.round((stamp - last) / interval)) : 1;
    last = stamp;
    if (next?.from !== undefined && box()?.value.length > next.was) {
      next.done(frame - next.from - 1);
      next = null;
    }
    requestAnimationFrame(tick);
  })();
  addEventListener('keydown', () => { if (next) next.from = frame; }, true);
  window.typed = { arm() { typed.sample = new Promise((done) => { next = { done, was: box().value.length }; }); } };
})`;

/** How many frames late each of 51 letters is drawn. @param {(file: string) => Promise<any>} from a copy's files
 * @param {number} port */
export async function typing(from, port) {
  const { startChrome, stopOwnedChrome } = await from('scripts/lib/chrome.mjs');
  const { openTab, startServer } = await from('src/element/chrome-harness.mjs');
  const { createM1Page } = await from('src/model/m1-page.js'), pid = await startChrome(port);
  let server, tab;
  try {
    server = await startServer();
    tab = await openTab(port);
    const { send, evaluate, click } = tab, open = `!!document.querySelector('[data-slot="agility-text"]')`;
    const key = async (name, code, number, text) => {
      const each = { key: name, code, windowsVirtualKeyCode: number };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...each, text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...each });
    };
    await send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await send('Page.navigate', { url: server.url });
    await evaluate(`Promise.all([customElements.whenDefined('bp-agility'), customElements.whenDefined('ui-button')])
      .then(() => 1)`);
    await evaluate(`${TYPED}(${JSON.stringify(createM1Page())})`);
    await evaluate('document.fonts.ready.then(() => 1)');
    await click('[data-block-id="h1"]');
    if (!await evaluate(open)) await key('Enter', 'Enter', 13, '\r');
    for (let i = 0; i < 60 && !await evaluate(open); i++) await sleep(50);
    assert.ok(await evaluate(open), 'the text opens');
    await sleep(500);
    const late = [];
    for (let i = 0; i < LETTERS; i++) {
      await evaluate('typed.arm()');
      await key('a', 'KeyA', 65, 'a');
      late.push(await evaluate('typed.sample'));
    }
    return late;
  } finally {
    await tab?.close();
    await server?.close();
    await stopOwnedChrome(port, pid);
  }
}
