// The places where a drop could slip past the page to the browser, which then opens the file or the address: the
// email's frames, a box that is only shown, a button, and after a drag inside the page that was stopped. And the
// places that take a drop themselves, which keep it.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { WORDS } from '../src/element/picture-drop.js';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { block, dragger, MARK } from '../test-support/drag-file.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { ALT, openPhotoTab, PANEL, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 180000, skip: !findChrome() };
const PHOTO = { type: 'image/jpeg', quality: 0.9, width: 600, height: 400 }, LINK = 'https://example.org/a.png';
const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
const FRAME = '[data-slot=agility-mail-content] iframe';

/** @param {import('node:test').TestContext} t @param {number} [width] */
async function open(t, width = 1440) {
  const tab = await openPhotoTab(t, undefined, width), drag = await dragger(t, tab), { evaluate, draft } = tab;
  const [photo, second] = await drawPhotos(tab.port, [{ ...PHOTO, seed: 80 }, { ...PHOTO, seed: 81 }]);
  const start = (await draft()).section, file = /** @type {[string, Buffer][]} */ ([['a.jpg', photo]]);
  /** Drops it there, and nothing opens or changes. @param {typeof file | string} what @param {string} where
   * @param {string} words */
  const answered = async (what, where, words) => {
    await evaluate(`${EDITOR}.select([])`); // clears what was said before
    deepEqual(await drag.over(what, where), ['no', words], where);
    await drag.drop();
    await until(async () => await drag.note() === words, words).catch(async (error) => {
      console.log('DIAG', where, JSON.stringify(await evaluate(`[window.seen, ${query(FRAME)}?.style.cssText,
        document.querySelector('[data-slot=agility-key-note]')?.outerHTML.slice(0, 300),
        document.activeElement?.outerHTML.slice(0, 120)]`)), await drag.opened());
      throw error;
    });
    await setTimeout(700);
    deepEqual([await drag.opened(), (await draft()).section], [0, start], where);
  };
  const press = async (/** @type {string} */ selector) => {
    await until(() => evaluate(`${query(selector)}?.checkVisibility() === true`), selector);
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await tab.click(selector);
  };
  return { ...tab, ...drag, photo, second, file, start, answered, press };
}

test('on the email’s frame, coming in beside it or straight onto it', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, press, over, answered, file, send } = tab;
  await press(EMAIL);
  await until(() => evaluate(`${query(FRAME)}?.checkVisibility() === true`), 'the email');
  await evaluate(`window.seen = []; for (const type of ['pointermove', 'focus', 'blur', 'dragover', 'drop'])
    window.addEventListener(type, (event) => window.seen.push([type, event.clientX, event.clientY]), true)`);
  const pointer = () => evaluate(`getComputedStyle(${query(FRAME)}).pointerEvents`);
  for (const what of [file, LINK, file, LINK, file, LINK]) { // LAB: three times over
    const words = what === LINK ? WORDS.link : WORDS.elsewhere;
    await over(what, '.top nav');
    await answered(what, FRAME, words);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: what === LINK ? 320 : 300, y: 300 });
    equal(await pointer(), 'auto', 'a frame takes the pointer again once it moves after the drop');
    // To fetch a file the pointer leaves the window, and the file may come back straight over the frame.
    await evaluate(`document.documentElement.dispatchEvent(new MouseEvent('mouseleave'))`);
    equal(await pointer(), 'none');
    await answered(what, FRAME, words);
  }
});

test('on the email at 100%, at 390', OPTIONS, async (t) => {
  const { evaluate, press, over, answered, file, shot } = await open(t, 390);
  await press(EMAIL);
  await press('ui-button[aria-label="Open at 100%"] [data-slot=button]');
  const big = 'ui-dialog-content:not([hidden]) iframe';
  await until(() => evaluate(`${query(big)}?.checkVisibility() === true`), 'the big email');
  await over(file, 'ui-dialog-content:not([hidden])', 0.5, 0.02);
  await over(file, big);
  await shot('drag-over-big-email');
  await answered(file, big, WORDS.elsewhere);
  await answered(LINK, big, WORDS.link);
});

