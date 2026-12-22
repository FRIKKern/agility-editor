// A reload brings the author back to where they were, also with 200 % text on a phone: to the top of the page, a little
// down, and in the middle of a long article, three times in a row. The browser finds that place itself, and the room
// the bar keeps at the window's top once took it 304 px past the header (keep-place.js).
// A first visit opens at the top.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const PAD = 'parseFloat(document.documentElement.style.scrollPaddingTop) || 0';
const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';

for (const look of /** @type {Look[]} */ ([[390, 'compact', 'light', 32], [390, 'compact', 'light', 16],
  [1440, 'wide', 'light', 16]])) {
  for (const [name, section] of /** @type {const} */ ([['the starting page', undefined], ['a long article',
    longArticle()]])) {
    test(`${name} at ${lookName(look)}: a reload comes back to the same place`, {
      skip: !findChrome(), timeout: 120000,
    }, async (t) => {
      const { evaluate, send, wait, still, open, click } = await devLooks(t);
      await open(look, section);
      equal(await evaluate('scrollY'), 0, 'a first visit opens at the top');
      for (const place of section ? [0, 40, 900] : [0]) {
        await evaluate(`scrollTo({ top: ${place}, behavior: 'instant' })`);
        await still();
        for (const turn of [1, 2, 3]) {
          await evaluate('window.__before = true');
          await send('Page.reload');
          await wait(`!window.__before && document.readyState === 'complete' && ${EDITOR}?.readOnly === false
            && !document.documentElement.hasAttribute('data-returning')`);
          await still();
          await still();
          const y = await evaluate('scrollY');
          ok(Math.abs(y - place) <= 1, `from ${place}, reload ${turn}: came back to ${y}`);
          ok(await evaluate(PAD) > 40, 'the bar keeps its room again');
        }
      }
      // From the top, a press on Email right after a reload lands on it.
      if (section) return;
      await click(EMAIL);
      await wait(`!!document.querySelector('#mail-preview iframe')?.srcdoc`);
    });
  }
}
