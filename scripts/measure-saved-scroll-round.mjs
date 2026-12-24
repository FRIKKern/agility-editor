// For a measurement, never merged. One round of measure-saved-scroll.mjs: the steps of "a picture and a link in a
// paragraph follow the same rule" (dev-address-start.test.mjs) up to its press on Edit paragraph, on a server and a
// page of its own.
import { setTimeout as sleep } from 'node:timers/promises';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { pictureGate, record } from '../test-support/saved-scroll-page.mjs';
import { EDITOR, keyboard, MOD, PAINT, PANEL } from './lib/keyboard-journey.mjs';

const SRC = `${PANEL} [data-block-type=figure] input[name=src]`;
const BUTTON = 'ui-button[aria-label="Edit paragraph"] [data-slot=button]';
const BLOCK = 'bp-agility [data-block-id=p1]', FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]';
const TYPED = 'market.example/shape.png', STORED = `https://${TYPED}`;
const FAILED = 'bp-agility [data-block-id=img] [data-slot=agility-unloaded-image]';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const RECORD = `(${record})(${JSON.stringify(BUTTON)}, ${JSON.stringify(BLOCK)})`;

/** @param {number} port @param {(port: number) => Promise<{ url: string, close: () => Promise<any> }>} start
 * @param {{ order: string }} set the orders are told in measure-saved-scroll.mjs */
export async function measure(port, start, { order }) {
  const server = await start(0), first = order !== 'A' && order !== 'L';
  /** @type {any} */ let tab;
  /** @type {Awaited<ReturnType<typeof pictureGate>> | undefined} */ let picture;
  try {
    tab = await openTab(port, { timeoutMs: 20000 });
    const { send, evaluate } = tab, { press, type } = keyboard(send);
    const look = () => evaluate('window.savedScroll.look()');
    const see = (/** @type {string} */ selector) =>
      evaluate(`${q(selector)}.scrollIntoView({ block: 'center' }); ${PAINT}`);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.navigate', { url: server.url });
    await until(() => evaluate(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
      && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
      .catch(() => false), 'the editable page', 20000);
    if (order === 'P') picture = await pictureGate(port, server.url, 'waits');
    if (order === 'L') picture = await pictureGate(port, server.url, 'loads');

    await evaluate('window.savedScroll.hold = true');
    const rev = await evaluate(`${EDITOR}.rev`);
    await evaluate(`${EDITOR}.focusBlock('img')`);
    await see(SRC);
    await evaluate(`${q(SRC)}.focus()`);
    await press('a', MOD);
    await type(TYPED);
    await press('Enter');
    const src = await evaluate(`${EDITOR}.section.blocks.find((b) => b.id === 'img').src`);
    if (src !== STORED) throw new Error(`the picture's address is ${src}`);
    await until(() => evaluate('window.savedScroll.held > 0'), 'an answer that is held');
    const answer = async () => {
      const held = await evaluate('window.savedScroll.held');
      await evaluate('window.savedScroll.release()');
      // Each save that was sent has its answer, should there be more than one.
      await until(async () => await evaluate(`${EDITOR}.rev`) !== rev && evaluate(`window.savedScroll.log
        .filter(({ what }) => what === 'answer given').length === window.savedScroll.sent`), 'the new rev');
      await evaluate(PAINT);
      return held;
    };

    /** How many answers were held until they were let go. */ let held = 0;
    if (first) held = await answer();
    await evaluate(`${EDITOR}.focusBlock('p1')`);
    const before = await look();
    // As pressInView does it, once.
    await evaluate(`window.savedScroll.note('scroll'); ${q(BUTTON)}.scrollIntoView({ block: 'center' })`);
    await evaluate(PAINT);
    const scrolled = await look(), waited = picture?.held ?? 0;
    if (order === 'P') picture?.fail();
    // Whatever the picture does to the page is done before the answer comes, so the two are told apart.
    await until(() => evaluate(`window.savedScroll.log.some(({ what }) => what.startsWith('picture '))
      || !!${q(FAILED)}`), 'the picture', 5000).catch(() => {});
    await sleep(200);
    const settled = await look();
    if (!first) held = await answer();
    await sleep(300);
    const end = await look();
    const pressed = await pressWhenStill(tab, BUTTON, { name: 'the button', timeoutMs: 2500 })
      .then(() => until(() => evaluate(`!!${q(FORM)}`), 'the form', 3000)).then(() => 'opened the form',
        (/** @type {Error} */ error) => error.message.split('\n')[0]);
    return { held, waited, sent: await evaluate('window.savedScroll.sent'),
      newRev: await evaluate(`${EDITOR}.rev`) !== rev, before, scrolled, settled, end, pressed,
      log: await evaluate('window.savedScroll.log') };
  } finally {
    await tab?.evaluate('window.savedScroll?.release()').catch(() => {});
    picture?.close();
    await tab?.close();
    await server.close();
  }
}
