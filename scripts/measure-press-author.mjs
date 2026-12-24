// For a measurement, never merged (measure-press.mjs copies it into each version, as a test). An author takes the link,
// scrolls the page up with the wheel, so that the panel gives back its room, and presses the label right away.
// AUTHOR_HAND: `calm` looks for a moment first; `quick` goes there from the first drawn frame with the page at its top;
// `rushed` goes while the page may still be on its way. From aim to press all three take some 80 ms.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { takeBlock } from '../test-support/grip.mjs';
import { write } from '../test-support/press-recorder.mjs';
import { startDevServer } from './dev.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const LOOK = 250; // ms a calm hand looks
const HAND = process.env.AUTHOR_HAND ?? 'calm', HEIGHT = Number(process.env.APPLY_HEIGHT);
const find = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

const LABEL = '.inspector [name=label]';

/** @param {any} tab */
function hand({ send, evaluate }) {
  const mouse = (/** @type {string} */ type, /** @type {object} */ more) =>
    send('Input.dispatchMouseEvent', { type, ...more });
  /** Where the field stands on the screen, read once a frame is drawn: an eye sees nothing sooner.
   * @param {boolean} still first waits till the page is at its top */
  const seen = (still) => evaluate(`new Promise((done) => { const end = performance.now() + 3000;
    const look = () => { if (${still} && scrollY > 0 && performance.now() < end) return requestAnimationFrame(look);
      setTimeout(() => done({ y: scrollY, ...window.pressLook('${LABEL}') })); };
    requestAnimationFrame(look); })`);
  /** Over the page, up to its top and past it: four notches, or one long flick. @param {{ x: number, y: number }} at */
  const wheel = async (at) => {
    await mouse('mouseMoved', at);
    for (const deltaY of HAND === 'rushed' ? [-480] : [-120, -120, -120, -120]) {
      await mouse('mouseWheel', { ...at, deltaX: 0, deltaY });
      await sleep(16);
    }
  };
  /** @param {{ box: string }} aimed */
  const pressAt = async ({ box }) => {
    const [left, top, width, height] = box.split(',').map(Number), at = { x: left + width / 2, y: top + height / 2 };
    await mouse('mouseMoved', { x: at.x - 3, y: at.y });
    await sleep(40);
    await mouse('mouseMoved', at);
    await sleep(40);
    const pressed = await evaluate(`window.pressLook('${LABEL}')`);
    await mouse('mousePressed', { ...at, button: 'left', clickCount: 1 });
    await sleep(80);
    await mouse('mouseReleased', { ...at, button: 'left', clickCount: 1 });
    await sleep(100);
    return { at, pressed };
  };
  return { seen, wheel, pressAt };
}

test('Scroll', { timeout: 90000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0);
  /** @type {any} */ let tab, pid;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab, { seen, wheel, pressAt } = hand(tab);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: server.url });
  await until(() => evaluate(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly
    === false && !!customElements.get('ui-select')
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editor');
  const link = 'bp-agility [data-slot=agility-block][data-block-id="a1"]';
  await takeBlock(tab, link);
  // The page has scrolled the link clear of the panel, and the panel has taken the room.
  await until(() => evaluate(`scrollY > 0 && ${find('.inspector')}.hasAttribute('data-open')`), 'the panel');
  await sleep(300);
  const start = await seen(false);
  await wheel({ x: 187, y: 150 });
  if (HAND === 'calm') await sleep(LOOK);
  const aimed = await seen(HAND !== 'rushed');
  const press = await pressAt(aimed);
  await send('Input.insertText', { text: 'Typed' });
  await sleep(100);
  write({ author: 'Scroll', hand: HAND, start, aimed, ...press, field: await evaluate(`${find(LABEL)}?.value`) });
});
