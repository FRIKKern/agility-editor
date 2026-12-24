// In a real browser: an app takes its time to say yes to a step (`accept`), and the author writes on at once. The keys,
// the caret and a letter that is being composed are the browser's own. On a phone's width and on a wide page.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const BLOCKS = [['title', 'At the harbour'], ['p1', 'The boats come in before six.'], ['p2', 'The nets are hung up.']]
  .map(([id, words], i) => ({ id, ...(i ? { type: 'paragraph', text: words }
    : { type: 'heading', level: 1, heading: words }), wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const EDITOR = "document.querySelector('bp-agility')", BOX = "document.querySelector('[data-slot=agility-text]')";
const STATE = `(() => { const box = ${BOX}, { height = 0, width = 0 } = box?.getBoundingClientRect() ?? {};
  return { words: box?.value ?? null, caret: box?.selectionStart, focus: !!box && document.activeElement === box,
    whole: !box || (box.scrollHeight <= Math.ceil(height) + 1 && box.scrollWidth <= Math.ceil(width) + 1),
    wide: document.documentElement.scrollWidth,
    said: [...document.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' '),
    page: ${EDITOR}.section.blocks.map((at) => at.heading ?? at.text) }; })()`;
const FRAMES = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';
const [TITLE, ONE, TWO] = ['At the harbour', 'The boats come in before six.', 'The nets are hung up.'];

test('what is written before the app has answered stands where it was written, by the browser’s own keys', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { view, open, evaluate, send, key, seed } = await lookTab(t, BLOCKS, undefined, { mouse: true });
  const state = async () => { await evaluate(FRAMES); return evaluate(STATE); };
  const type = async (/** @type {string} */ words) => {
    for (const text of words) await send('Input.insertText', { text });
  };
  const answer = async (/** @type {boolean} */ well) => { ok(await evaluate(`window.answers.length`));
    await evaluate(`window.answers.shift()(${well})`); return state(); };
  for (const width of [390, 1440]) {
    await seed(BLOCKS);
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(`(() => { window.answers = []; let rev = 100; ${EDITOR}.accept = () => new Promise((yes, no) =>
      window.answers.push((well) => well ? yes({ rev: String(++rev) }) : no(new Error('No')))); })()`);
    await evaluate(`${EDITOR}.focusBlock('p1')`);
    await key('Enter');
    await until(() => evaluate(`!!${BOX}`), Boolean);
    await type(' Up');
    await key('Enter');
    await type('New');
    let now = await state();
    deepEqual([now.words, now.focus, now.whole, now.wide], [`${ONE} Up\nNew`, true, true, width], `${width} waits`);
    // Keys that would take words that are on their way.
    for (const [from, to, name, command] of /** @type {[number, number, string, string][]} */ ([
      [2, 2, 'Delete', 'DeleteForward'], [3, 3, 'Backspace', 'DeleteBackward'], [2, 5, 'x', 'Cut'],
      [2, ONE.length + 6, 'Backspace', 'DeleteBackward']])) {
      await evaluate(`${BOX}.setSelectionRange(${from}, ${to}); ${EDITOR}.querySelector('[data-slot=agility-key-note]')
        ?.replaceChildren()`);
      // Without its command Chrome takes nothing away.
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: name, modifiers: name === 'x' ? 2 : 0,
        commands: [command] });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name });
      now = await state();
      deepEqual([now.words, now.focus], [`${ONE} Up\nNew`, true], `${width} ${name} ${from}-${to}`);
      ok(/did nothing to the words above/.test(now.said), `${width} ${now.said}`);
    }
    await evaluate(`${BOX}.setSelectionRange(${ONE.length + 7}, ${ONE.length + 7})`);
    now = await answer(true);
    deepEqual([now.words, now.caret, now.focus, now.whole], ['New', 3, true, true], `${width} yes to Enter`);
    deepEqual(now.page, [TITLE, `${ONE} Up`, TWO]);
    // A letter is composed as the answer to Escape comes.
    await key('Escape');
    await send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    now = await answer(true);
    deepEqual([now.words, now.focus], ['Newに', true], `${width} composing`);
    await send('Input.insertText', { text: '日本' });
    await until(async () => (await state()).words === 'New日本', Boolean);
    now = await state();
    deepEqual([now.caret, now.focus, now.page], [5, true, [TITLE, `${ONE} Up`, 'New', TWO]], `${width} composed`);
    // In the middle, and the app says no.
    await evaluate(`${BOX}.setSelectionRange(3, 3)`);
    await key('Enter');
    await key('Backspace');
    await type('x');
    await key('ArrowUp');
    await type('y');
    now = await answer(false);
    equal(now.words.replace(/[xy]/g, ''), 'New\n日本', `${width} no`);
    ok(/^New\n(xy|yx)日本$/.test(now.words), now.words);
    deepEqual([now.focus, now.page[2]], [true, 'New']);
    await key('Escape');
    now = await answer(true);
    deepEqual([now.words, now.page[2].length], [null, 8], `${width} sent again`);
  }
});

