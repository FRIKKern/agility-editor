// A new page in headless Chrome, as an author gets it from the command line: an empty sheet with the cursor in the
// title. With real keys, a real pointer, a finger, an input method and a server that is slow, every letter is there.
// With AGILITY_EVIDENCE_DIR set each step is saved as a picture.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createNewPage } from '../src/model/new-page.js';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard, MOD } from './lib/keyboard-journey.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 150000 };
const BOX = '[data-slot=agility-text]';
const node = (/** @type {string} */ id) => `document.querySelector('[data-block-id=${id}]')`;
const cursorIn = (/** @type {string} */ id) => `document.activeElement?.matches('[data-block-id=${id}] ${BOX}')`;
const WORDS = `JSON.stringify(${EDITOR}.section.blocks.map((b) => b.heading ?? b.text))`;
const SAID = `[...document.querySelectorAll('[data-slot=agility-said-line] p')].filter((p) => p.checkVisibility())
  .map((p) => p.textContent).filter(Boolean).join(' | ')`;
/** The word that is drawn in a block, the contrast it has with the sheet, and whether it is in the window. */
const drawn = (/** @type {string} */ id) => `(() => {
  const host = ${node(id)}.firstElementChild, box = host.querySelector('textarea');
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const light = (color, under) => {
    paint.fillStyle = under; paint.fillRect(0, 0, 1, 1); paint.fillStyle = color; paint.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => v / 255)
      .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const sheet = getComputedStyle(document.querySelector('[data-slot=agility-canvas]')).backgroundColor;
  const ink = box ? getComputedStyle(box, '::placeholder').webkitTextFillColor
    : getComputedStyle(host, '::before').color;
  const [a, b] = [light(ink, sheet), light(sheet, sheet)].sort((x, y) => y - x), at = host.getBoundingClientRect();
  return { word: box ? box.value || box.placeholder : host.textContent || host.dataset.said, own: host.textContent,
    contrast: (a + 0.05) / (b + 0.05), high: at.height, whole: at.top >= 0 && at.bottom <= innerHeight }; })()`;
/** Whether the end of what is written can be seen: in the window, with nothing over it and no frame round it. */
const LAST_LINE = `(() => { const box = document.activeElement, { left, bottom } = box.getBoundingClientRect();
  return bottom <= innerHeight && document.elementFromPoint(left + 8, bottom - 4) === box
    && getComputedStyle(box).boxShadow === 'none'; })()`;
/** Every save from here on waits until \`go()\`. */
const HOLD = `(() => { const real = fetch, waiting = []; window.go = () => waiting.splice(0).forEach((run) => run());
  window.fetch = async (to, init) => { if (init?.method === 'PUT') await new Promise((run) => waiting.push(run));
    return real(to, init); }; })()`;

/** @type {import('../test-support/dev-looks.mjs').LOOKS} */
const LOOKS = [[1440, 'wide', 'light', 16], [1440, 'wide', 'dark', 16], [900, 'wide', 'light', 16],
  [390, 'compact', 'light', 16], [390, 'compact', 'dark', 16], [390, 'compact', 'light', 32]];
for (const look of LOOKS) {
  test(`${lookName(look)}: two words and a cursor, and the first letters take their place`, OPTIONS, async (t) => {
    const phone = look[0] === 390;
    const tab = await devLooks(t, createNewPage, !phone), { evaluate, wait, shot, send, sideways } = tab;
    const { press } = keyboard(send);
    const type = async (/** @type {string} */ words) => { for (const letter of words) await press(letter); };
    // The caret and the frame are as in the window an author sits at.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await tab.open(look, null);
    await wait(cursorIn('h1'));
    for (const [id, word] of [['h1', 'Title'], ['p1', 'Start writing']]) {
      const is = await evaluate(drawn(id));
      deepEqual([is.word, is.own, is.whole], [word, '', true]);
      ok(is.contrast >= 4.5, `${word}: ${is.contrast.toFixed(2)}`);
      ok(is.high >= 20, `${word} is ${is.high} px high`);
      console.log(`SAMPLE ${lookName(look)} ${word} ${is.contrast.toFixed(2)} ${is.high}`);
    }
    // A phone has no Enter to speak of.
    const said = await evaluate(SAID);
    if (phone) equal(/Enter|Esc|Tap/.test(said), false, said);
    else equal(said, 'Enter goes on to the text.');
    equal(await sideways(), true);
    await shot('new-1-ready');
    equal((await tab.draft()).rev, '1', 'nothing is saved');
    const live = await (await fetch(new URL('/live', tab.server.url))).text();
    equal(/Start writing|>Title</.test(live), false, 'readers get neither word');
    equal(await evaluate(`dispatchEvent(new Event('beforeunload', { cancelable: true }))`), true, 'leaving is free');

    await evaluate(HOLD);
    await type('a day by the sea');
    await shot('new-2-title');
    equal(await evaluate(LAST_LINE), true, 'the title is seen to its end');
    await press('Enter');
    await wait(cursorIn('p1'));
    await type('we left at eight');
    await evaluate('go()');
    await type(' and came home');
    equal(await evaluate(`document.activeElement.value`), 'we left at eight and came home');
    await shot('new-3-writing');
    equal(await evaluate(LAST_LINE), true, 'the text is seen to its end');
    await press('Escape');
    await evaluate('go()');
    await wait(`!${EDITOR}.hasAttribute('draft-saving')`);
    await evaluate('go()');
    await wait(`fetch('/api/draft').then((r) => r.json()).then(({ section }) => section.blocks[1].text !== '')`);
    deepEqual((await tab.draft()).section.blocks.map((/** @type {any} */ b) => b.heading ?? b.text),
      ['a day by the sea', 'we left at eight and came home']);
    await shot('new-4-saved');
    if (phone) await wait(`${SAID} === 'Page not checked yet'`);

    // The title is emptied. Its word is there again, in the box and after it.
    await evaluate(`${EDITOR}.focusBlock('h1')`);
    await press('Enter');
    await press('a', MOD);
    await press('Delete');
    equal((await evaluate(drawn('h1'))).word, 'Title');
    await press('Escape');
    await evaluate('go()');
    equal(await evaluate(WORDS), JSON.stringify(['', 'we left at eight and came home']));
    deepEqual(await evaluate(drawn('h1')).then(({ word, own }) => [word, own]), ['Title', '']);
    await shot('new-5-emptied');
  });

  test(`${lookName(look)}: Reset asks to start over, and gives the empty page with the cursor ready`, OPTIONS,
    async (t) => {
      const tab = await devLooks(t, createNewPage, true), { evaluate, wait, shot, still, send } = tab;
      const { press } = keyboard(send);
      await tab.open(look, null);
      await wait(cursorIn('h1'));
      await send('Input.insertText', { text: 'Mine' });
      await press('Escape');
      await tab.saved('1');
      const ASKS = '#reset-dialog ui-dialog-content';
      await resetPage(evaluate, async (/** @type {string} */ at) => {
        await still();
        const asked = await evaluate(`document.querySelector('${ASKS}').hasAttribute('data-open')`);
        if (asked) {
          const seen = await evaluate(`(() => { const panel = document.querySelector('${ASKS}');
            const { bottom } = panel.getBoundingClientRect();
            return { title: panel.querySelector('[data-slot=dialog-title]').textContent, scrolled: panel.scrollTop,
              below: [...panel.querySelectorAll('button')].map((b) => b.getBoundingClientRect().bottom)
                .filter((at) => at > Math.min(bottom, innerHeight)).length }; })()`);
          deepEqual(seen, { title: 'Start over with a blank page?', scrolled: 0, below: 0 });
          await shot('new-6-start-over');
        }
        // With large text the header has scrolled away.
        if (!asked) await evaluate(`document.querySelector('${at}').scrollIntoView({ block: 'nearest' })`);
        await still();
        await tab.click(at);
      });
      await wait(cursorIn('h1'));
      equal(await evaluate(WORDS), '["",""]');
      ok((await evaluate(SAID)).startsWith('The page is blank again.'));
      await shot('new-7-blank-again');
      await press('z', MOD);
      await wait(`${WORDS} === '["Mine",""]'`);
      await wait(cursorIn('h1'));
    });
}

