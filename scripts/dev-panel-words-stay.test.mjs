// In Chrome, with a real mouse: words in a panel field wait because another field of the block has a mistake, and the
// author writes in the same text on the page. The words stay in the field. Once the mistake is mended they go in, the
// bar says that they replaced a change, and one Undo brings that change back. And with a mouse, a finger and a pen:
// words that wait are kept when the press chooses another block, or none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { REPLACED } from '../src/chrome/form-said.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { freePort } from '../test-support/chrome-env.mjs';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { field } from '../test-support/details.mjs';
import { author, CTRL, ONE, soon, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

/** @typedef {import('../test-support/text-owner-author.mjs').Author} Author */
const PANEL = '[data-slot=agility-block-inspector]', MINE = 'Words from the panel', SAID = shortOf(REPLACED);
const blocks = () => [{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
  { id: 'photo', type: 'figure', src: START_IMAGE, alt: 'A dark shape', caption: 'Dusk' },
  { id: 'go', type: 'action', label: 'Read on', href: 'https://example.org/' },
  { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO },
  { id: 'h2', type: 'heading', level: 2, heading: 'Second' }];
/** The block, its text on the page, the field with a mistake, what is wrong and right there, and the words' field.
 * @type {[string, string, string, string, string, string][]} */
const HELD = [['h1', 'h1, h2', 'anchor', 'opening hours', 'opening-hours', 'heading'],
  ['go', 'a, span', 'href', 'www example no', 'https://example.com/', 'label'],
  ['photo', 'figcaption', 'src', 'not an address', 'https://example.com/b.png', 'caption']];

/** @param {Author} a */
const choose = async (a, /** @type {string} */ id) => {
  await a.evaluate(`${EDITOR}.focusBlock('${id}')`);
  await a.react(200);
};
/** @param {Author} a */
const value = (a, /** @type {string} */ name) => a.evaluate(`[...document.querySelectorAll('${PANEL} [name=${name}]')]
  .find((each) => !each.closest('[data-block-type][hidden]')).value`);
/** @param {Author} a */
async function write(a, /** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ words) {
  await field(a, `${PANEL} [data-block-type]:not([hidden]) [name=${name}]`);
  await a.press('a', CTRL);
  await a.type(words);
  assert.equal(await value(a, name), words, `${id}: ${name} takes the words`);
}
/** @param {Author} a */
const stored = async (a, /** @type {string} */ id, /** @type {string} */ name) =>
  a.evaluate(`${EDITOR}.section.blocks.find((each) => each.id === '${id}').${name}`);

/** @param {import('node:test').TestContext} t @param {number} width
 * @param {(a: Author) => Promise<unknown>} run */
async function open(t, width, run) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', { width, blocks: blocks() });
  try { await run(a); } finally { await a.close(); }
}

for (const width of [1440, 390]) for (const [id, text, bad, wrong, right, name] of HELD) {
  test(`${id} at ${width} px: words in ${name} stay when the same text is written in on the page`,
    { skip: !findChrome(), timeout: 120000 }, (t) => open(t, width, async (a) => {
      await choose(a, id);
      await write(a, id, bad, wrong);
      await write(a, id, name, MINE);
      const at = `document.querySelector('[data-block-id=${id}] :is(${text})')`;
      // One click opens a heading, and the words of a caption. It chooses a button, and Enter opens the words.
      await a.pressOn(at, 1, id === 'h1' ? 5 : 0);
      if (id === 'go') await a.press('Enter');
      assert.ok(await a.opens(), 'the text opens');
      await a.press('End');
      await a.type(' xy');
      await a.press('Escape');
      assert.ok(await soon(async () => / xy$/.test(await stored(a, id, name))), 'the letters are in the page');
      const theirs = await stored(a, id, name);
      assert.deepEqual([await value(a, bad), await value(a, name)], [wrong, MINE]);
      assert.ok(await a.warns(), 'leaving asks');
      await choose(a, 'p1');
      await choose(a, id);
      assert.deepEqual([await value(a, bad), await value(a, name)], [wrong, MINE], 'also after another block');
      await write(a, id, bad, right);
      await a.press('Enter');
      assert.ok(await soon(async () => await stored(a, id, name) === MINE), 'they go in');
      const see = () => a.evaluate(`(() => {
        const line = [...document.querySelectorAll('[data-slot=agility-said-line] [data-words]')]
          .find((node) => node.textContent === ${JSON.stringify(SAID)});
        if (!line) return null;
        line.scrollIntoView({ block: 'nearest' });
        const r = line.getBoundingClientRect();
        return { seen: r.height > 0 && r.left >= 0 && r.right <= innerWidth,
          cut: line.scrollWidth > line.clientWidth };
      })()`);
      assert.ok(await soon(async () => await see() !== null), 'the bar says so');
      assert.deepEqual(await see(), { seen: true, cut: false });
      const shot = process.env.AGILITY_EVIDENCE_DIR;
      if (shot) {
        const { writeFile } = await import('node:fs/promises');
        const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
        await writeFile(`${shot}/${id}-${width}.png`, Buffer.from(data, 'base64'));
      }
      await a.rest();
      await choose(a, id);
      await a.press('z', CTRL);
      assert.ok(await soon(async () => await stored(a, id, name) === theirs), 'one Undo brings the change back');
      await a.rest();
    }));
}

/** @param {Author} a */
async function underPress(a) {
  await sleep(90);
  await a.evaluate('new Promise(done => requestAnimationFrame(done))');
  assert.equal(await a.evaluate(`${a.block('h1')}.textContent`), MINE, 'the page still shows the field’s words');
  assert.equal(await stored(a, 'h1', 'heading'), TITLE, 'the heading has not been applied');
}

/** @type {Record<string, (a: Author, at: { x: number, y: number }) => Promise<void>>} */
const HANDS = {
  async mouse(a, at) {
    await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', buttons: 1,
      clickCount: 1 });
    await underPress(a);
    await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', clickCount: 1 });
  },
  async finger(a, at) {
    await a.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await underPress(a);
    await a.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  },
  async pen(a, at) {
    const more = { ...at, button: 'left', clickCount: 1, pointerType: 'pen' };
    await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...more, buttons: 1 });
    await underPress(a);
    await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...more });
  },
};
for (const width of [1440, 390]) for (const [hand, tap] of Object.entries(HANDS)) {
  test(`a ${hand} at ${width} px: what waits is kept when another block is pressed, or none`,
    { skip: !findChrome(), timeout: 120000 }, (t) => open(t, width, async (a) => {
      if (hand === 'finger') await a.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await choose(a, 'h2');
      await write(a, 'h2', 'anchor', 'second words');
      await choose(a, 'h1');
      await write(a, 'h1', 'anchor', 'opening hours');
      await write(a, 'h1', 'heading', MINE);
      const spot = (/** @type {string} */ find, /** @type {string} */ y) => a.evaluate(`(() => {
        const el = ${find}; el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect(); return { x: r.left + 12, y: ${y} }; })()`);
      await tap(a, await spot(a.block('p1'), 'r.top + Math.min(r.height / 2, 14)'));
      await a.react(400);
      assert.equal(await a.evaluate(`${EDITOR}.selected.join()`), 'p1');
      await a.closeText();
      await choose(a, 'h1');
      assert.deepEqual([await value(a, 'anchor'), await value(a, 'heading')], ['opening hours', MINE]);
      // The page's own margin, beside every block.
      await write(a, 'h1', 'heading', MINE);
      const bare = await a.evaluate(`(() => { ${a.block('p1')}.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = document.querySelector('[data-slot=agility-canvas]').getBoundingClientRect();
        const y = ${a.block('p1')}.getBoundingClientRect().top + 4;
        for (let x = r.left + 2; x < r.right; x += 4) {
          const at = document.elementFromPoint(x, y);
          if (at?.closest('[data-slot=agility-canvas]') && !at.closest('[data-block-id]')) return { x, y };
        } return null; })()`);
      if (bare) {
        await tap(a, bare);
        await a.react(400);
      }
      t.diagnostic(JSON.stringify({ bare, chosen: await a.evaluate(`${EDITOR}.selected.join()`) }));
      for (const [id, words] of [['h1', 'opening hours'], ['h2', 'second words']]) {
        await choose(a, id);
        assert.equal(await value(a, 'anchor'), words, id);
      }
      await a.rest();
    }));
}
