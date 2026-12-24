// The author works in a panel under the canvas, and the page is saved after each step (docs/TEXT-OWNER.md). What
// they work in stays under the pointer. A step draws the canvas anew, so its picture is asked for again: here the
// answer is held back until the test lets go, and the author presses meanwhile, where the button was before the step.
import { createServer } from 'node:http';
import { until } from './dev-editor-tab.mjs';
import { field, layout } from './details.mjs';
import { blocks, CTRL } from './text-owner-author.mjs';
import { both } from './text-owner-saving.mjs';

const PRESSES = 120, BUTTON = `document.querySelector('ui-button[aria-label="Lead paragraph"] [data-slot=button]')`;
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">'
  + '<rect width="800" height="800"/></svg>';
const FRAMES = 'new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done(true))); })';
/** Until the step just taken is saved. The app waits a moment before it saves, unless its Save is pressed. */
const SAVED = `new Promise((done) => {
  const editor = document.querySelector('bp-agility'), save = document.querySelector('#save');
  const status = document.querySelector('#status'), end = performance.now() + 6000;
  save?.click();
  const look = () => {
    if (save ? status.dataset.state === 'saved' : !editor.readOnly) return done(true);
    if (performance.now() > end) return done(false);
    requestAnimationFrame(look);
  };
  look();
})`;

/** A picture whose size nobody stored, on a host that lets no browser keep it. */
async function pictures() {
  let held = false, asked = 0;
  /** @type {(() => void)[]} */ let waiting = [];
  const server = createServer((_, res) => {
    const answer = () => {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
      res.end(PICTURE);
    };
    if (!held) return answer();
    asked++;
    waiting.push(answer);
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    src: `http://127.0.0.1:${port}/picture.svg`, get asked() { return asked; },
    hold() { held = true; asked = 0; },
    letGo() {
      held = false;
      for (const answer of waiting) answer();
      waiting = [];
    },
    close() { server.closeAllConnections(); server.close(); },
  };
}

const [h1, p1, p2] = blocks();
export const PANEL = [...both('Layout numbers that are typed when another block is chosen', async (a) => {
  await a.choose('p1');
  await layout(a);
  await field(a, '[data-slot=agility-place-inspector] input[name=colSpan]');
  await a.press('a', CTRL);
  await a.type('9');
  await a.choose('p2');
  await a.rest();
  const [, from, , to] = (await a.server.stored()).layout.frames.wide.places.p1.area;
  return { why: to - from === 9 ? [] : ['the number is gone'], width: to - from };
}), ...both('a press on a panel control right after a save', async (a) => {
  const host = await pictures();
  try {
    await a.send('Emulation.setDeviceMetricsOverride',
      { width: 1800, height: 1200, deviceScaleFactor: 1, mobile: false });
    await a.server.elsewhere((section) => {
      section.blocks.find((/** @type {any} */ { id }) => id === 'photo').src = host.src;
    });
    await a.reload();
    const PHOTO = `[...document.images].find((img) => img.src === '${host.src}')`;
    const shown = () => until(() => a.evaluate(`${PHOTO}?.naturalWidth > 0`), 'the picture');
    await shown();
    await a.choose('p1');
    await a.rest(300);
    await a.evaluate(`window.seen = 0; addEventListener('pointerdown', ({ target }) => {
      if (window.landed !== null) return; // Not one of the presses that are counted.
      window.seen++;
      window.landed = ${BUTTON}?.contains(target) ? '' : (target?.outerHTML ?? 'the page').split('>')[0].slice(0, 80);
    }, true)`);
    await a.send('Network.enable');
    /** Now and then the browser loads a picture again when the canvas is drawn anew. Now it does: turning its cache
     * off drops the pictures it keeps. */
    const forget = async () => {
      for (const cacheDisabled of [false, true]) await a.send('Network.setCacheDisabled', { cacheDisabled });
    };
    const place = () => a.evaluate(`(() => { const r = ${BUTTON}.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const isLead = `${BUTTON}?.getAttribute('aria-pressed')`;
    let presses = 0, idle = 0;
    /** Presses there, and says what was hit instead of the button. */
    const press = async (/** @type {{ x: number, y: number }} */ at) => {
      const was = await a.evaluate(`window.landed = null; ${isLead}`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await a.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
      }
      const on = /** @type {string | null} */ (await a.evaluate('window.landed'));
      if (on === null) throw new Error('a press reached nothing');
      presses++;
      if (!on && await a.evaluate(isLead) === was) idle++;
      return on;
    };
    /** The button near the foot of the window, as when an author has scrolled down just far enough. */
    const find = () => a.evaluate(`${BUTTON}.scrollIntoView({ block: 'end' }); scrollBy(0, 60); ${FRAMES}`);
    await find();
    let beside = 0, unsaved = 0, moved = 0, kept = 0;
    /** @type {Record<string, number>} */ const landed = {};
    for (let i = 0; i < PRESSES; i++) {
      await forget();
      host.hold();
      await a.evaluate(`window.photo = ${PHOTO}`);
      const at = await place(), first = await press(at);
      if (first) throw new Error(`the button can't be pressed where it is: ${first}`);
      if (!await a.evaluate(SAVED)) unsaved++;
      await a.evaluate(FRAMES);
      // A page that keeps the picture itself when it draws has nothing to load.
      if (await a.evaluate('window.photo.isConnected && window.photo.naturalWidth > 0')) kept++;
      else await until(async () => host.asked > 0, 'the picture to be asked for again');
      moved = Math.max(moved, Math.round(Math.abs((await place()).y - at.y)));
      const on = await press(at);
      if (on) {
        beside++;
        landed[on] = (landed[on] ?? 0) + 1;
        await a.choose('p1'); // What was pressed instead may have chosen another block.
        await a.evaluate(`${BUTTON}.click()`);
      }
      if (!await a.evaluate(SAVED)) unsaved++;
      host.letGo();
      await shown();
      if (on) await find();
      await a.evaluate(FRAMES);
    }
    // Two for each round: the step, and the press while its picture is on its way.
    if (presses !== PRESSES * 2 || await a.evaluate('window.seen') !== presses) throw new Error('a press is missing');
    const why = [];
    if (beside) why.push('presses land beside the button');
    if (idle) why.push('a press on the button does nothing');
    if (unsaved) why.push('a step is not saved');
    return { why, presses: PRESSES, beside, landed, idle, unsaved, moved, kept };
  } finally { host.close(); }
}, { blocks: [h1, p1, { id: 'photo', type: 'figure', alt: 'A dark square' }, p2] })];
