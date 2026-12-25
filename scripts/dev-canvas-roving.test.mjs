// The canvas is one Tab stop with a roving tabindex: Tab enters on the selected (else first) block and the next Tab
// leaves; arrows, Home and End move focus between blocks and a key with nowhere to go changes nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inColumns } from '../test-support/column-draft.mjs';
import { DETAILS } from '../test-support/details.mjs';
import { ALT, EDITOR, keyboard, openEditor, until } from '../test-support/dev-editor-tab.mjs';

const CAPTURES = process.env.AGILITY_ROVING_CAPTURES;
const CANVAS = 'bp-agility [data-slot=agility-canvas]';
const PALETTE = '[data-slot=agility-block-popover] [data-slot=popover-trigger]';
const FILTER = '[data-slot=agility-block-palette] input';
const INSERT_QUOTE = '[data-template-id=quote] [data-slot=button]';
const FIELD = '[data-slot=agility-block-inspector]';
const STATE = `(() => {
  const canvas = document.querySelector(${JSON.stringify(CANVAS)}), el = document.activeElement;
  const blocks = [...canvas.querySelectorAll(':scope > [data-slot=agility-block]')];
  const css = getComputedStyle(el), { top, bottom } = el.getBoundingClientRect();
  return { ids: blocks.map((b) => b.dataset.blockId), active: el.dataset?.blockId ?? null,
    inCanvas: canvas.contains(el), stops: blocks.filter((b) => b.tabIndex === 0).map((b) => b.dataset.blockId),
    selected: blocks.filter((b) => b.ariaSelected === 'true').map((b) => b.dataset.blockId),
    ring: el.matches(':focus-visible') && css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0,
    shown: bottom > 0 && top < innerHeight, frame: canvas.dataset.frame };
})()`;

/** @param {Awaited<ReturnType<typeof openEditor>>} tab @param {ReturnType<typeof keyboard>['press']} press */
function driver(tab, press) {
  const state = () => tab.evaluate(STATE);
  /** Tabs from the page's start until a block has focus; the number of Tabs it took. */
  const enter = async () => {
    for (let i = 1; i < 80; i++) {
      await press('Tab');
      if ((await state()).active) return i;
    }
    assert.fail('Tab never reached a block');
  };
  /** Presses `key` on the focused block and checks focus went to `id`, selected, ringed and in view. */
  const go = async (/** @type {string} */ key, /** @type {string} */ id, modifiers = 0) => {
    await press(key, modifiers);
    const now = await state();
    assert.equal(now.active, id, `${key} focuses ${id}`);
    assert.deepEqual([now.stops, now.selected, now.ring, now.shown], [[id], [id], true, true], key);
    return now;
  };
  return { state, enter, go };
}

for (const width of [390, 1280]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`the canvas is one Tab stop and arrows rove between blocks at ${width} px in ${scheme} mode`,
      { timeout: 90000 }, async (t) => {
        const tab = await openEditor(t, width, scheme, inColumns, CAPTURES);
        const { press, counts } = keyboard(tab);
        const { state, enter, go } = driver(tab, press);
        const before = await tab.draft();
        await enter();
        const first = await state();
        const [h1, p1, img, a1] = first.ids;
        assert.equal(first.ids.length, 4);
        assert.deepEqual([first.active, first.stops, first.ring], [h1, [h1], true]);
        const name = await tab.evaluate('document.activeElement.ariaLabel');
        assert.deepEqual(await tab.ax(), { role: 'group', name, description: '1 of 4, selected' });
        await go('ArrowDown', p1);
        assert.equal((await tab.ax()).description, '2 of 4, selected');
        // Side by side only in the wide frame: Right and Left cross between paragraph and figure.
        if (first.frame === 'wide') {
          await go('ArrowRight', img);
          await go('ArrowLeft', p1);
        } else await go('ArrowRight', p1);
        await go('ArrowDown', img);
        await tab.shot('roving-focus');
        await go('End', a1);
        await go('ArrowDown', a1);
        await go('ArrowRight', a1);
        await go('Home', h1);
        await go('ArrowUp', h1);
        await go('ArrowLeft', h1);
        assert.equal((await tab.draft()).rev, before.rev, 'moving focus wrote nothing');
        const tabs = counts.tabs;
        await press('Tab');
        assert.equal((await state()).inCanvas, false, 'one Tab leaves the canvas');
        await press('Tab', 8);
        assert.equal((await state()).active, h1, 'Shift+Tab comes back to the roving block');
        t.diagnostic(`Tab stops in the canvas: 1 (was one per block); out and back: ${counts.tabs - tabs} Tab presses`);
      });
  }
}

test('a section with one block: every navigation key keeps focus on it and Tab leaves', { timeout: 90000 },
  async (t) => {
    const tab = await openEditor(t, 1280, 'light', (section) => {
      section.blocks = section.blocks.filter((/** @type {{ id: string }} */ b) => b.id === 'h1');
      for (const frame of Object.values(section.layout.frames)) {
        frame.places = { h1: frame.places.h1 };
      }
    }, CAPTURES);
    const { press } = keyboard(tab);
    const { state, enter, go } = driver(tab, press);
    const rev = (await tab.draft()).rev;
    await enter();
    assert.deepEqual((await state()).ids, ['h1']);
    assert.equal((await tab.ax()).description, '1 of 1, selected');
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) await go(key, 'h1');
    await tab.shot('one-block');
    assert.equal((await tab.draft()).rev, rev, 'no key wrote anything');
    await press('Tab');
    assert.equal((await state()).inCanvas, false);
  });