test('a click, a tap, a composed letter, a paste and a new window size: every letter is there', OPTIONS, async (t) => {
  const tab = await devLooks(t, createNewPage, true), { evaluate, wait, send, still, shot } = tab;
  const { press } = keyboard(send);
  const fresh = async (/** @type {import('../test-support/dev-looks.mjs').LOOKS[number]} */ look) => {
    // Another author's start: this tab has no steps from before.
    await evaluate('sessionStorage.clear()').catch(() => {});
    await fetch(new URL('/api/reset', tab.server.url), { method: 'POST' });
    await tab.open(look, null);
    await wait(cursorIn('h1'));
  };
  const words = () => evaluate(WORDS).then(JSON.parse);
  const insert = (/** @type {string} */ text) => send('Input.insertText', { text });

  await fresh([1440, 'wide', 'light', 16]);
  await insert('Mine');
  await tab.click('[data-block-id=p1]');
  await wait(cursorIn('p1'));
  await still();
  equal(await evaluate(cursorIn('p1')), true, 'also once the title is in the page');
  deepEqual(await evaluate('[document.activeElement.selectionStart, document.activeElement.selectionEnd]'), [0, 0]);
  await insert('Text');
  await send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
  await still();
  await insert(' goes on');
  await press('Escape');
  deepEqual(await words(), ['Mine', 'Text goes on']);

  await fresh([1440, 'wide', 'light', 16]);
  const compose = (/** @type {string} */ text) =>
    send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await compose('に');
  equal((await evaluate(drawn('h1'))).word, 'に');
  await compose('日');
  await insert('日本');
  await press('Enter');
  await wait(cursorIn('p1'));
  await insert('First line\n\nSecond line');
  await press('Escape');
  deepEqual(await words(), ['日本', 'First line\n\nSecond line']);

  // A phone from the start: a page that loses its mouse is laid out anew, and what is measured then has moved.
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await fresh([390, 'compact', 'light', 16]);
  await insert('Mine');
  const { x, y } = await evaluate(`(() => { const r = ${node('p1')}.getBoundingClientRect();
    return { x: r.left + 60, y: r.top + r.height / 2 }; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(cursorIn('p1'));
  equal(/Enter|Esc|Tap/.test(await evaluate(SAID)), false, 'by touch nothing is said of how to go on');
  await still();
  equal(await evaluate(cursorIn('p1')), true, 'also once the title is in the page');
  await insert('By finger');
  await shot('new-8-by-finger');
  await press('Escape');
  deepEqual(await words(), ['Mine', 'By finger']);
});

test('in forced colours the words are there', OPTIONS, async (t) => {
  const tab = await devLooks(t, createNewPage, true), { evaluate, wait, send, shot } = tab;
  await tab.open([1440, 'wide', 'light', 16], null);
  await wait(cursorIn('h1'));
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await shot('new-9-forced-colours');
  equal((await evaluate(drawn('p1'))).word, 'Start writing');
  const [title, start, ink] = await evaluate(`[[document.activeElement, '::placeholder'],
    [${node('p1')}.firstElementChild, '::before'], [document.body]].map((of) => getComputedStyle(...of).color)`);
  ok(start !== ink, `it looks written: ${ink}`);
  equal(start, title);
});
