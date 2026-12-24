// For a measurement, never merged (measure-press.mjs copies it into each version, as a test). The same three presses as
// an author makes them: with the wheel and the mouse, a moment to look, one press, let go after 80 ms.
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { takeBlock } from '../test-support/grip.mjs';
import { openProduct } from '../test-support/heading-anchor-page.mjs';
import { lookTab } from '../test-support/look-tab.mjs';
import { write } from '../test-support/press-recorder.mjs';
import { startDevServer } from './dev.mjs';
import { startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const LOOK = 250; // ms from when the page has come to rest till the hand presses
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
    await rest();
    await sleep(LOOK);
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
/** How far the page is from showing it between `from` and `end`, in px from the window's top. */
const pageTo = (/** @type {string} */ selector, end = 480, from = 150) => `(() => { const r = ${find(selector)}
  .getBoundingClientRect(), y = r.top + Math.min(r.height, 60) / 2;
  return y < ${from} ? Math.floor(y - ${from}) : y > ${end} ? Math.ceil(y - ${end}) : 0; })()`;

test('p-see', { timeout: 90000 }, async (t) => {
  const page = await openProduct(t, 390, 'light', {}, '#specifications');
  const { press, wheel } = hand(page), at = { x: 195, y: 330 };
  await page.check();
  const down = await wheel(at, pageTo('#proof-surfaces'));
  const up = await wheel(at, pageTo('bp-agility [data-block-id="p-see"]'));
  write({ author: 'p-see', down, up, presses: [await press('bp-agility [data-block-id="p-see"]')] });
});

// Check page keeps the focus, and the wheel goes to a clean result. What moves the page back is in its `jumps`.
test('low window', { timeout: 90000 }, async (t) => {
  const page = await openProduct(t, 800, 'light', { anchor: 'specifications' }, '#specifications');
  const { evaluate, send } = page, { wheel, rest } = hand(page);
  await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 320, deviceScaleFactor: 1, mobile: false });
  await rest();
  const said = await page.check(), focus = `document.activeElement?.closest('#check, [id]')?.id`;
  const had = await evaluate(focus);
  const down = await wheel({ x: 400, y: 160 }, pageTo('#proof-state', 240, 100));
  await rest();
  write({ author: 'low window', said, had, has: await evaluate(focus), down, presses: [],
    row: await evaluate(`document.querySelector('.top').getBoundingClientRect().height`),
    state: await evaluate(`document.querySelector('#proof-state').textContent`), y: await evaluate('scrollY') });
});

test('image names', { timeout: 90000 }, async (t) => {
  /** @type {any[]} */ const blocks = [{ id: 'photo-0', type: 'figure', label: 'Trail sign', alt: 'Painted arrow',
    caption: 'North fork', wide: [1, 6, 6, 20], compact: [1, 1, 6, 9] }];
  const tab = await lookTab(t, blocks);
  const { evaluate, view, open } = tab, { press } = hand(tab);
  await view(390, 'dark');
  await open('/', `${find('bp-agility')}?.readOnly === false`, 'dark');
  const item = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]', presses = [];
  const terminal = async () => {
    const there = await evaluate(`${find(item)}.checkVisibility()`);
    if (!there) presses.push(await press('#more ui-popover-trigger button'));
    presses.push(await press(item));
    return until(() => evaluate(`${find('[data-slot=agility-surface-bar] ui-segmented-control')}.value === 'tui'`),
      'Terminal', 3000).then(() => true, () => false);
  };
  const first = await terminal();
  const show = '#tui-preview [data-slot=agility-surface-differences] li ui-button [data-slot=button]';
  await until(() => evaluate(`!!${find(show)}?.checkVisibility()`), 'the list');
  await evaluate(`${find(show)}.scrollIntoView({ block: 'center' })`);
  presses.push(await press(show));
  await until(() => evaluate(`document.activeElement === ${find('[data-block-id=photo-0]')}`), 'the picture', 3000)
    .catch(() => {});
  write({ author: 'image names', first, again: await terminal(), presses });
});

test('Apply', { timeout: 90000 }, async (t) => {
  const port = await freePort(), server = await startDevServer(0);
  /** @type {any} */ let tab, pid;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate } = tab, { press, wheel } = hand(tab);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 790, deviceScaleFactor: 1, mobile: false });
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
  // The mouse is over the panel, and turns its wheel till Apply is whole in it.
  const [x, y] = await evaluate(`(() => { const r = document.querySelector('.inspector').getBoundingClientRect();
    return [r.left + r.width / 2, Math.min(innerHeight - 10, r.top + r.height / 2)]; })()`);
  const down = await wheel({ x, y }, `(() => { const a = ${find(button)}.getBoundingClientRect(),
    p = document.querySelector('.inspector').getBoundingClientRect(), end = Math.min(innerHeight, p.bottom);
    return a.bottom > end ? Math.ceil(a.bottom - end) : a.top < p.top ? Math.floor(a.top - p.top) : 0; })()`);
  presses.push(await press(button));
  await sleep(300);
  write({ author: 'Apply', down, presses, words: await evaluate(`${find(link)}.textContent`),
    focused: await evaluate(`document.activeElement === ${find(link)}`) });
});
