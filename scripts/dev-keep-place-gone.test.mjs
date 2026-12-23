// What a reload does when there is no place to go back to, in headless Chrome at 1440 and 390 px: an empty page and one
// that couldn't be loaded say so in the window, with no blank canvas. And whose height is kept, and when none is. With
// AGILITY_EVIDENCE_DIR set it saves keep-place-<what>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { gate, PLACE, reader } from '../test-support/reload-reader.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  for (const what of ['an empty page', 'a page that could not be loaded']) {
    test(`at ${lookName(look)} a reload to ${what} shows the author what it says`, {
      skip, timeout: 120000,
    }, async (t) => {
      const me = await reader(t, look), { evaluate } = me, empty = what === 'an empty page';
      const words = empty ? '[data-slot=agility-canvas-empty]' : '#draft-error';
      if (empty) {
        const { section, fields } = await me.draft();
        section.blocks = [];
        for (const frame of Object.values(section.layout.frames)) /** @type {any} */ (frame).places = {};
        const put = await fetch(new URL('/api/draft', me.server.url), { method: 'PUT',
          body: JSON.stringify({ section, fields }) });
        equal(put.status, 200);
      }
      const page = gate();
      Object.assign(me.late, { page: page.kept, fails: !empty });
      await me.reload();
      await me.still();
      page.open();
      await me.wait(`!!document.querySelector('${words}')?.textContent.trim()`);
      await me.wait(`${EDITOR}.style.minBlockSize === ''`);
      await me.still();
      const seen = await evaluate(`(() => { const r = document.querySelector('${words}').getBoundingClientRect();
        return { y: Math.round(scrollY), top: Math.round(r.top), bottom: Math.round(r.bottom), high: innerHeight,
          page: document.documentElement.scrollHeight, editor: ${EDITOR}.offsetHeight }; })()`);
      console.log(`NOTHING ${lookName(look)} ${what}: ${JSON.stringify(seen)}`);
      await me.shot(`keep-place-${empty ? 'empty' : 'failed'}`);
      ok(seen.top >= 0 && seen.bottom <= seen.high, `the words are in the window: ${seen.top} to ${seen.bottom}`);
      ok(seen.editor < seen.high, `no blank canvas is left: ${seen.editor} px`);
      equal(await evaluate(`${EDITOR}.style.minBlockSize`), '');
    });
  }
}

test('a height is kept for its own address and the width the page opens with, and never when storage is full', {
  skip, timeout: 120000,
}, async (t) => {
  const me = await reader(t, [1440, 'wide', 'light', 16]), { evaluate, send } = me;
  const kept = () => evaluate(`Object.fromEntries(Object.entries(sessionStorage)
    .filter(([key]) => key.startsWith('agility-canvas-height')).map(([key, value]) => [key, JSON.parse(value)]))`);
  await me.reload();
  await me.ready();
  const first = await kept();
  deepEqual(Object.keys(first), ['agility-canvas-height:/']);
  const { wide, high, down } = first['agility-canvas-height:/'];
  ok(wide === 1440 && high > 5000 && down > 1000, JSON.stringify(first));
  // A phone's width is chosen: the article is higher than the page opens with.
  await evaluate(`[...document.querySelectorAll('[data-slot=agility-viewport-tools] [role=radio]')]
    .find((item) => item.textContent.trim() === '375 px').click()`);
  await me.wait(`document.querySelector('[data-slot=agility-canvas]').dataset.viewport === '375'`);
  await me.reload();
  await me.ready();
  const chosen = (await kept())['agility-canvas-height:/'];
  deepEqual(Object.keys(chosen), ['wide', 'down'], 'no height after a chosen width, only how far down');
  // The next reload keeps one again, and a full storage then takes it away.
  await me.reload();
  await me.ready();
  ok((await kept())['agility-canvas-height:/'].high > 5000);
  await evaluate(`Storage.prototype.setItem = () => { throw new DOMException('Full.', 'QuotaExceededError'); }`);
  await me.reload();
  await me.ready();
  deepEqual(await kept(), {}, 'nothing at all after a full storage');
  // Another address has a height of its own.
  await evaluate('sessionStorage.clear()');
  await send('Page.navigate', { url: new URL('/?other', me.url).href });
  await me.wait(`location.search === '?other' && ${EDITOR}?.readOnly === false`);
  ok(!('agility-canvas-height:/?other' in await kept()));
});

/** The longest wait ends when the test says so, not by the clock: `limits` holds what would run after 10 s. */
const LIMITS = `window.limits = []; { const real = setTimeout; window.setTimeout = (then, ms, ...rest) => {
  if (ms !== 10000) return real(then, ms, ...rest);
  limits.push(then); return 0; }; }`;

test('a page that answers after the longest wait opens at the top, and keeps its height for the next reload', {
  skip, timeout: 120000,
}, async (t) => {
  const me = await reader(t, [1440, 'wide', 'light', 16]), { evaluate, send } = me, page = gate();
  const held = `[${EDITOR}.style.minBlockSize !== '', scrollY > 1000, ${EDITOR}.readOnly, limits.length]`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: LIMITS });
  me.late.page = page.kept;
  await me.reload();
  await me.wait('scrollY > 1000');
  await me.still();
  deepEqual(await evaluate(held), [true, true, true, 1], 'the height is kept while the page is on its way');
  await evaluate('limits[0]()');
  await me.still();
  deepEqual(await evaluate(held), [false, false, true, 1], 'and goes after the longest wait');
  equal(await evaluate('scrollY'), 0);
  await evaluate('sessionStorage.clear()');
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  page.open();
  equal((await me.ready()).y, 0);
  me.late.page = 0;
  await me.reload();
  await me.ready();
  ok(await evaluate("JSON.parse(sessionStorage.getItem('agility-canvas-height:/')).high > 5000"));
});

test('in a window that draws no frames, as a hidden one, the height goes after the longest wait', {
  skip, timeout: 120000,
}, async (t) => {
  const me = await reader(t, [1440, 'wide', 'light', 16]), { evaluate, send } = me, picture = gate();
  const { block } = await evaluate(PLACE), kept = `${EDITOR}.style.minBlockSize !== ''`;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: LIMITS });
  me.late.picture = picture.kept;
  await me.reload();
  await me.wait(`${EDITOR}?.readOnly === false && scrollY > 1000 && limits.length === 2`);
  await me.still();
  await evaluate('window.frames_ = requestAnimationFrame; window.requestAnimationFrame = () => 0; true');
  picture.open();
  await me.wait(`${PLACE}.images === 3`);
  equal(await evaluate(kept), true, 'no frame has come');
  await evaluate('limits[1]()');
  equal(await evaluate(kept), false, 'nothing is left behind');
  await evaluate('window.requestAnimationFrame = frames_; true');
  const after = await me.ready();
  ok(Math.abs(after.block - block) <= 2, `${block} before, ${after.block} after`);
});