test('a long page of 19 blocks is still one Tab stop and End reaches the last block in view', { timeout: 90000 },
  async (t) => {
    const extra = Array.from({ length: 15 }, (_, i) =>
      ({ type: 'paragraph', id: `long-${i + 1}`, text: `Note ${i + 1}` }));
    const tab = await openEditor(t, 1280, 'light', (section) => { section.blocks.push(...extra); });
    const { press, counts } = keyboard(tab);
    const { state, enter, go } = driver(tab, press);
    const toFirst = await enter();
    assert.equal((await state()).ids.length, 19);
    await go('End', 'long-15');
    assert.equal((await tab.ax()).description, '19 of 19, selected');
    await press('Tab');
    assert.equal((await state()).inCanvas, false);
    t.diagnostic(`${toFirst} Tabs to the first block, then 1 Tab stop for 19 blocks (${counts.tabs} Tabs in all)`);
  });

test('keyboard journey: add a Quote, edit it, return, move it with Alt+ArrowUp, then Tab to the inspector',
  { timeout: 90000 }, async (t) => {
    const tab = await openEditor(t, 1280, 'light', undefined, CAPTURES);
    const { evaluate } = tab;
    const { counts, press } = keyboard(tab);
    const { state } = driver(tab, press);
    const active = (/** @type {string} */ selector) => evaluate(`document.activeElement.matches('${selector}')`);
    const tabTo = async (/** @type {string} */ selector) => {
      for (let i = 0; i < 80 && !(await active(selector)); i++) await press('Tab');
      assert.equal(await active(selector), true, `Tab reaches ${selector}`);
    };
    await tabTo(PALETTE);
    await press('Enter');
    assert.equal(await active(FILTER), true);
    for (const key of 'quote') await press(key);
    await tabTo(INSERT_QUOTE);
    await press('Enter');
    await tab.ready();
    assert.equal(await active('[data-slot=agility-text]'), true);
    const quote = await evaluate("document.activeElement.closest('[data-block-id]').dataset.blockId");
    assert.match(quote ?? '', /^quote/);
    const keys = await evaluate(`document.activeElement.closest('[data-block-id]')
      .getAttribute('aria-keyshortcuts').split(' ')`);
    for (const key of ['Enter', 'F2', 'Space', 'Alt+ArrowUp', 'Alt+ArrowDown', 'Shift+ArrowRight']) {
      assert.ok(keys.includes(key), key);
    }
    assert.match(await evaluate(`document.querySelector('${CANVAS}').ariaDescription`), /Alt with an arrow key/);
    assert.deepEqual((await state()).selected, [quote]);
    for (const key of 'Go.') await press(key, key === 'G' ? 8 : 0);
    await press('Escape');
    assert.equal((await state()).active, quote);
    const areaOf = async () => {
      const { section } = await tab.draft();
      return section.layout.frames[section.layout.frames.wide ? 'wide' : 'compact'].places[quote]?.area;
    };
    await until(async () => (await tab.draft()).section.blocks.some((b) => b.text === 'Go.'), 'the saved edit');
    const start = await areaOf();
    assert.ok(Array.isArray(start), 'the new Quote has a place to move');
    // A move waits for the save before it: the editor takes keys again once Undo is back.
    const undo = `[...document.querySelectorAll('bp-agility ui-toolbar [data-slot=button]')]
      .find((b) => b.textContent.trim() === 'Undo')`;
    await until(async () => await evaluate(`${EDITOR}.rev`) === (await tab.draft()).rev
      && await evaluate(`${undo}?.hasAttribute('data-disabled') === false`), 'the save to land');
    await press('ArrowUp', ALT);
    await until(async () => (await areaOf())?.[0] === start[0] - 1, 'Alt+ArrowUp to move the Quote up a row');
    assert.equal((await state()).active, quote, 'the moved Quote keeps focus');
    await tab.shot('moved-quote');
    const tabs = counts.tabs, total = counts.total;
    await press('Tab');
    assert.equal(await active('#check-skip [data-slot=button]'), true, 'the next Tab stop is Go to Check page');
    await press('Tab');
    assert.equal(await active('[data-slot=agility-panel-add] button'), true, 'then + Block after this one');
    // A dimmed one keeps its place in the order and lets Tab go on.
    for (const name of ['Move up', 'Move down']) {
      await press('Tab');
      assert.equal(await active(`.inspector ui-button[aria-label="${name}"] [data-slot=button]`), true, `then ${name}`);
    }
    await press('Tab');
    assert.equal(await active(DETAILS), true, 'then Details');
    await press('Enter');
    assert.equal(await active(`${FIELD} textarea[name=quote]`), true, 'which opens the fields and goes to the first');
    t.diagnostic(`whole journey: ${counts.tabs} Tabs / ${counts.total} keypresses; block to inspector: `
      + `${counts.tabs - tabs} Tabs / ${counts.total - total} keypresses`);
    assert.equal(counts.tabs - tabs, 5,
      'five Tabs and Enter reach the fields, past Go to Check page, + Block, Move up and Move down');
    assert.equal(counts.total - total, 6);
  });
