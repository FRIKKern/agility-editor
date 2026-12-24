// For a measurement, never merged (measure-press.mjs copies it into each version, as a test). An author has the link,
// and the panel has grown (test-support/press-grow.mjs). They scroll the page up, evenly, as with two fingers, so that
// the panel gives back its room and its fields move down. They look at the label as it has begun to move, press where
// it was when they looked, while the page still scrolls, and type.
// AUTHOR_HAND: `calm` looks for 250 ms before the hand goes; `quick` goes at once. The hand needs 80 ms for both.
// AUTHOR_PACE: px the page scrolls each 16 ms.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { grow, OVER } from '../test-support/press-grow.mjs';
import { write } from '../test-support/press-recorder.mjs';
import { startDevServer } from './dev.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const LOOK = 250, TICK = 16, MOST = 2500; // ms
const HAND = process.env.AUTHOR_HAND ?? 'calm', PACE = Number(process.env.AUTHOR_PACE);
const HEIGHT = Number(process.env.APPLY_HEIGHT), WORD = 'Zqxjk'; // no two of its letters stand together on the page
const LABEL = '.inspector [name=label]', LINK = 'bp-agility [data-slot=agility-block][data-block-id="a1"]';

/** @param {any} tab */
function hand({ send, evaluate }) {
  const mouse = (/** @type {string} */ type, /** @type {object} */ more) =>
    send('Input.dispatchMouseEvent', { type, ...more });
  /** The label as it is drawn, once it stands elsewhere than at `top`, or after a second.
   * @param {number} [top] */
  const seen = (top) => evaluate(`new Promise((done) => { const end = performance.now() + 1000;
    const look = () => requestAnimationFrame(() => setTimeout(() => {
      const now = { y: scrollY, ...window.pressLook('${LABEL}') };
      const moved = Math.abs(now.box.split(',')[1] - ${top ?? 0}) >= 1;
      if (${top === undefined} || moved || performance.now() > end) done(now); else look(); }));
    look(); })`);
  /** Scrolls on by itself until it is told to stop. */
  const scroll = () => {
    const began = performance.now();
    /** @type {Promise<any>[]} */ const sent = [];
    const timer = setInterval(() => {
      if (performance.now() - began > MOST) return clearInterval(timer);
      sent.push(mouse('mouseWheel', { ...OVER, deltaX: 0, deltaY: -PACE }).catch(() => {}));
    }, TICK);
    return async () => { clearInterval(timer); await Promise.all(sent); };
  };
  /** @param {{ x: number, y: number }} at @param {() => void} stop */
  const press = async (at, stop) => {
    await mouse('mouseMoved', { x: at.x - 3, y: at.y });
    await sleep(40);
    await mouse('mouseMoved', at);
    await sleep(40);
    const down = mouse('mousePressed', { ...at, button: 'left', clickCount: 1 });
    stop();
    await down;
    await sleep(80);
    await mouse('mouseReleased', { ...at, button: 'left', clickCount: 1 });
  };
  const type = async () => {
    for (const key of WORD) {
      const code = `Key${key.toUpperCase()}`, windowsVirtualKeyCode = key.toUpperCase().charCodeAt(0);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text: key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
      await sleep(40);
    }
  };
  return { seen, scroll, press, type };
}

test('Scroll', { timeout: 75000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0);
  /** @type {any} */ let tab, pid;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab, { seen, scroll, press, type } = hand(tab);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: server.url });
  await until(() => evaluate(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly
    === false && !!customElements.get('ui-select')
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editor');
  await grow(tab, LINK);
  const start = await seen(), had = await evaluate(`window.pressWords('${WORD}')`);
  await evaluate('window.pressWatch()');
  const stop = scroll();
  const aimed = await seen(Number(start.box.split(',')[1]));
  if (HAND === 'calm') await sleep(LOOK);
  const [left, top, width, height] = aimed.box.split(',').map(Number);
  const at = { x: left + width / 2, y: top + height / 2 };
  /** @type {Promise<void> | undefined} */ let stopped;
  await press(at, () => { stopped = stop(); });
  await stopped;
  // What was pressed has time to open, as it has before an author begins to type.
  await sleep(250);
  await type();
  await sleep(300);
  write({ author: 'Scroll', hand: HAND, pace: PACE, start, aimed, at, had,
    words: await evaluate(`window.pressWords('${WORD}')`) });
});
