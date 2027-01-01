// In Chrome with a mouse and keys: what is marked over several texts goes by Backspace, is written over by letters that
// come as fast as they can, and is cut and pasted through the real clipboard. A browser alone can tell whether `cut`
// and `paste` come at all over a text that takes no letters. The rest is in test/change-across.test.mjs.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { until } from '../../test-support/look-tab.mjs';
import { editor, node, openPage, OPTIONS } from '../../test-support/one-click-page.mjs';

const WORDS = { one: 'Most of them have come here every morning for many years.', head: 'What to bring with you',
  two: 'Bring a towel, warm socks and some money for the meter.', last: 'The doors close at nine.' };
const BLOCKS = Object.entries(WORDS).map(([id, text], i) => ({ id, wide: [i + 1, 5, i + 2, 21],
  compact: [i + 1, 1, i + 2, 9], ...(id === 'head' ? { type: 'heading', level: 2, heading: text }
    : { type: 'paragraph', text }) }));
const COMMAND = { modifiers: process.platform === 'darwin' ? 4 : 2 };
const FROM = WORDS.one.indexOf('them'), TO = WORDS.two.indexOf('warm');
const TOP = WORDS.one.slice(0, FROM), LOW = WORDS.two.slice(TO);

/** The first text is open, and marked from "them" to "warm" in the third. @param {any} t */
async function marked(t) {
  const tab = await openPage(t, 1440, { blocks: BLOCKS }), { evaluate, mouse, click, send, paint } = tab;
  const spot = (/** @type {keyof typeof WORDS} */ id, /** @type {number} */ n) => evaluate(`(() => {
    const range = document.createRange(), text = ${node(id)}.firstElementChild.firstChild;
    range.setStart(text, ${n}); range.setEnd(text, ${n + 1});
    const r = range.getClientRects()[0];
    return { x: r.left + r.width * 0.2, y: (r.top + r.bottom) / 2 }; })()`);
  const from = await spot('one', FROM), to = await spot('two', TO);
  await click(from);
  await mouse('mousePressed', from, 1);
  for (let i = 1; i <= 6; i++) {
    await mouse('mouseMoved', { x: from.x + (to.x - from.x) * i / 6, y: from.y + (to.y - from.y) * i / 6 }, 1);
  }
  await mouse('mouseReleased', to);
  await paint();
  const words = () => evaluate(`${editor}.section.blocks.map((at) => at.heading ?? at.text)`);
  const stands = () => evaluate(`[...CSS.highlights.get('agility') ?? []].map((range) => range.toString())`);
  const press = async (/** @type {string} */ key, /** @type {any} */ how = {}) => {
    await send('Input.dispatchKeyEvent', { type: how.text ? 'keyDown' : 'rawKeyDown', key, ...how });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, ...how, text: undefined, commands: undefined });
  };
  deepEqual(await stands(), [WORDS.one.slice(FROM), WORDS.head, WORDS.two.slice(0, TO)]);
  return { ...tab, words, stands, press };
}
const BACK = { code: 'Backspace', windowsVirtualKeyCode: 8, commands: ['DeleteBackward'] };

test('Backspace takes what is marked, the caret stands where the rests meet, and one Undo gives it back', OPTIONS,
  async (t) => {
    const { press, words, stands, state, evaluate, paint, shot } = await marked(t);
    await press('Backspace', BACK);
    await paint();
    await shot('change-across');
    deepEqual([await words(), await stands()], [[TOP + LOW, WORDS.last], []]);
    const now = await state();
    deepEqual([now.id, now.value, now.from, now.to], ['one', TOP + LOW, FROM, FROM]);
    equal(await evaluate('getComputedStyle(document.activeElement).opacity'), '1', 'the text is seen');
    await press('Backspace', BACK);
    equal((await state()).value, TOP.slice(0, -1) + LOW, 'the next one is the browser’s own');
    await press('Escape', { code: 'Escape', windowsVirtualKeyCode: 27 });
    await until(words, (all) => all[0] === TOP.slice(0, -1) + LOW);
    for (const all of [[TOP + LOW, WORDS.last], Object.values(WORDS)]) {
      await press('z', { ...COMMAND, code: 'KeyZ', windowsVirtualKeyCode: 90 });
      deepEqual(await until(words, (now) => now.join() === all.join()), all);
    }
  });

test('letters that come as fast as they can are all written, in their order', OPTIONS, async (t) => {
  const { send, words, state, press } = await marked(t);
  await Promise.all([...'of us brought '].map((c) =>
    send('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c })));
  const all = `${TOP}of us brought ${LOW}`;
  deepEqual([(await state()).value, (await state()).from], [all, FROM + 14]);
  await press('Escape', { code: 'Escape', windowsVirtualKeyCode: 27 });
  deepEqual(await until(words, (now) => now[0] === all), [all, WORDS.last]);
});

test('Enter leaves two paragraphs, with the caret first in the second and in sight', OPTIONS, async (t) => {
  const { press, words, state, evaluate } = await marked(t);
  await press('Enter', { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  deepEqual(await words(), [TOP.trim(), LOW, WORDS.last]);
  const now = await state();
  deepEqual([now.value, now.from, now.to], [LOW, 0, 0]);
  ok(await evaluate(`(() => { const r = document.activeElement.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight; })()`));
});

test('a cut by key fills the clipboard and takes the words, and a paste over a marking brings them', OPTIONS,
  async (t) => {
    const { press, words, state } = await marked(t);
    await press('x', { ...COMMAND, code: 'KeyX', windowsVirtualKeyCode: 88, commands: ['Cut'] });
    deepEqual(await until(words, (now) => now.length === 2), [TOP + LOW, WORDS.last]);
    await press('v', { ...COMMAND, code: 'KeyV', windowsVirtualKeyCode: 86, commands: ['Paste'] });
    const back = [WORDS.one, WORDS.head, WORDS.two, WORDS.last];
    deepEqual((await until(words, (now) => now.length === 4)).map((/** @type {string} */ text) => text.trim()), back);
    equal((await state()).from, WORDS.two.slice(0, TO).length);
  });

test('a paste by key goes in place of what is marked', OPTIONS, async (t) => {
  const { press, words, evaluate } = await marked(t);
  // The editor's own words are on the clipboard by now, and these take their place.
  await evaluate(`addEventListener('copy', (ev) => {
    ev.clipboardData.setData('text/plain', 'them swim.\\nYou can '); }, { once: true }); true`);
  await press('c', { ...COMMAND, code: 'KeyC', windowsVirtualKeyCode: 67, commands: ['Copy'] });
  await press('v', { ...COMMAND, code: 'KeyV', windowsVirtualKeyCode: 86, commands: ['Paste'] });
  deepEqual(await until(words, (all) => all.length === 3), [`${TOP}them swim.`, `You can ${LOW}`, WORDS.last]);
});

test('a letter composed over a marking changes nothing, and after Backspace it is written', OPTIONS, async (t) => {
  const { press, words, stands, send, state } = await marked(t), before = await stands();
  await send('Input.imeSetComposition', { text: 'ñ', selectionStart: 1, selectionEnd: 1 }).catch(() => {});
  await send('Input.insertText', { text: 'ñ' });
  deepEqual([await words(), await stands()], [Object.values(WORDS), before]);
  await press('Backspace', BACK);
  await send('Input.imeSetComposition', { text: 'ñ', selectionStart: 1, selectionEnd: 1 });
  await send('Input.insertText', { text: 'ñ' });
  equal((await state()).value, `${TOP}ñ${LOW}`);
});
