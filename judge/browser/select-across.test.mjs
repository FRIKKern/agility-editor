// In Chrome with a mouse: a drag out of the open text marks the words it passes in others as selected words look. They
// stay marked where they stand, `copy` gives them, and nothing that is typed or composed gets in. What needs no browser
// is in test/select-across.test.mjs.
import { deepEqual, equal, match, notDeepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { until } from '../../test-support/look-tab.mjs';
import { editor, node, openPage, OPTIONS } from '../../test-support/one-click-page.mjs';
import { pngPixels } from '../../test-support/png-pixels.mjs';

const WORDS = { one: 'Most of them have come here every morning for many years.', head: 'What to bring with you',
  two: 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. Bring a towel, '
    + 'warm socks and some money for the meter, and leave your shoes by the door when you come in.',
  last: 'The doors close at nine.' };
const BLOCKS = Object.entries(WORDS).map(([id, text], i) => ({ id, wide: [i + 1, 5, i + 2, 21],
  compact: [i + 1, 1, i + 2, 9], ...(id === 'head' ? { type: 'heading', level: 2, heading: text }
    : { type: 'paragraph', text }) }));
const MAC = process.platform === 'darwin';

/** @param {any} t @param {string} [theme] */
async function open(t, theme = 'light') {
  const tab = await openPage(t, 1440, { theme, blocks: BLOCKS }), { evaluate, mouse, send, paint, state } = tab;
  await evaluate(`document.documentElement.style.paddingBottom = '1200px'; true`);
  /** Just before `word` in text `id`, or just after it. Read before the text is open: it opens in the same place. */
  const spot = (/** @type {keyof typeof WORDS} */ id, /** @type {string} */ word, last = false) => {
    const n = WORDS[id].indexOf(word);
    ok(n >= 0, word);
    return evaluate(`(() => { const range = document.createRange(), text = ${node(id)}.firstElementChild.firstChild;
      const at = ${n + (last ? word.length - 1 : 0)};
      range.setStart(text, at); range.setEnd(text, at + 1);
      const r = range.getClientRects()[0];
      return { x: r.left + r.width * ${last ? 0.8 : 0.2}, y: (r.top + r.bottom) / 2 }; })()`);
  };
  /** The block and the words of each part that is marked, and where it stands. */
  const marked = (where = false) => evaluate(`[...CSS.highlights.get('agility') ?? []].map((range) => {
    const at = range.startContainer, on = at.nodeType === 3 ? at.parentElement : at, r = range.getBoundingClientRect();
    return [on.closest('[data-block-id]').dataset.blockId, range.toString(),
      ...${where} ? [Math.round(r.left), Math.round(r.top + scrollY)] : []]; })`);
  const box = () => evaluate(`(() => { const box = document.querySelector('[data-slot=agility-text]');
    return box && [box.value, box.readOnly, getComputedStyle(box).opacity]; })()`);
  /** The button goes down at the first place and is moved to each of the others. */
  const drag = async (/** @type {any[]} */ from, /** @type {any[]} */ ...way) => {
    const [at] = from;
    await mouse('mouseMoved', at);
    await mouse('mousePressed', at, 1);
    let was = at;
    for (const to of way) {
      for (let i = 1; i <= 5; i++) {
        await mouse('mouseMoved', { x: was.x + (to.x - was.x) * i / 5, y: was.y + (to.y - was.y) * i / 5 }, 1);
      }
      was = to;
    }
    await paint();
    return () => mouse('mouseReleased', was);
  };
  const press = async (/** @type {string} */ key, /** @type {any} */ how = {}) => {
    await send('Input.dispatchKeyEvent', { type: how.text ? 'keyDown' : 'rawKeyDown', key, ...how });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, ...how, text: undefined, commands: undefined });
  };
  const colour = async (/** @type {{ x: number, y: number }} */ { x, y }) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    return pngPixels(Buffer.from(data, 'base64'))[Math.round(y)][Math.round(x)];
  };
  return { ...tab, spot, marked, box, drag, press, colour, state };
}

for (const theme of ['light', 'dark']) {
  test(`what is marked over several texts looks as in one: ${theme}`, OPTIONS, async (t) => {
    const { spot, click, drag, colour, marked, mouse, paint, shot } = await open(t, theme);
    const from = await spot('one', 'them'), line = await spot('one', 'every', true);
    const to = await spot('two', 'harbour', true);
    // The space after a word has no letter in it, so its middle has the ground alone.
    const gap = await spot('one', ' come'), below = await spot('two', ' comes'), far = await spot('last', ' doors');
    for (const at of [gap, below, far]) at.x += 1;
    const plain = [await colour(gap), await colour(below), await colour(far)];
    await click(from);
    await (await drag([from], line))();
    const usual = await colour(gap);
    notDeepEqual(usual, plain[0], 'selected words in one text are seen to be');
    // A press on selected words would carry them.
    await click(line);
    await paint();
    await (await drag([from], to))();
    await paint();
    await shot(`select-across-${theme}`);
    deepEqual(await marked(), [['one', WORDS.one.slice(WORDS.one.indexOf('them'))], ['head', WORDS.head],
      ['two', 'The water comes from the harbour']]);
    deepEqual([await colour(gap), await colour(below), await colour(far)], [usual, usual, plain[2]]);
    await mouse('mouseMoved', far);
  });
}

