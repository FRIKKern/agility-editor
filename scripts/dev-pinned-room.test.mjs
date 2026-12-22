// The strip at the window's top and the room made for it, in headless Chrome: a press that never ends in the page
// leaves none behind, room is made only while it shows, a chosen block too tall for the room starts just below it, and
// a window too short for it has none.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { block, EDITOR, STOP, writer } from '../test-support/pinned-tools.mjs';
import { findChrome } from './lib/chrome.mjs';
import { startPage } from './lib/start-page.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const WIDE = /** @type {Look} */ ([1440, 'wide', 'light', 16]);
const PHONE = /** @type {Look} */ ([390, 'compact', 'light', 16]);
const LARGE = /** @type {Look} */ ([390, 'compact', 'light', 32]);
const PAD = "document.documentElement.style.getPropertyValue('scroll-padding-block-start')";

for (const look of [WIDE, PHONE]) {
  test(`at ${lookName(look)} a press that never ends in the page leaves no strip behind`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await writer(t, look), { evaluate, send } = me;
    const start = await me.see();
    /** @type {string[]} */ const wrong = [];
    for (const how of ['another window', 'a context menu', 'outside the window']) {
      await me.choose('p5-3');
      const { left, right, top, bottom } = (await me.see()).tools.add;
      const x = (left + right) / 2, y = (top + bottom) / 2, button = how === 'a context menu' ? 'right' : 'left';
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
      // The page hears nothing of the release: the window loses focus, or the pointer comes back with no button down.
      if (how === 'another window') await evaluate("window.dispatchEvent(new Event('blur'))");
      if (how === 'outside the window') await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: y + 300 });
      await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
      await me.settle();
      const seen = await me.see();
      if (seen.strip) wrong.push(`${how}: the strip lies over the header`);
      else if (JSON.stringify(seen.tools) !== JSON.stringify(start.tools)) {
        wrong.push(`${how}: a control is out of place`);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: y + 300, button, clickCount: 1 });
      await me.press('Escape');
      await me.settle();
    }
    equal(wrong.join('\n'), '');
  });
}