test('a click, another layout or a field outside before the app has answered: each letter goes where the author is', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { view, open, evaluate, send, key, seed } = await lookTab(t, BLOCKS, undefined, { mouse: true });
  const state = async () => { await evaluate(FRAMES); return evaluate(STATE); };
  const type = async (/** @type {string} */ words) => {
    for (const text of words) await send('Input.insertText', { text });
  };
  const yes = async () => { await evaluate('window.answers.shift()?.()'); return state(); };
  /** ` Up`, Enter and "bravo" in the first paragraph, and nothing answered. @param {number} width */
  const start = async (width) => {
    await seed(BLOCKS);
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(`(() => { window.answers = []; let rev = 100; ${EDITOR}.accept = () => new Promise((yes) =>
      window.answers.push(() => yes({ rev: String(++rev) }))); })()`);
    await evaluate(`${EDITOR}.focusBlock('p1')`);
    await key('Enter');
    await until(() => evaluate(`!!${BOX}`), Boolean);
    await type(' Up');
    await key('Enter');
    await type('bravo');
  };
  for (const width of [390, 1440]) {
    await t.test(`${width}: a click in the new line`, async () => {
      await start(width);
      const [x, y] = await evaluate(`(() => { const box = ${BOX}, at = box.getBoundingClientRect();
        return [at.left + 22, at.bottom - parseFloat(getComputedStyle(box).lineHeight) / 2]; })()`);
      for (const how of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type: how, x, y, button: 'left', clickCount: 1 });
      }
      let now = await state();
      const line = ONE.length + 4;
      ok(now.focus && now.caret > line && now.caret < line + 5, `${width} clicked at ${now.caret - line}`);
      const words = `${'bravo'.slice(0, now.caret - line)}X${'bravo'.slice(now.caret - line)}`;
      await type('X');
      now = await yes();
      deepEqual([now.words, now.focus, now.page], [words, true, [TITLE, `${ONE} Up`, TWO]], `${width} click`);
    });

    await t.test(`${width}: another layout`, async () => {
      await start(width);
      await evaluate(`${EDITOR}.frame = ${EDITOR}.frame === 'compact' ? 'wide' : 'compact'`);
      await state();
      await yes();
      await type('zulu');
      const now = await state();
      deepEqual([now.words, now.focus], ['bravozulu', true], `${width} another layout`);
    });

    await t.test(`${width}: composing, and then a field outside`, async () => {
      await start(width);
      await send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
      await yes();
      await evaluate(`(() => { const field = document.createElement('input'); field.id = 'outside';
        document.body.prepend(field); field.focus(); })()`);
      await state();
      await type('mail');
      equal(await evaluate(`document.querySelector('#outside').value`), 'mail', `${width} outside`);
      await yes();
      const now = await state();
      deepEqual([now.words, now.page], [null, [TITLE, `${ONE} Up`, 'bravoに', TWO]], `${width} stored`);
    });
  }
});
