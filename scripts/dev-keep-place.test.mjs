// After a reload the author is where they were, in a long article in headless Chrome at 1440 and 390 px: with pictures
// of unknown size above, with a server slow to answer, and never against the author's own scroll or an address with a
// # in it. With AGILITY_EVIDENCE_DIR set it saves keep-place-<when>-<look>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { gate, PLACE, reader } from '../test-support/reload-reader.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();

for (const [when, delay, look] of /** @type {[string, object, Look][]} */ ([
  ['at once', {}, [1440, 'wide', 'light', 16]], ['slow pictures', { picture: 900 }, [1440, 'wide', 'light', 16]],
  ['a slow start', { page: 3000, picture: 300 }, [390, 'compact', 'light', 16]],
  ['pictures in parts', { parts: true }, [1440, 'wide', 'light', 16]]])) {
  test(`at ${lookName(look)} a reload keeps the place: ${when}`, { skip, timeout: 120000 }, async (t) => {
    const me = await reader(t, look), before = await me.evaluate(PLACE);
    await me.shot(`keep-place-before`);
    Object.assign(me.late, delay);
    for (const turn of [1, 2]) {
      await me.reload();
      const after = await me.ready();
      console.log(`PLACE ${lookName(look)} ${when} ${turn}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
      ok(Math.abs(after.block - before.block) <= 2, `${turn}: ${before.block} before, ${after.block} after`);
    }
    equal(await me.evaluate(`${EDITOR}.style.minBlockSize`), '', 'nothing is left behind');
    await me.shot(`keep-place-${when.replaceAll(' ', '-')}`);
  });
}

for (const look of /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]])) {
  for (const [how, late] of /** @type {const} */ ([['all at once', {}], ['in parts', { parts: true }],
    ['the last one fails', { broken: true }]])) test(`at ${lookName(look)} a reload never moves the words ${''
  }of an author who has scrolled: ${how}`, { skip, timeout: 120000 }, async (t) => {
    const me = await reader(t, look), { evaluate, send } = me, { y } = await evaluate(PLACE);
    const wheel = (/** @type {number} */ deltaY) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200,
      y: 300, deltaX: 0, deltaY });
    const page = gate(), picture = gate();
    Object.assign(me.late, { page: page.kept, picture: picture.kept });
    await me.reload();
    // The browser has put the author back, on a canvas not drawn yet.
    await me.wait(`Math.round(scrollY) === ${y}`);
    equal(await evaluate("!!document.querySelector('[data-slot=agility-block]')"), false);
    await wheel(-20000);
    await me.wait('scrollY === 0');
    page.open();
    picture.open();
    equal((await me.ready()).y, 0, 'the top, where the author went');
    // Down again, and the pictures are still on their way as the author scrolls: no later move of the page.
    await evaluate(`scrollTo({ top: ${y}, behavior: 'instant' })`);
    await me.still();
    const again = gate();
    Object.assign(me.late, { page: 0, picture: again.kept, ...late });
    await me.reload();
    await me.wait(`${EDITOR}?.readOnly === false && Math.round(scrollY) === ${y}`);
    await wheel(-300);
    await me.wait(`Math.round(scrollY) === ${y - 300}`);
    await me.still();
    // The pictures above make the page longer. What counts is where the words stand in the window.
    const read = await evaluate(PLACE);
    again.open();
    const after = await me.ready('broken' in late ? 2 : 3);
    console.log(`WORDS ${lookName(look)} ${how}: ${JSON.stringify(read)} -> ${JSON.stringify(after)}`);
    ok(Math.abs(after.block - read.block) <= 2, `${read.block} before the pictures, ${after.block} after`);
  });
}

test('an address with a # finds its own place, and a new visit opens at the top', {
  skip, timeout: 60000,
}, async (t) => {
  const me = await reader(t, [1440, 'wide', 'light', 16]), { evaluate, send } = me;
  me.late.page = 1000;
  const held = `[${EDITOR}.style.minBlockSize, scrollY]`;
  for (const path of ['/#proof-status', '/']) {
    await send('Page.navigate', { url: 'about:blank' });
    await me.wait("location.href === 'about:blank'");
    await send('Page.navigate', { url: new URL(path, me.url).href });
    await me.wait(`!!${EDITOR} && document.readyState === 'complete'`);
    if (path === '/') deepEqual(await evaluate(held), ['', 0]);
    else {
      await me.ready();
      await me.reload();
      equal((await evaluate(held))[0], '');
    }
  }
});
