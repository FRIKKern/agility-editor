// In Chrome, with a finger: words in a panel field that wait because of a mistake there are kept when the press chooses
// another block, or none. test/panel-words-stay.test.mjs has the other ways a block can change under such words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { field } from '../test-support/details.mjs';
import { author, CTRL, ONE, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

/** @typedef {import('../test-support/text-owner-author.mjs').Author} Author */
const PANEL = '[data-slot=agility-block-inspector]', MINE = 'Words from the panel';
const blocks = () => [{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
  { id: 'photo', type: 'figure', src: START_IMAGE, alt: 'A dark shape', caption: 'Dusk' },
  { id: 'go', type: 'action', label: 'Read on', href: 'https://example.org/' },
  { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO },
  { id: 'h2', type: 'heading', level: 2, heading: 'Second' }];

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

/** @param {Author} a */
async function underPress(a) {
  await sleep(90);
  await a.evaluate('new Promise(done => requestAnimationFrame(done))');
  assert.equal(await a.evaluate(`${a.block('h1')}.textContent`), MINE, 'the page still shows the field’s words');
  assert.equal(await stored(a, 'h1', 'heading'), TITLE, 'the heading has not been applied');
}

/** @type {Record<string, (a: Author, at: { x: number, y: number }) => Promise<void>>} */
const HANDS = {
  async finger(a, at) {
    await a.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await underPress(a);
    await a.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  },
};
for (const [width, hand, tap] of /** @type {const} */ ([[390, 'finger', HANDS.finger]])) {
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