test('an address on a box that is only shown, and on a button', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, press, over, drop, opened, select, choose, photo, saved } = tab;
  await evaluate(`${EDITOR}.focusBlock('p1')`);
  await press('ui-button[aria-label="Edit paragraph"] [data-slot=button]');
  const form = '[aria-label="Edit paragraph"][role=group]';
  await until(() => evaluate(`Boolean(${query(form)})`), 'the form');
  for (const at of [`${form} ui-button[aria-label="Apply paragraph"] [data-slot=button]`, form]) {
    await over(LINK, at, 0.5, at === form ? 0.99 : 0.5);
    await drop();
    await setTimeout(700);
    deepEqual([await opened(), await evaluate(`Boolean(${query(form)})`)], [0, true], at);
  }
  await press(`${form} ui-button[aria-label="Cancel paragraph"] [data-slot=button]`);
  // A picture saved in the page shows its address box only.
  await select('img');
  await choose('a.jpg', photo);
  await until(async () => (await saved()).src.startsWith('data:'), 'the photo');
  await tab.settled();
  await over(LINK, `${PANEL} [name=src]`);
  await drop();
  await setTimeout(700);
  equal(await opened(), 0);
});

test('a file after a drag inside the page that was stopped', OPTIONS, async (t) => {
  const { evaluate, over, drop, file, saved, opened } = await open(t);
  await evaluate(`(() => {
    const image = ${query(`${block('img')} img`)};
    image.addEventListener('dragstart', (event) => event.preventDefault(), { once: true });
    image.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }));
  })()`);
  await over(file, block('img'));
  await drop();
  await until(async () => (await saved()).src.startsWith('data:image/jpeg'), 'the photo');
  // One that did start, and whose end never came: files are still taken.
  await evaluate(`${query(`${block('img')} img`)}.dispatchEvent(new DragEvent('dragstart', { bubbles: true }))`);
  deepEqual(await over(file, block('p1')), ['after', WORDS.after]);
  equal(await opened(), 0);
});

test('what takes a drop itself keeps it: a box for words, and a file field that is shown', OPTIONS, async (t) => {
  const { evaluate, over, drop, file, select, opened } = await open(t);
  await select('img');
  await evaluate(`${query(ALT)}.value = ''`);
  await over(LINK, ALT, 0.5, 0.5, false);
  await drop();
  await until(() => evaluate(`${query(ALT)}.value.includes('example.org')`), 'the address in the box');
  await evaluate(`document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'own' }))`);
  await over(file, '#own', 0.5, 0.5, false);
  equal(await evaluate(`Boolean(${query(MARK)})`), false);
  await drop();
  await until(() => evaluate(`${query('#own')}.files.length === 1`), 'the file in its field');
  equal(await opened(), 0);
});

test('of two drops while a text is open the last one wins', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, over, drop, photo, second, saved, send, settled, ids } = tab;
  const order = await ids();
  await evaluate(`${EDITOR}.focusBlock('h1')`);
  await keyboard(tab).press('Enter');
  await until(() => evaluate(`Boolean(document.querySelector('[data-slot=agility-text]'))`), 'the open text');
  await send('Input.insertText', { text: ' and more' });
  // The text finishes a moment later than it would, so the second drop comes in between.
  await evaluate(`(() => { const wait = window.setTimeout;
    window.setTimeout = (then, ms, ...rest) => wait(then, ms === 50 ? 1500 : ms, ...rest); })()`);
  await over([['one.jpg', photo]], block('img'));
  await drop();
  await over([['two.jpg', second]], block('img'));
  await drop();
  await until(async () => (await saved()).src.startsWith('data:image/jpeg'), 'a photo', 30000);
  await settled();
  const { src } = await saved();
  await setTimeout(3000);
  equal((await saved()).src, src, 'the first never comes after it');
  deepEqual(await ids(), order);
  await tab.choose('two.jpg', second);
  await until(async () => /already here/.test(await tab.said()), 'the last one is the one that is there');
});
