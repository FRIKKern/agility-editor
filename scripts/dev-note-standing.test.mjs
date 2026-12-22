// In Chrome: what must be fixed before the page can be published stands in the bar's place for words. The words after
// a move go before it, and then it comes back, and the page stays where it is all along.
import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { ALT, author } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const FIX = 'The picture has no description.';
const article = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  ...[1, 2, 3, 4].map(i => ({ id: 'p' + i, type: 'paragraph', text: `The lamp stands here, ${i}.` }))];

for (const width of [1440, 390]) {
  test(`what must be fixed comes back after a move, at ${width} px`, {
    timeout: 90000, skip: !findChrome(),
  }, async t => {
    const port = await freePort();
    ok(await startTestChrome(t, port));
    const a = await author(port, 'page', { width, blocks: article });
    t.after(() => a.close());
    /** Which of the two is seen, and where the page starts. */
    const seen = () => a.evaluate(`(() => {
      const shown = selector => document.querySelector(selector).getBoundingClientRect().width > 9;
      return { fix: shown('#draft-error'), note: shown('[data-slot=agility-key-note]'),
        top: Math.round(document.querySelector('[data-slot=agility-canvas]').getBoundingClientRect().top + scrollY) };
    })()`);
    a.server.answer({ change: draft => { draft.toFix = { text: FIX, blocks: [] }; } });
    await a.open('p1');
    await a.type(' More');
    await a.press('Escape');
    await a.rest();
    match(await a.said(), /^This must be fixed before the page can be published:\n/m);
    const before = await seen();
    equal(before.fix, true);
    await a.pressOn(a.block('p2'), 1, 5);
    await a.press('ArrowDown', ALT);
    await a.rest();
    const moved = await seen();
    equal(moved.note, true, 'the move is said');
    equal(moved.fix, false);
    equal(moved.top, before.top, 'the page stays where it is');
    await a.pressOn(a.block('p4'), 1, 5);
    await a.rest();
    const after = await seen();
    equal(after.note, false);
    equal(after.fix, true, 'it is back');
    equal(after.top, before.top);
  });
}