test('copy gives the words, and nothing that is typed, deleted or composed gets in', OPTIONS, async (t) => {
  const { spot, click, drag, press, box, marked, evaluate, send, state, key } = await open(t);
  const from = await spot('two', 'harbour'), to = await spot('one', 'every');
  await click(from);
  await (await drag([from], to))();
  const stands = await marked(), command = { modifiers: MAC ? 4 : 2 };
  deepEqual(stands.map(([id]) => id), ['one', 'head', 'two']);
  await evaluate(`addEventListener('copy', (ev) => { window.copied = ev.clipboardData.getData('text/plain'); }); true`);
  await press('c', { ...command, code: 'KeyC', commands: ['Copy'] });
  equal(await until(() => evaluate('window.copied'), Boolean),
    `every morning for many years.\n${WORDS.head}\nThe water comes from the `);
  await press('Backspace', { code: 'Backspace', windowsVirtualKeyCode: 8, commands: ['DeleteBackward'] });
  await press('x', { text: 'x' });
  await press('v', { ...command, code: 'KeyV', commands: ['Paste'] });
  await press('x', { ...command, code: 'KeyX', commands: ['Cut'] });
  await send('Input.insertText', { text: 'spoken' });
  await send('Input.imeSetComposition', { text: 'ñ', selectionStart: 1, selectionEnd: 1 }).catch(() => {});
  deepEqual([await marked(), await box()], [stands, [WORDS.two, true, '0']]);
  match(await evaluate(`${editor}.querySelector('[data-slot=agility-key-note]').textContent`), /can only be copied/);
  await key('Escape');
  const at = WORDS.two.indexOf('harbour'), now = await state();
  deepEqual([await marked(), now.id, now.from, now.to], [[], 'two', at, at]);
  deepEqual(await box(), [WORDS.two, false, '1']);
  await press('!', { text: '!' });
  equal((await state()).value, `${WORDS.two.slice(0, at)}!${WORDS.two.slice(at)}`);
});

test('it follows the page that scrolls, stays on its letters when that is drawn again, and comes back into the text',
  OPTIONS, async (t) => {
    const { spot, click, drag, marked, evaluate, send, state, paint, mouse } = await open(t);
    const from = await spot('one', 'them'), to = await spot('head', 'bring', true);
    await click(from);
    const up = await drag([from], to), before = await marked();
    equal(before.at(-1)[1], 'What to bring');
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...to, deltaX: 0, deltaY: 90, buttons: 1 });
    await until(() => evaluate('scrollY'), (y) => y > 20);
    await until(marked, (now) => now.at(-1)[0] === 'two' || now.at(-1)[1] !== before.at(-1)[1]);
    await up();
    const stands = await marked(true);
    await evaluate(`${editor}.apply({ op: 'patch-block', id: 'last', set: { text: 'The doors are shut.' } }); true`);
    await paint();
    deepEqual(await marked(true), stands);
    await evaluate(`scrollTo({ top: 0, behavior: 'instant' }); true`);
    await paint();
    deepEqual(await marked(true), stands);
    const end = await evaluate(`(() => { const r = document.querySelector('[data-slot=agility-text]')
      .getBoundingClientRect(); return { x: r.left + 2, y: (r.top + r.bottom) / 2 }; })()`);
    await click(from);
    await paint();
    deepEqual([await marked(), (await state()).from], [[], WORDS.one.indexOf('them')], 'a click is a click');
    await (await drag([from], to, end))();
    const now = await state(), at = WORDS.one.indexOf('them');
    deepEqual([await marked(), now.id, now.from, now.to], [[], 'one', 0, at], 'back in the text it is the browser’s');
    await mouse('mouseMoved', to);
  });

test('inside one text a drag, a double click and a triple click are the browser’s own', OPTIONS, async (t) => {
  const { spot, click, drag, marked, state, mouse } = await open(t);
  const from = await spot('one', 'them'), to = await spot('one', 'every', true), at = WORDS.one.indexOf('them');
  await click(from);
  await (await drag([from], to))();
  const line = await state();
  deepEqual([await marked(), line.from, line.to], [[], at, WORDS.one.indexOf('every') + 5]);
  await click(to);
  for (const clickCount of [1, 2, 3]) {
    await mouse('mousePressed', { ...from, clickCount }, 1);
    await mouse('mouseReleased', { ...from, clickCount });
    if (clickCount === 2) equal(WORDS.one.slice((await state()).from, (await state()).to).trim(), 'them');
  }
  const all = await state();
  deepEqual([await marked(), all.from, all.to], [[], 0, WORDS.one.length]);
});
