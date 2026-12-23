// Agility's own page in headless Chrome: Undo is on right after a letter is written, the words in the line at the
// bottom begin and end where the page's own do, and a message with a button stands on one line while one writes on a
// phone: beside Undo and Redo, or, too long for that, under them.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const BLOCKS = [{ id: 'title', type: 'heading', level: 1, heading: 'A quiet day on the river' },
  { id: 'lead', type: 'paragraph', text: 'Rent a boat for an hour or a day.' },
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const READY = "document.querySelector('bp-agility')?.readOnly === false", OPEN = '[data-slot=agility-text]';
const EDITOR = query('bp-agility'), UNDO = '[data-slot=agility-bar] ui-button[aria-label=Undo] [data-slot=button]';
const still = 'new Promise((done) => setTimeout(done, 500))';
/** Where the words that are drawn in `at` begin and end. */
const WORDS = (/** @type {string} */ at) => `(() => {
  const root = ${query(at)}, walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), rects = [];
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (node.textContent.trim() && box.width > 1 && node.parentElement.checkVisibility()) rects.push(box);
  }
  return { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)),
    top: Math.min(...rects.map((r) => r.top)), middles: rects.map((r) => r.top + r.height / 2) }; })()`;

for (const width of [1440, 390]) {
  test(`at ${width} px Undo is on after one letter, and the bottom line has the page's edges`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { view, open, evaluate, send, key } = await lookTab(t, BLOCKS, undefined, { mouse: width > 600 });
    await view(width, 'light', 844);
    await open('/', READY, 'light');
    await evaluate(`${EDITOR}.focusBlock('lead')`);
    await evaluate(still);
    const edge = width < 600 ? 12 : 16, line = await evaluate(WORDS('.inspector'));
    ok(Math.abs(line.left - edge) < 1.5 && Math.abs(width - edge - line.right) < 1.5, JSON.stringify(line));
    const off = () => evaluate(`${query(UNDO)}.hasAttribute('data-disabled')`);
    equal(await off(), true);
    await key('Enter');
    await until(() => evaluate(`!!${query(OPEN)}`), Boolean);
    equal(await off(), true, 'a text that is only opened');
    await send('Input.insertText', { text: 'x' });
    await until(off, (now) => now === false);
    // Pressed, it takes the letter back, and the text is still open to write on in.
    const words = `[${EDITOR}.section.blocks[1].text, ${query(OPEN)}?.value]`, was = BLOCKS[1].text;
    const { x, y } = await evaluate(`(() => { const r = ${query(UNDO)}.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
    await until(() => evaluate(words), (now) => now?.[0] === was && now[1] === was);
  });
}

test('at 390 px a message with a button is one line while one writes, and too long it goes under Undo and Redo', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { view, open, evaluate, key } = await lookTab(t, BLOCKS);
  await view(390, 'light', 844);
  await open('/', READY, 'light');
  await evaluate(`${EDITOR}.focusBlock('lead')`);
  await key('Enter');
  await until(() => evaluate(`!!${query(OPEN)}`), Boolean);
  const say = (/** @type {string} */ words) => evaluate(`Promise.all([import('/src/chrome/said-place.js'),
    import('/src/chrome/button.js')]).then(([{ putSaid }, { createChromeButton }]) => {
    const line = document.createElement('p');
    const { host, setDisabled } = createChromeButton(document, 'Undo reset', () => {});
    setDisabled(false);
    line.style.margin = '0';
    line.textContent = ${JSON.stringify(words)};
    putSaid(${EDITOR}, [line, host], 'error');
    line.parentElement.id = 'said';
    return new Promise((done) => setTimeout(done, 500)); }).then(() => ${WORDS('#said')})`);
  const row = await evaluate(WORDS('[data-slot=agility-bar] > [data-slot=toolbar]'));
  const short = await say('Blank again.');
  deepEqual([short.middles.length, Math.abs(short.middles[0] - short.middles[1]) < 3], [2, true], 'one line');
  ok(Math.abs(378 - short.right) < 1.5 && Math.abs(short.middles[0] - row.middles[0]) < 3 && short.left > row.right,
    `at the edge, beside Undo and Redo ${JSON.stringify([row, short])}`);
  await evaluate("document.getElementById('said').remove()");
  const long = await say('The page is blank again, as new.');
  ok(Math.abs(long.left - 12) < 1.5 && Math.min(...long.middles) > row.middles[0] + 15,
    `under them, from the edge ${JSON.stringify([row, long])}`);
  ok(Math.abs(long.middles[0] - long.middles[1]) < 3, 'and still one line');
});