for (const look of [WIDE, PHONE, LARGE]) {
  test(`at ${lookName(look)} room is made for the strip only while it shows`, { skip, timeout: 120000 }, async (t) => {
    const me = await writer(t, look), { evaluate, press } = me;
    await me.settle();
    equal(await evaluate(PAD), '', 'none at the top of the page');
    await me.choose('p5-3');
    const { over } = await me.see();
    equal(await evaluate(PAD), `${over + 8}px`, 'the strip and a ring while it shows');
    await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
    await me.settle();
    equal(await evaluate(PAD), '', 'none once it is gone');
  });

  test(`at ${lookName(look)} Tab through the email, over the canvas, stops on nothing under the sheet`, {
    skip, timeout: 120000,
  }, async (t) => {
    // With a picture, so Email lists a difference from Web and its controls.
    const section = longArticle(), last = section.blocks.length + 1;
    const picture = startPage().blocks.find((b) => b.type === 'figure');
    section.blocks.push(/** @type {any} */ (picture));
    const { wide, compact } = /** @type {any} */ (section.layout.frames);
    wide.places[picture.id] = { area: [last, 5, last + 1, 21] };
    compact.places[picture.id] = { area: [last, 1, last + 1, 9] };
    const me = await writer(t, look, section), { evaluate, press } = me;
    await me.choose('p1-1');
    await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
    await me.settle();
    const [x, y] = await evaluate(`(() => { const r = [...document.querySelectorAll('.top [role=radio]')]
      .find((radio) => radio.textContent.trim() === 'Email').getBoundingClientRect();
      return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
    await me.mouse(x, y);
    await me.wait("!!document.activeElement?.closest('#mail-preview')");
    // The list of differences comes when the browser is idle, and moves what is below it.
    await me.wait(`!document.querySelector('[data-slot=agility-surface-parity]').hasAttribute('aria-busy')
      && document.querySelectorAll('#mail-preview [data-slot=agility-surface-differences] li').length > 0`);
    const stops = [];
    for (let i = 0; i < 24 && stops.at(-1)?.name !== 'Width'; i++) {
      await press('Tab');
      await me.settle();
      if (await evaluate("document.activeElement.localName === 'iframe'")) continue;
      stops.push({ ...await evaluate(STOP), end: Math.round((await me.see()).end) });
    }
    console.log(`DOCK ${lookName(look)} ${JSON.stringify(stops)}`);
    equal(stops.at(-1)?.name, 'Width');
    deepEqual(stops.filter(({ seen, box, end }) => !seen || (box[1] > end && box[0] > 24)), []);
  });
}

for (const look of [WIDE, PHONE, LARGE]) {
  test(`at ${lookName(look)} a block too tall for the room starts just below the strip`, {
    skip, timeout: 180000,
  }, async (t) => {
    // Paragraphs a line or so taller each, across what fits under no strip and what fits under one.
    const section = longArticle(8), { text: words } = /** @type {any} */ (section.blocks[2]);
    const ids = Array.from({ length: 24 }, (_, i) => `p${3 + (i >> 2)}-${1 + i % 4}`);
    const [least, more] = look === LARGE ? [90, 9] : look === PHONE ? [560, 22] : [850, 30];
    ids.forEach((id, i) => {
      const at = /** @type {any} */ (section.blocks.find((b) => b.id === id));
      at.text = `${words} `.repeat(12).slice(0, least + more * i).trim();
    });
    const me = await writer(t, look, section), { evaluate, press } = me;
    /** @type {string[]} */ const wrong = [], tall = [];
    let between = 0;
    for (const how of ['keys', 'press']) for (const id of ids.slice(1)) {
      if (how === 'keys') {
        // Focus from the block before, then the arrow, as someone reading down the page does.
        await evaluate(`${EDITOR}.focusBlock('${ids[ids.indexOf(id) - 1]}')`);
        await me.settle();
        for (let i = 0; i < 4 && await evaluate(`${EDITOR}.selected[0] !== '${id}'`); i++) await press('ArrowDown');
      } else {
        await evaluate(`scrollBy({ top: ${block(id)}.getBoundingClientRect().top - 40, behavior: 'instant' })`);
        await me.settle();
        await me.mouse(await evaluate(`${block(id)}.getBoundingClientRect().left + 60`), 200);
      }
      await me.settle();
      const { over, end } = await me.see();
      const { top, bottom, on } = await evaluate(`(() => { const { top, bottom } = ${block(id)}.getBoundingClientRect();
        return { top, bottom, on: ${EDITOR}.selected[0] === '${id}' }; })()`);
      ok(on, `${how}: ${id} is chosen`);
      if (!over || bottom - top <= end - over - 8) continue;
      tall.push(id);
      if (bottom - top + 16 <= end && !between++) {
        // A save that lands brings the chosen block in again, and keeps it clear of the strip too.
        const { rev } = await me.draft();
        await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'l1', set: { items: ['A new line'] } }, 'Changed')`);
        await me.saved(rev);
        await me.settle();
        const after = await evaluate(`${block(id)}.getBoundingClientRect().top`);
        if (after < over || after > over + 32) wrong.push(`after a save ${id}: from ${Math.round(after)}`);
      }
      if (top < over || top > over + 32) wrong.push(`${how} ${id}, ${Math.round(bottom - top)} px tall: from ${
        Math.round(top)}, strip to ${over}, sheet from ${Math.round(end)}`);
    }
    console.log(`TALL ${lookName(look)} ${tall.length}, ${between} of them would fit with no strip`);
    ok(between > 0, 'some fit only without the strip');
    equal(wrong.join('\n'), '');
  });
}

test('a window where the strip would take more than a fifth has none, and makes no room for it', {
  skip, timeout: 60000,
}, async (t) => {
  const me = await writer(t, WIDE), { evaluate, send } = me;
  for (const [height, shows] of /** @type {const} */ ([[290, true], [280, false], [290, true]])) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height, deviceScaleFactor: 1, mobile: false });
    await evaluate(`${block('p5-3')}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await me.settle();
    const { strip, tools } = await me.see();
    deepEqual([!!strip, tools.history.reach, await evaluate(PAD)], [shows, shows, shows ? '65px' : ''], `${height} px`);
  }
});
