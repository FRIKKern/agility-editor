// In Chrome with a mouse: an app says no to the words in two texts, and the author has gone to a field outside the
// page. The texts don't take turns, and nothing is asked for again until the author does something. While a click still
// waits, what isn't written can be read, also beside the error.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const BLOCKS = [['p1', 'The boats come in.'], ['p2', 'The nets are hung up.']].map(([id, text], i) =>
  ({ id, type: 'paragraph', text, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const EDITOR = query('bp-agility'), PAGE = `${EDITOR}.section.blocks.map((at) => at.text)`;
const FRAMES = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';
const BOXES = `[...document.querySelectorAll('[data-slot=agility-text]')].map((at) => at.value).sort()`;
/** Everything the two texts show, frame by frame, while `ms` go. */
const looks = (/** @type {number} */ ms) => `new Promise((done) => { const all = [], from = performance.now();
  const look = () => { const now = ['p1', 'p2'].map((id) => { const at = document.querySelector('[data-block-id=' + id
    + ']'), box = at.querySelector('textarea'); return box ? '[' + box.value + ']' : at.textContent.trim(); })
      .join(' / ');
    if (now !== all.at(-1)) all.push(now);
    if (performance.now() - from < ${ms}) requestAnimationFrame(look); else done(all); }; look(); })`;
/** What can be read in the bar: every line of it on the screen, with nothing over it and nothing cut off. */
const READ = `[...document.querySelectorAll('[data-slot=agility-said-line] > div')].filter((at) => !at.hidden)
  .map((at) => at.firstElementChild).filter((node) => { const range = document.createRange();
    range.selectNodeContents(node); const lines = [...range.getClientRects()].filter((r) => r.width);
    return lines.length && node.scrollWidth <= node.clientWidth + 1 && lines.every((r) => r.left >= 0
      && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
      && [r.left + 2, r.right - 2].every((x) => { const on = document.elementFromPoint(x, (r.top + r.bottom) / 2);
        return node.contains(on); })); })
  .map((node) => node.textContent)`;

test('an app that says no: the texts stand still with their words, and what isn’t written can be read', {
  skip: !findChrome(), timeout: 200000,
}, async (t) => {
  const { view, open, evaluate, send, seed, key } = await lookTab(t, BLOCKS, undefined, { mouse: true });
  /** @param {number} width @param {string} accept */
  const start = async (width, accept) => {
    await seed(BLOCKS);
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(`(() => { window.asks = 0; window.log = []; window.well = false; window.answers = [];
      ${EDITOR}.accept = ${accept};
      for (const type of ['pointerdown', 'keydown']) ${EDITOR}.addEventListener(type,
        () => window.log.push('act'), true);
      const field = document.createElement('input'); field.id = 'outside'; document.body.prepend(field); })()`);
    await evaluate(FRAMES);
  };
  const click = async (/** @type {string} */ id, /** @type {string} */ c = '') => {
    const at = await evaluate(`(() => { const block = ${EDITOR}.querySelector('[data-block-id="${id}"]');
      const box = block.querySelector('textarea') ?? block.querySelector('p'), r = box.getBoundingClientRect();
      return { x: r.left + 1 + parseFloat(getComputedStyle(box).paddingLeft), y: r.top + r.height / 2 }; })()`);
    const press = { ...at, button: 'left', clickCount: 1 };
    await Promise.all([send('Input.dispatchMouseEvent', { type: 'mousePressed', ...press }),
      send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...press }),
      ...c ? [send('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c })] : []]);
  };
  const out = () => evaluate(`document.querySelector('#outside').focus()`);
  const words = ['AThe boats come in.', 'BThe nets are hung up.'];

  for (const width of [390, 1440]) for (const ms of [0, 200]) {
    await t.test(`${width} px, no ${ms ? `after ${ms} ms` : 'at once'}: nothing takes turns`, async () => {
      await start(width, `async (change) => { window.asks++; window.log.push(JSON.stringify(change));
        ${ms ? `await new Promise((on) => setTimeout(on, ${ms}));` : ''}
        if (!window.well) throw new Error('no'); return { rev: String(100 + window.asks) }; }`);
      await click('p1', 'A');
      await click('p2', 'B');
      await out();
      await evaluate(`new Promise((on) => setTimeout(on, ${ms * 6 + 400}))`);
      const asks = await evaluate('window.asks'), seen = await evaluate(looks(2000));
      equal(await evaluate('window.asks'), asks, 'nothing is asked for any more');
      // The same words again only after the author did something: here the letter in the second text.
      const log = /** @type {string[]} */ (await evaluate('window.log'));
      log.forEach((what, i) => { const was = log.lastIndexOf(what, i - 1);
        ok(what === 'act' || i === 0 || was < 0 || log.slice(was, i).includes('act'), log.join('\n')); });
      ok(asks >= 2 && asks <= 3, `${asks} times`);
      deepEqual(seen, [`[${words[0]}] / [${words[1]}]`], 'both stand still, open, with their words');
      equal(await evaluate('document.activeElement.id'), 'outside');
      // The app is well again, and the author goes on.
      await evaluate('window.well = true');
      for (const id of ['p1', 'p2']) {
        if (!(await evaluate(`!!document.querySelector('[data-block-id=${id}] textarea')`))) continue;
        await click(id);
        await key('Escape');
        await evaluate(`new Promise((on) => setTimeout(on, ${ms * 3 + 200}))`);
      }
      deepEqual([await evaluate(PAGE), await evaluate(BOXES)], [words, []]);
    });
  }

  for (const width of [390, 1440]) await t.test(`${width} px: the words are read beside the error`, async () => {
    await start(width, `() => new Promise((yes, no) => window.answers.push((well) => well
      ? yes({ rev: String(100 + ++window.asks) }) : no(new Error('no'))))`);
    await click('p1', 'A');
    await click('p2', 'B');
    await click('p2', 'C');
    await out();
    await evaluate('window.answers.shift()(false)');
    await until(() => evaluate('window.answers.length'), Boolean);
    await evaluate(`new Promise((on) => setTimeout(on, 150)).then(() => ${FRAMES})`);
    const read = (await evaluate(READ)).join(' | ');
    match(read, /not saved|couldn’t|no/i, 'the error');
    match(read, /Not written: “C”/, 'and the words');
    ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'the page isn’t wider');
  });
});
