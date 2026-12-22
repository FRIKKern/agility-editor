// Where the page takes the author on purpose, in a long article on a phone at 200 % text: the result of Check page,
// Show on a problem, Back to Proof, and a page changed elsewhere. What took focus is in the window, and no strip lies
// over it. Publish request has its own test (dev-publish-focus.test.mjs).
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';
import { CHECK, EDITOR, PAINT } from './lib/keyboard-journey.mjs';

const SHOW = ['[data-slot=button][aria-label^=Show]', '[aria-label^=Show] [data-slot=button]']
  .map((show) => `#proof-surfaces ${show}, #proof-issues ${show}`).join(', ');
const BACK = '[data-slot=agility-difference-return]:not([hidden]) [data-slot=button]';
const SEEN = `(() => {
  const el = document.activeElement, { top, bottom } = el.getBoundingClientRect();
  const strip = document.querySelector('[data-slot=agility-pinned-bar]');
  const over = strip?.checkVisibility() ? strip.getBoundingClientRect().bottom : 0;
  const block = document.querySelector('[data-slot=agility-block][aria-selected=true]')?.getBoundingClientRect();
  return { name: el.id || el.getAttribute('aria-label') || el.name || el.localName, top: Math.round(top),
    bottom: Math.round(bottom), over, high: innerHeight, block: block && Math.round(block.top),
    held: !!el.closest('[data-slot=agility-bar], .top') };
})()`;

for (const [width, height] of [[320, 568], [390, 844]]) {
  test(`at ${width} × ${height} and 200 % text nothing lies over what the page brings the author to`, {
    skip: !findChrome(), timeout: 180000,
  }, async (t) => {
    const { blocks, layout: { frames } } = longArticle();
    const list = blocks.map((block) => ({ ...block, wide: frames.wide.places[block.id].area,
      compact: frames.compact.places[block.id].area }));
    // A link with no address in the middle: a problem with a Show.
    const at = list.findIndex(({ id }) => id === 'l5');
    list[at] = /** @type {any} */ ({ id: 'l5', type: 'action', label: 'Read the guide', wide: list[at].wide,
      compact: list[at].compact });
    const look = await lookTab(t, /** @type {any} */ (list), undefined, { prove });
    const { evaluate, send } = look, { press } = keyboard(look);
    await look.view(width, 'light', height);
    await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await look.open('/', `${EDITOR}?.readOnly === false`, 'light');
    /** @type {string[]} */ const wrong = [];
    const read = async (/** @type {string} */ step) => {
      for (let i = 0; i < 3; i++) await evaluate(PAINT);
      const seen = await evaluate(SEEN);
      console.log(`ASKED ${width} ${step} ${JSON.stringify(seen)}`);
      const covered = seen.over && !seen.held && seen.top < seen.over && seen.bottom > 0;
      if (covered || seen.bottom <= 0 || seen.top >= seen.high) wrong.push(`${step}: ${JSON.stringify(seen)}`);
      return seen;
    };
    await evaluate(`${query(CHECK)}.focus()`);
    await press('Enter');
    await until(() => evaluate("document.activeElement?.id"), (id) => id === 'proof-status');
    const result = await read('Check page');
    ok(result.top >= 0, 'the start of the result is in the window');
    await until(() => evaluate(`!!${query(SHOW)}`), Boolean);
    await evaluate(`${query(SHOW)}.focus()`);
    await press('Enter');
    await until(() => evaluate(`!!${query(BACK)}?.checkVisibility()`), Boolean);
    const shown = await read('Show');
    ok(shown.block >= shown.over, `the block it shows starts at ${shown.block}, the strip ends at ${shown.over}`);
    await evaluate(`${query(BACK)}.focus()`);
    await press('Enter');
    await until(() => evaluate(`!!document.activeElement?.closest('[aria-labelledby=proof-label]')`), Boolean);
    await read('Back to Proof');
    // Another tab saves; this one's next edit is refused.
    const url = new URL('/api/draft', await evaluate('location.href'));
    const draft = await (await fetch(url)).json();
    equal((await fetch(url, { method: 'PUT', body: JSON.stringify({ ...draft, section: { ...draft.section } }) }))
      .status, 200);
    await evaluate(`${EDITOR}.focusBlock('p5-3')`);
    await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'p9-1', set: { text: 'Mine' } }, 'Changed words')`);
    await until(() => evaluate("document.activeElement?.id"), (id) => id === 'draft-error');
    await read('A page changed elsewhere');
    equal(wrong.join('\n'), '');
  });
}
