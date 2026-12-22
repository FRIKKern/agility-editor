// A reload brings the author back to where they were, also with 200 % text on a phone: to the top of the page, a little
// down, and in the middle of a long article, three times in a row. The browser finds that place itself, except the top:
// there it once came back 112 or 304 px down, past the header, so the page sees to that (keep-place.js). At no time is
// a page left at its top shown further down. A first visit opens at the top.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
/** The furthest down the page was in any frame since it began to load. */
const LOW = `window.__low = 0; { const look = () => { window.__low = Math.max(window.__low, scrollY);
  requestAnimationFrame(look); }; requestAnimationFrame(look); }`;
const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';

for (const look of /** @type {Look[]} */ ([[390, 'compact', 'light', 32], [390, 'compact', 'dark', 32],
  [390, 'compact', 'light', 16], [1440, 'wide', 'light', 16]])) {
  for (const [name, section] of /** @type {const} */ ([['the starting page', undefined], ['a long article',
    longArticle()]])) {
    test(`${name} at ${lookName(look)}: a reload comes back to the same place`, {
      skip: !findChrome(), timeout: 120000,
    }, async (t) => {
      const { evaluate, send, wait, still, open, click } = await devLooks(t);
      await send('Page.addScriptToEvaluateOnNewDocument', { source: LOW });
      await open(look, section);
      equal(await evaluate('scrollY'), 0, 'a first visit opens at the top');
      for (const place of section ? [0, 1, 5, 20, 40, 60, 900] : [0]) {
        await evaluate(`scrollTo({ top: ${place}, behavior: 'instant' })`);
        await still();
        for (const turn of [1, 2, 3]) {
          await evaluate('window.__before = true');
          await send('Page.reload');
          await wait(`!window.__before && document.readyState === 'complete' && ${EDITOR}?.readOnly === false
            && ${EDITOR}.style.minBlockSize === '' && history.scrollRestoration === 'auto'`);
          await still();
          await still();
          const y = await evaluate('scrollY');
          ok(Math.abs(y - place) <= 1, `from ${place}, reload ${turn}: came back to ${y}`);
          if (!place) equal(await evaluate('window.__low'), 0, `reload ${turn}: it was shown further down on its way`);
        }
      }
      // From the top, a press on Email right after a reload lands on it.
      if (section) return;
      await click(EMAIL);
      await wait(`!!document.querySelector('#mail-preview iframe')?.srcdoc`);
    });
  }
}

test('a request left with the browser is taken back as the page opens, and somebody else\'s stays', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, send, wait, still, open } = await devLooks(t);
  await open([390, 'compact', 'light', 32], longArticle());
  const reload = async () => {
    await evaluate('window.__before = true');
    await send('Page.reload');
    await wait(`!window.__before && document.readyState === 'complete' && ${EDITOR}?.readOnly === false
      && ${EDITOR}.style.minBlockSize === ''`);
    await still();
    await still();
    return evaluate(`[history.scrollRestoration, Math.round(scrollY),
      sessionStorage.getItem('agility-canvas-asked:/')]`);
  };
  // As after a page left before it was done, when taking it back came too late.
  await evaluate(`scrollTo({ top: 900, behavior: 'instant' }); sessionStorage.setItem('agility-canvas-asked:/', '1');
    history.scrollRestoration = 'manual'`);
  await still();
  equal((await reload())[0], 'auto');
  await evaluate("scrollTo({ top: 900, behavior: 'instant' })");
  await still();
  deepEqual(await reload(), ['auto', 900, null], 'and the browser finds the way again');
  await evaluate("history.scrollRestoration = 'manual'");
  equal((await reload())[0], 'manual', 'another script asked for that one');
  // The note is good for one opening, also where there was nothing to take back.
  await evaluate("history.scrollRestoration = 'auto'; sessionStorage.setItem('agility-canvas-asked:/', '1')");
  deepEqual((await reload()).filter((_, i) => i !== 1), ['auto', null]);
  await evaluate("history.scrollRestoration = 'manual'");
  equal((await reload())[0], 'manual', 'and what is asked for later stays');
});
