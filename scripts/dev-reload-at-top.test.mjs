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

const LONG = longArticle();
for (const [look, name, section] of /** @type {[Look, string, any][]} */ ([
  [[390, 'compact', 'light', 32], 'the starting page', undefined],
  [[390, 'compact', 'light', 32], 'a long article', LONG], [[390, 'compact', 'dark', 32], 'a long article', LONG],
  [[390, 'compact', 'light', 16], 'a long article', LONG], [[1440, 'wide', 'light', 16], 'a long article', LONG]])) {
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

// Chrome under test drops the size of the text it was given while a page is being left, and lays the old page out once
// more at 100 %. What is said takes less room then, and the page went up to its top with it and was left there. How
// far it came depended on the machine. So here the text changes first, and stays so for as long as it takes.
test('text of another size takes no author to the top, and a reload after it comes back to the same place', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { evaluate, send, wait, still, open } = await devLooks(t);
  await open([390, 'compact', 'light', 32], longArticle());
  const hang = `document.documentElement.style.getPropertyValue('--hang')`;
  const text = async (/** @type {number} */ size) => {
    const was = await evaluate(hang);
    await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: Math.round(size * 13 / 16) } });
    await wait(`getComputedStyle(document.documentElement).fontSize === '${size}px' && ${hang} !== '${was}'`);
    for (let i = 0; i < 4; i++) await still();
    return evaluate('Math.round(scrollY)');
  };
  for (const place of [5, 20]) {
    await evaluate(`scrollTo({ top: ${place}, behavior: 'instant' })`);
    await still();
    const seen = [await text(16), await text(32)];
    await evaluate('window.__before = true');
    await send('Page.reload');
    await wait(`!window.__before && document.readyState === 'complete' && ${EDITOR}?.readOnly === false
      && ${EDITOR}.style.minBlockSize === ''`);
    await still();
    await still();
    deepEqual([...seen, await evaluate('Math.round(scrollY)')], [place, place, place], `from ${place}: smaller text, `
      + 'the text as it was, and a reload');
  }
});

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
  await evaluate("sessionStorage.setItem('agility-canvas-asked:/', '1')");
  deepEqual(await reload(), ['auto', 900, null], 'the note goes, also where it was taken back in time');
  await evaluate("history.scrollRestoration = 'manual'");
  equal((await reload())[0], 'manual', 'another script asked for that one');
});
