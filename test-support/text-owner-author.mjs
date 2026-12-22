// An author in a real Chrome for the text-owner cases (docs/TEXT-OWNER.md): real keys and presses, and what can be
// seen, what is stored, what the page says and whether leaving it asks. The same on Agility's own page and in an app.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { openTab } from '../src/element/chrome-harness.mjs';
import { EDITOR, keyboard, until } from './dev-editor-tab.mjs';
import { ear, look } from './text-owner-ear.mjs';
import { order, Refused, soon } from './text-owner-order.mjs';
import { formatted, loaded } from './text-owner-rich.mjs';
import { appPage, ownPage } from './text-owner-servers.mjs';
import { SAVED } from './text-owner-words.mjs';

export { Refused, soon };

export const CTRL = 2, ALT = 1, SHIFT = 8, REDO = CTRL | SHIFT;
export const TITLE = 'Lamp notes', ONE = 'The lamp stands here.', TWO = 'A drawer holds string.';
const BOX = '[data-slot=agility-text]', FORM = '[aria-label="Edit paragraph"][role=group]';
const SAID = { page: '#draft-error', app: '#status' };

/** A page of these blocks, one below the other. @param {any[]} blocks */
export function sectionOf(blocks) {
  const places = Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }]));
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 24, ref: true, places } } } };
}
export const blocks = () => /** @type {any[]} */ ([{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
  { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO }]);

/** @param {number} port of a Chrome that runs @param {'page' | 'app'} at
 * @param {{ blocks?: any[], fields?: any[], values?: any, width?: number, agent?: { name: string, token: string },
 *   broken?: { files?: [string, string, string][], blind?: boolean, dead?: boolean, eager?: boolean } }} [start]
 * `dead`: Backspace and Delete take nothing away. */
export async function author(port, at, start = {}) {
  const { blocks: list = blocks(), fields = [], values, width = 1440, agent, broken } = start;
  const content = { section: sectionOf(list), fields, ...(values && { values }) };
  const server = await (at === 'page' ? ownPage(content, agent) : appPage(content));
  if (broken) server.broken(broken);
  const tab = await openTab(port).catch(async (error) => { await server.close(); throw error; });
  const { send, evaluate } = tab, keys = keyboard(tab);
  const close = async () => { await tab.close().catch(() => {}); await server.close(); };
  const said = () => evaluate(`document.querySelector('${SAID[at]}').textContent`);
  /** @param {string} key @param {number} [modifiers] */
  const press = async (key, modifiers) => {
    const erase = { Backspace: [8, 'DeleteBackward'], Delete: [46, 'DeleteForward'] }[key];
    if (!erase || broken?.dead) return keys.press(key, modifiers);
    // Without its number and its command Chrome takes nothing away.
    const event = { key, code: key, windowsVirtualKeyCode: erase[0], modifiers };
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event, commands: [erase[1]] });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  const resize = (/** @type {number} */ to) => send('Emulation.setDeviceMetricsOverride',
    { width: to, height: 900, deviceScaleFactor: 1, mobile: false });
  const shows = () => until(() => evaluate(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')
    && ${loaded(at)}
    && ${at === 'page' || `document.querySelector('#status').dataset.state === 'ready'`}`)
    .catch(() => false), 'the page', 30000);
  const ready = () => shows().catch(async () => assert.fail(`the page does not open: ${await said()}`));
  // What is started is stopped, also when the page never opens.
  try {
    await resize(width);
    await send('Page.navigate', { url: server.url });
    await ready();
  } catch (error) { await close(); throw error; }

  const seen = () => /** @type {Promise<{ list: { id: string, text: string }[], form: string | null }>} */ (
    evaluate(`(${look})()`));
  const words = async () => (await seen()).list.map(({ text }) => text);
  const textOf = (/** @type {any} */ section) => section.blocks.map((/** @type {any} */ block) => (block.heading
    ?? (typeof block.text === 'string' ? block.text : (block.text ?? block.content)?.blocks
      ?.flatMap((/** @type {any} */ each) => each.content.map((/** @type {any} */ run) => run.text)).join('') ?? ''))
    .trim());
  const stored = async () => textOf(await server.stored());
  const warns = () => evaluate(`!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))`);
  /** Whether the page says that all is saved. Agility's own page says so with an empty line, when no text is open.
   * @param {boolean} [box] */
  const saysSaved = async (box = false) => {
    const line = await said();
    return SAVED.test(line) || (at === 'page' && !line && !box);
  };
  /** Until no save is on its way, by the server's own count, and nothing has changed for `quiet` ms: on the page, in
   * what it says, or on the server. */
  const rest = async (least = 900) => {
    let last = '', since = performance.now(), quiet = least;
    for (const end = since + 60000; performance.now() - since < quiet; await sleep(50)) {
      const line = await said(), now = JSON.stringify([await seen(), line, await stored(), server.saves]);
      // An app that says so may be about to save.
      quiet = /unsaved changes/i.test(line) ? Math.max(least, 2500) : least;
      if (now !== last || server.underway) { last = now; since = performance.now(); }
      assert.ok(performance.now() < end, 'the page never came to rest');
    }
  };
  /** Presses the middle of what `find` gives, by mouse. @param {string} find a JavaScript expression */
  const pressOn = async (find, times = 1, dx = 0) => {
    const where = () => evaluate(`(() => { const el = ${find}; if (!el) return null;
      el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect();
      return { x: ${dx ? `r.left + ${dx}` : 'r.left + r.width / 2'}, y: r.top + Math.min(r.height / 2, 14) }; })()`);
    let spot = await where();
    // Nobody presses what is still moving.
    await soon(async () => {
      const before = spot;
      await sleep(40);
      spot = await where();
      return spot && isDeepStrictEqual(spot, before);
    });
    assert.ok(spot, `there is something to press: ${find}`);
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount });
      await sleep(120); // as a hand does
    }
  };
  const block = (/** @type {string} */ id) => `document.querySelector('[data-block-id="${id}"] :is(h1, h2, p)')`;
  const button = (/** @type {string} */ label) => `document.querySelector('ui-button[aria-label="${label}"] '
    + '[data-slot=button]')`;
  /** Whether the keys go to words in the editor. */
  const writing = () => evaluate(`!!document.activeElement.closest('${BOX}, ${FORM}')`);
  /** Whether the keys go there soon. */
  const opens = async () => { await sleep(200); return soon(writing); };
  /** Opens a block's text by a double press, the caret at its end. */
  const open = async (/** @type {string} */ id) => {
    await pressOn(block(id), 2, 5);
    if (!await opens()) throw new Refused(`the text of ${id} does not open`);
    await formatted(at, evaluate);
    await press('End');
  };
  /** Types at a steady pace that doesn't wait for the page. A line end is Enter. */
  const type = async (/** @type {string} */ text, gap = 50) => {
    const start = performance.now(), sent = [];
    for (const [i, c] of [...text].entries()) {
      await sleep(Math.max(0, start + i * gap - performance.now()));
      sent.push(press(c === '\n' ? 'Enter' : c));
    }
    await Promise.all(sent);
    await sleep(60);
  };
  const openForm = async (/** @type {string} */ id) => {
    await pressOn(block(id), 1, 5);
    if (!await soon(() => evaluate(`${button('Edit paragraph')}?.getClientRects().length > 0
      && !${button('Edit paragraph')}.hasAttribute('data-disabled')`)))
      throw new Refused(`the form of ${id} does not open`);
    await pressOn(button('Edit paragraph'));
    if (!await soon(async () => (await seen()).form !== null)) throw new Refused(`the form of ${id} does not open`);
    await press('End');
  };
  /** Applies the form if it is still open. */
  const applyForm = async () => { if ((await seen()).form !== null) await pressOn(button('Apply paragraph')); };
  /** Goes to the end of a field in the panel. @param {string} find a selector */
  const field = async (find) => {
    if (!await soon(() => evaluate(`(() => { const at = document.querySelector('${find}');
      if (!at || at.readOnly || at.disabled) return false; at.focus(); return document.activeElement === at; })()`)))
      throw new Refused(`the field ${find} does not take words`);
    await press('End');
  };
  /** Whether these words can be seen on the page, or in a form or field that is open. */
  const holds = async (/** @type {string} */ text) => (await words()).includes(text) || (await seen()).form === text
    || evaluate(`[...document.querySelectorAll('.inspector :is(input, textarea)')].some((at) => at.value === ${
      JSON.stringify(text)} && at.getClientRects().length > 0)`);
  /** Wide or Compact, as it is drawn. */
  const view = () => evaluate(`document.querySelector('[data-slot=agility-canvas]').dataset.frame`);
  /** Resets the page, and says yes. It isn't over when this returns. */
  const reset = async () => {
    const yes = `document.querySelector('#reset-dialog ui-dialog-close[value=reset] button')`;
    await evaluate(`document.querySelector('#reset button').click()`);
    await until(() => evaluate(`${yes}?.getClientRects().length > 0`), 'the question');
    await sleep(200);
    await evaluate(`${yes}.click()`);
  };
  const { told, listen, falseWords } = ear(tab, server, at, SAID[at]), steps = order(tab, server);
  /** Everything the page tells the author now, wherever it says it. */
  const hears = async () => [...new Set([await said(), ...await told()])].join('\n');
  const reload = async () => {
    await send('Page.reload');
    await sleep(300);
    await ready();
  };
  /** Another way to be wrong than losing words: what the page says of them. `box`: an open box holds changes.
   * `sent`: a save has no answer yet. */
  const honest = async ({ box = false, sent = false } = {}) => {
    const here = await evaluate(`${EDITOR}.section.blocks`), there = (await server.stored()).blocks, why = [];
    const all = !box && !sent && isDeepStrictEqual(here, there), asks = await warns();
    if (all && asks) why.push('leaving asks with nothing to lose');
    if (!all && !asks) why.push('leaving does not ask');
    if (!all && await saysSaved(box)) why.push('says that all is saved');
    return why;
  };
  /** Ends the writing, lets the saves through, and compares the page, what is stored and a reload with `want`. */
  const ends = async (/** @type {string[]} */ want, { reloaded = true } = {}) => {
    server.answer();
    if (await writing()) await press('Escape');
    await rest();
    const why = [], page = await words(), kept = await stored();
    if (!isDeepStrictEqual(page, want)) why.push('the page');
    if (!isDeepStrictEqual(kept, want)) why.push('what is stored');
    why.push(...await honest({ box: (await seen()).form !== null }));
    if (reloaded) {
      await reload();
      if (!isDeepStrictEqual(await words(), want)) why.push('a reload');
    }
    return { why, page, stored: kept };
  };
  return { ...tab, ...steps, server, at, press, type, open, pressOn, block, button, writing, resize, seen, words,
    stored, said, hears, opens, openForm, applyForm, field, holds, view, told, listen, falseWords, warns, saysSaved,
    rest, reset, reload, honest, ends, close, ready };
}
/** @typedef {Awaited<ReturnType<typeof author>>} Author */
