// Five small things about the bar and its messages, in headless Chrome: a Reset that fails is told, and what the author
// does next is answered; in a low, wide window with large text no button is cut by the window's top; the last block
// isn't brought in under the row; and focus stays when the buttons that go to a block are changed.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, EDITOR } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const OPTIONS = { skip: !findChrome(), timeout: 120000 };
const BAR = `document.querySelector('bp-agility [data-slot=agility-bar]')`, TOP = `document.querySelector('.top')`;
/** What the bar's place for messages shows. */
const SHOWN = `[...document.querySelectorAll('[data-slot=agility-said-line] p')].filter((p) => p.checkVisibility())
  .map((p) => p.textContent).filter(Boolean)`;

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  test(`at ${look[0]} px a Reset that is refused is told, and the next thing the author does is answered`, OPTIONS,
    async (t) => {
      const tab = await devLooks(t), { evaluate, wait } = tab, { press } = keyboard(tab.send);
      await tab.open(look, longArticle(1));
      await evaluate(`(() => { const real = fetch; window.fetch = async (to, init) => String(to) === '/api/reset'
        ? Response.json({ error: 'The disk is full.' }, { status: 403 }) : real(to, init); })()`);
      await resetPage(evaluate, async (at) => {
        await evaluate(`document.querySelector('${at}').scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
        await tab.still();
        await tab.click(at);
      });
      await wait(`${SHOWN}.some((text) => text.startsWith('Could not reset'))`);
      await tab.shot('reset-failed');
      await evaluate(`${EDITOR}.focusBlock('p1-1')`);
      await press(' ');
      await tab.still();
      const shown = await evaluate(SHOWN);
      equal(shown.length, 1, JSON.stringify(shown));
      ok(!shown[0].startsWith('Could not'), shown[0]);
      await press('Escape');
    });
}

test('in a low, wide window with large text no button in the bar is cut by the window’s top', OPTIONS, async (t) => {
  const tab = await devLooks(t), { evaluate, send, still } = tab;
  // At this text size a window of 1440 px opens in Compact.
  await tab.open([1440, 'compact', 'light', 32], longArticle(2));
  for (const height of [450, 400, 350]) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height, deviceScaleFactor: 1, mobile: false });
    await evaluate(`scrollTo({ top: 0, behavior: 'instant' })`);
    await still();
    // A bar that scrolls away is cut on its way out, as it should be. So look just past it, and further down.
    const past = Math.ceil(await evaluate(`${BAR}.getBoundingClientRect().bottom + scrollY`)) + 20;
    for (const y of [0, past, 900]) {
      await evaluate(`scrollTo({ top: ${y}, behavior: 'instant' })`);
      await still();
      const cut = await evaluate(`[...${BAR}.querySelectorAll('button, [data-slot=button]')]
        .filter((node) => node.checkVisibility()).map((node) => node.getBoundingClientRect())
        .filter(({ top, bottom }) => top < 0 && bottom > 0).map(({ top }) => Math.round(top))`);
      deepEqual(cut, [], `${height} px high, scrolled ${y}: a button starts above the window`);
    }
    await tab.shot(`low-window-${height}`);
  }
});

test('the last block that is left is not brought in under the row at the top', OPTIONS, async (t) => {
  const tab = await devLooks(t), { evaluate, send, wait, still } = tab;
  for (const look of /** @type {Look[]} */ ([[390, 'compact', 'light', 16], [768, 'wide', 'light', 16]])) {
    await tab.open(look, longArticle(1));
    await evaluate(`${EDITOR}.focusBlock('p1-1')`);
    for (;;) {
      const [id, left] = await evaluate(`(() => { const { blocks } = ${EDITOR}.section;
        return [blocks.find(({ id }) => id !== 'p1-1')?.id, blocks.length]; })()`);
      if (!id) break;
      await evaluate(`${EDITOR}.select(['${id}']); ${EDITOR}.deleteBlock()`);
      await wait(`${EDITOR}.section.blocks.length < ${left} && !${EDITOR}.readOnly`);
    }
    const choose = async () => {
      await evaluate(`${EDITOR}.select([]); scrollTo({ top: 0, behavior: 'instant' })`);
      await still();
      await evaluate(`${EDITOR}.select(['p1-1'])`);
      await still();
      await still();
    };
    await choose();
    // A window about 550 px high: the form is so short of room that the block would end in the middle of the row.
    const height = await evaluate(`(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect(), px = parseFloat;
      const style = getComputedStyle(document.querySelector('.inspector'));
      const form = box('[data-slot=agility-block-inspector]').height + px(style.paddingTop) + px(style.paddingBottom)
        + px(style.borderTopWidth) + px(style.marginTop);
      const short = box('[data-block-id=p1-1]').top + scrollY - 8 - ${TOP}.getBoundingClientRect().height / 2;
      return Math.round(box('bp-agility').bottom + scrollY + form - short); })()`);
    await send('Emulation.setDeviceMetricsOverride', { width: look[0], height, deviceScaleFactor: 1, mobile: false });
    await still();
    await choose();
    const [block, bar] = await evaluate(`[document.querySelector('[data-block-id=p1-1]').getBoundingClientRect().top,
      ${TOP}.getBoundingClientRect().bottom]`);
    await tab.shot('last-block');
    ok(block >= bar - 0.5, `at ${look[0]} × ${height} px the block starts at ${block}, the row ends at ${bar}`);
  }
});

test('focus stays on a “Go to …” button that is still offered, and goes to the first when its own is gone', OPTIONS,
  async (t) => {
    const tab = await devLooks(t), { evaluate, still } = tab;
    await tab.open([1440, 'wide', 'light', 16]);
    await evaluate(`(async () => {
      const { createSaveState } = await import('/src/chrome/standalone-save-state.js');
      const region = document.body.appendChild(document.createElement('p'));
      const retry = document.body.appendChild(document.createElement('ui-button'));
      const page = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'their-page',
        tabIndex: -1, selected: [], focusBlock: () => false }));
      const state = createSaveState(page, retry, region);
      window.save = (...names) => { state.start('save'); state.succeeded(names.length
        ? { text: 'Too long.', blocks: names.map((name) => ({ id: name, name })) } : undefined); };
      window.at = () => document.activeElement?.textContent || document.activeElement?.id;
      save('Title', 'Second');
    })()`);
    await still();
    await evaluate(`[...document.querySelectorAll('[data-slot=agility-go-to-fix] [data-slot=button]')].at(-1).focus()`);
    equal(await evaluate('at()'), 'Go to Second');
    deepEqual(await evaluate(`[['Title', 'Second', 'Third'], ['Fourth'], []].map((names) => { save(...names);
      return at(); })`), ['Go to Second', 'Go to Fourth', 'their-page']);
  });
