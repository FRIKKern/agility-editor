// Words chosen in an open paragraph, a visit to another tab or window to copy something, and Ctrl+V back in the text:
// what was chosen is gone and the rest stays. In a real Chrome, over its own clipboard. For the tab the page is really
// left. A headless Chrome takes no focus from a page for another window, so there the events of it are played.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { copyElsewhere, pasteKey } from '../test-support/other-window.mjs';
import { PAGES } from '../test-support/pasted-pages.mjs';
import { CTRL, writing } from '../test-support/rich-writing.mjs';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { findChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 90000 };
const RUNS = [{ text: 'Read ' }, { text: 'the guide', italic: true, href: 'https://example.org/guide' },
  { text: ' first.' }];
const { words: [first, ...more] } = PAGES.Word, last = more.at(-1), middle = more.slice(0, -1);

/** @typedef {Awaited<ReturnType<typeof writing>>} Page */
/** How the words are chosen, and what must be there after the paste.
 * @type {Record<string, [(page: Page) => Promise<unknown>, string[]]>} */
const CHOSEN = {
  'the whole paragraph, with Ctrl+A': [({ press }) => press('a', CTRL), [first, ...middle, last]],
  'the whole paragraph, with Shift+Home': [async ({ move }) => { await move('End', 1); await move('Home', 1, SHIFT); },
    [first, ...middle, last]],
  'a part in italic and in a link': [async ({ move }) => {
    await move('End', 1);
    await move('ArrowLeft', ' first.'.length);
    await move('ArrowLeft', 'guide'.length, SHIFT);
  }, [`Read the ${first}`, ...middle, `${last} first.`]],
};
const read = (/** @type {any[]} */ blocks) => blocks.filter((block) => block.type === 'paragraph').map((block) =>
  block.text ?? block.content.blocks.flatMap((/** @type {any} */ each) => each.content.map(
    (/** @type {any} */ run) => run.text)).join(''));

/** What a page meets when its window loses focus and gets it back: the element keeps its place, and no other gets it. */
const LOSE = `(() => { const at = document.activeElement; document.hasFocus = () => false;
  at.dispatchEvent(new FocusEvent('blur')); at.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  window.dispatchEvent(new FocusEvent('blur')); })()`;
const REGAIN = `(() => { const at = document.activeElement; delete document.hasFocus;
  window.dispatchEvent(new FocusEvent('focus')); at.dispatchEvent(new FocusEvent('focus'));
  at.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); })()`;

/** Pastes over what is chosen, saves, and takes the paste back. @param {Page} page @param {string[]} want
 * @param {'tab' | 'window'} [where] */
async function pastedOver(page, want, where) {
  const { evaluate, press, saved } = page, before = (await saved()).blocks;
  const url = new URL('/live', await evaluate('location.href')).href;
  if (where) {
    await evaluate(`(() => { window.left = 0;
      window.addEventListener('blur', (ev) => { if (ev.target === window) window.left++; });
      document.addEventListener('visibilitychange', () => { window.left++; }); })()`);
    if (where === 'window') await evaluate(LOSE);
    await copyElsewhere(page, url, PAGES.Word, where);
    if (where === 'window') await evaluate(REGAIN);
    assert.ok(await evaluate('window.left > 0'), 'the page was really left');
  }
  await pasteKey(press);
  await press('Escape');
  await until(async () => JSON.stringify(await saved()).includes('tide table'), 'the pasted words');
  assert.deepEqual(read((await saved()).blocks), want);
  await until(() => evaluate(`!${EDITOR}.readOnly`), 'the save');
  assert.ok(await evaluate(`${EDITOR}.undo()`));
  await page.settled(JSON.stringify(before));
}

for (const where of /** @type {const} */ (['tab', 'window']))
  for (const [how, [choose, want]] of Object.entries(CHOSEN))
    test(`pasted over ${how}, after a visit to another ${where}`, options, async (t) => {
      const page = await writing(t, 1440, 'light', { content: portableParagraph(RUNS) });
      await page.loaded();
      await page.open(3);
      await choose(page);
      await pastedOver(page, want, where);
    });

// The shared editor gives a paragraph that was typed anew its own id a quarter of a second after the last key. Its
// rule for a fresh document (restingSelection) then takes Ctrl+A's choice away, with or without a visit elsewhere, and
// in a page without Agility too. The fix belongs there, so this waits for its next file and never counts as passed.
test('pasted over words just typed over the whole paragraph, with Ctrl+A', {
  ...options, todo: 'waits for the shared editor: Ctrl+A is undone 250 ms after typing',
}, async (t) => {
  const page = await writing(t, 1440, 'light', { content: portableParagraph(RUNS) }), { press, type, evaluate } = page;
  await page.loaded();
  await copyElsewhere(page, new URL('/live', await evaluate('location.href')).href, PAGES.Word);
  await page.open(3);
  await press('a', CTRL);
  await type('Old words');
  await press('a', CTRL);
  await sleep(600);
  await pastedOver(page, [first, ...middle, last]);
});
