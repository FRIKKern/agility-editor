// For a measurement, never merged (measure-press.mjs copies it into each version, as a test). The presses of the Apply
// test as an author makes them: with the wheel and the mouse, one press, let go after 80 ms. AUTHOR_HAND is `calm`,
// with a moment to look before each press, or `quick`, which goes straight from the handle to the field.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { takeBlock } from '../test-support/grip.mjs';
import { write } from '../test-support/press-recorder.mjs';
import { startDevServer } from './dev.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const LOOK = 250; // ms from when the page has come to rest till a calm hand presses
const HAND = process.env.AUTHOR_HAND ?? 'calm', HEIGHT = Number(process.env.APPLY_HEIGHT);
const find = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

/** @param {any} tab */
function hand({ send, evaluate }) {
  const mouse = (/** @type {string} */ type, /** @type {object} */ more) =>
    send('Input.dispatchMouseEvent', { type, ...more });
  const rest = async () => {
    for (let same = 0, was = ''; same < 4;) {
      const now = await evaluate(`[scrollY, document.querySelector('.inspector')?.scrollTop].join()`);
      same = now === was ? same + 1 : 0;
      was = now;
      await sleep(30);
    }
  };
  /** One press in the middle of it. Says where it landed. @param {string} selector */
  const press = async (selector) => {
    if (HAND === 'calm') {
      await rest();
      await sleep(LOOK);
    }
    const before = await evaluate(`window.pressLook(${JSON.stringify(selector)})`);
    const [left, top, width, height] = before.box.split(',').map(Number);
    const at = { x: left + width / 2, y: top + height / 2 };
    if (!(width > 0 && height > 0)) return { selector, landed: false, why: 'it is not drawn', before };
    await evaluate(`(() => { const got = window.handGot = {};
      for (const type of ['pointerdown', 'click']) addEventListener(type, ({ target }) => {
        got[type] = !!target.closest?.(${JSON.stringify(selector)}); }, { capture: true, once: true }); })()`);
    await mouse('mouseMoved', { x: at.x - 3, y: at.y });
    await sleep(40);
    await mouse('mouseMoved', at);
    await sleep(40);
    await mouse('mousePressed', { ...at, button: 'left', clickCount: 1 });
    await sleep(80);
    await mouse('mouseReleased', { ...at, button: 'left', clickCount: 1 });
    await sleep(100);
    const got = await evaluate('window.handGot');
    return { selector, landed: !!got.pointerdown, clicked: !!got.click, before };
  };
  /** Turns the wheel with the mouse at x, y till `there` says so. @param {{ x: number, y: number }} at
   * @param {string} there an expression: how many px to go, 0 when it is there @param {number} [most] */
  const wheel = async (at, there, most = 150) => {
    await mouse('mouseMoved', at);
    for (let i = 0; i < most; i++) {
      const left = await evaluate(there);
      if (!left) { await rest(); if (!await evaluate(there)) return true; continue; }
      await mouse('mouseWheel', { ...at, deltaX: 0, deltaY: Math.sign(left) * Math.min(120, Math.abs(left)) });
      await sleep(16);
    }
    return false;
  };
  return { press, rest, wheel, mouse };
}
test('Apply', { timeout: 90000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0);
  /** @type {any} */ let tab, pid;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab, { press, wheel } = hand(tab);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: server.url });
  await until(() => evaluate(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly
    === false && !!customElements.get('ui-select')
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editor');
  const link = 'bp-agility [data-slot=agility-block][data-block-id="a1"]', field = '.inspector [name=label]';
  await takeBlock(tab, link);
  await until(() => evaluate(`!!${find(field)}?.checkVisibility()`), 'the form');
  const presses = [await press(field)];
  await evaluate(`${find(field)}.select()`);
  await send('Input.insertText', { text: 'Back to the top' });
  const button = '.inspector ui-button[aria-label=Apply] [data-slot=button]';
  // The mouse is over the panel, and turns its wheel.
  const [x, y] = await evaluate(`(() => { const r = document.querySelector('.inspector').getBoundingClientRect();
    return [r.left + r.width / 2, Math.min(innerHeight - 10, r.top + r.height / 2)]; })()`);
  // Till the mouse would find Apply at its middle: the panel's own line stands over the last of its form.
  const down = await wheel({ x, y }, `(() => { const node = ${find(button)}, a = node.getBoundingClientRect(),
    top = document.querySelector('.inspector').getBoundingClientRect().top, middle = a.top + a.height / 2;
    return node.contains(document.elementFromPoint(a.left + a.width / 2, middle)) ? 0 : middle < top ? -20 : 20; })()`,
  40);
  presses.push(await press(button));
  await sleep(300);
  write({ author: 'Apply', hand: HAND, down, presses, words: await evaluate(`${find(link)}.textContent`),
    focused: await evaluate(`document.activeElement === ${find(link)}`) });
});
