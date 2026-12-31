// In Chrome with a mouse: a text that is open is clicked again while an app thinks (`accept`), and then the page moves
// under the click: another text takes one line more, or the page is scrolled. The letter still goes where the
// click was.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const LONG = Array.from({ length: 90 }, (_, i) => `word${i}`).join(' '), NETS = 'The nets are hung up.';
const BLOCKS = [['h1', 'The boats come in.'], ['p1', LONG], ['p2', NETS], ['p3', `${LONG} ${LONG} ${LONG} ${LONG}`]]
  .map(([id, text], i) => ({ id, type: 'paragraph', text, wide: [i + 1, 5, i + 2, 21],
    compact: [i + 1, 1, i + 2, 9] }));
const EDITOR = query('bp-agility'), WRAP = 'Many more words than one line can hold here, so that it takes two. ';
const DRAFT = `document.querySelector('textarea[data-draft]')`;
const FRAMES = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';

test('a text that is clicked again gets its letter where the click was, however the page moves', {
  skip: !findChrome(), timeout: 280000,
}, async (t) => {
  const { view, open, evaluate, send, seed, key } = await lookTab(t, BLOCKS, undefined, { mouse: true });
  const type = async (/** @type {string} */ words) => {
    for (const c of words) await send('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c });
  };
  const press = async (/** @type {{ x: number, y: number }} */ at) => {
    for (const kind of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type: kind, ...at, button: 'left', clickCount: 1 });
    }
  };
  /** Line `n` of what `node` shows, from the left. */
  const line = (/** @type {string} */ node, n = 0, right = 1) => evaluate(`(() => { const box = ${node};
    const r = box.getBoundingClientRect(), s = getComputedStyle(box), high = parseFloat(s.lineHeight);
    return { x: r.left + ${right} + parseFloat(s.paddingLeft), y: r.top + (${n} + 0.5) * high }; })()`);
  const words = (/** @type {string} */ id) => `(() => {
    const block = ${EDITOR}.querySelector('[data-block-id="${id}"]');
    return block.querySelector('textarea') ?? block.querySelector('p'); })()`;
  const start = async (/** @type {number} */ width) => {
    await seed(BLOCKS);
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(`(() => { window.answers = []; let rev = 100; ${EDITOR}.accept = () => new Promise((yes) =>
      window.answers.push(() => yes({ rev: String(++rev) })));
      const field = document.createElement('input'); field.id = 'outside';
      field.style.cssText = 'position:fixed;top:0;left:0;z-index:99'; document.body.prepend(field); })()`);
    await evaluate(FRAMES);
  };
  /** The page moves, the author may leave, and the app answers. @returns {Promise<string[]>} the texts */
  const end = async (/** @type {string} */ how, /** @type {boolean} */ left) => {
    if (left) await evaluate(`document.querySelector('#outside').focus({ preventScroll: true })`);
    if (how === 'scrolled') {
      const top = await evaluate(`${words('h1')}.getBoundingClientRect().top`);
      await evaluate(`(() => { for (const at of [document.scrollingElement, ...document.querySelectorAll('*')])
        at.scrollBy({ top: 48, behavior: 'instant' }); })()`);
      ok(top - await evaluate(`${words('h1')}.getBoundingClientRect().top`) > 20, 'it is scrolled');
    }
    let quiet = 0;
    await until(async () => { const more = await evaluate(`(() => { const n = window.answers.length;
      window.answers.shift()?.(); return n; })()`);
      await evaluate(`new Promise((done) => setTimeout(done, 80)).then(() => ${FRAMES})`);
      return quiet = more ? 0 : quiet + 1; }, (n) => n > 3);
    if (left) equal(await evaluate('document.activeElement.id'), 'outside');
    return evaluate(`(() => { const open = document.activeElement.closest('[data-block-id]');
      const box = document.activeElement.localName === 'textarea' ? document.activeElement.value : null;
      return ${EDITOR}.section.blocks.map((at) => at.id === open?.dataset.blockId && box ? box : at.text); })()`);
  };
  for (const width of [390, 1440]) for (const left of [true, false]) for (const how of ['wrapped', 'scrolled']) {
    const name = `${width} px, ${how}, ${left ? 'gone outside' : 'still in the page'}`;
    await t.test(`${name}: a new paragraph`, async () => {
      await start(width);
      await press(await line(words('p2')));
      await until(() => evaluate(`document.activeElement.localName === 'textarea'`), Boolean);
      await evaluate('document.activeElement.setSelectionRange(99, 99)');
      await key('Enter');
      await until(() => evaluate(`!!${DRAFT}`), Boolean);
      await type('New');
      await press(await line(words('h1')));
      await type(how === 'wrapped' ? WRAP.repeat(width > 1000 ? 3 : 1) : 'B');
      ok(await evaluate(`!!${DRAFT}`), 'it is still open');
      await press(await line(DRAFT, 0, 2));
      await type('X');
      const now = await end(how, left);
      deepEqual([now[2], now[3]], [NETS, 'XNew']);
    });
    await t.test(`${name}: a long paragraph`, async () => {
      await start(width);
      await press(await line(words('p1')));
      await type('A');
      await press(await line(words('h1')));
      await type(how === 'wrapped' ? WRAP.repeat(width > 1000 ? 3 : 1) : 'B');
      await press(await line(words('p1'), 2));
      const at = await evaluate(`${words('p1')}.selectionStart`);
      ok(at > 20, 'in the third line');
      await type('X');
      const now = await end(how, left), all = `A${LONG}`;
      equal(now[1], `${all.slice(0, at)}X${all.slice(at)}`);
    });
  }
  for (const width of [390, 1440]) for (const left of [true, false]) {
    const name = `${width} px, ${left ? 'gone outside' : 'still in the page'}`;
    await t.test(`${name}: the empty line after Enter`, async () => {
      await start(width);
      await press(await line(words('p2')));
      await until(() => evaluate(`document.activeElement.localName === 'textarea'`), Boolean);
      await evaluate('document.activeElement.setSelectionRange(99, 99)');
      await type('!');
      await key('Enter');
      await press(await line(words('h1')));
      await type('B');
      const box = await evaluate(`${words('p2')}.value`);
      equal(box, `${NETS}!\n`, 'the line is there, below the words');
      await press(await line(words('p2'), 1));
      equal(await evaluate(`${words('p2')}.selectionStart`), box.length, 'the click is in the empty line');
      await type('X');
      const now = await end('', left);
      const said = await evaluate(`[...document.querySelectorAll('[data-words]')]
        .map((at) => at.textContent).join(' ')`);
      equal(now[2], `${NETS}!`, 'not among the words above it');
      ok(now.includes('X') || /Not written: “X”/.test(said), `it is there or told of: ${JSON.stringify([now, said])}`);
      t.diagnostic(JSON.stringify([now.filter((at) => at.length < 60), said]));
    });
  }
});
