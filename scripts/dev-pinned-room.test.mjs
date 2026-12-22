// The strip at the window's top and the room made for it, in headless Chrome: a press that never ends in the page
// leaves none behind, room is made only while it shows, a chosen block too tall for the room starts just below it, and
// a window too short for it has none.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { block, EDITOR, STOP, TOOLS, writer } from '../test-support/pinned-tools.mjs';
import { findChrome } from './lib/chrome.mjs';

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
    const me = await writer(t, look), { evaluate } = me;
    await me.settle();
    equal(await evaluate(PAD), '', 'none at the top of the page');
    await me.choose('p5-3');
    const { over } = await me.see();
    equal(await evaluate(PAD), `${over + 8}px`, 'the strip and a ring while it shows');
    await evaluate("scrollTo({ top: 0, behavior: 'instant' })");
    await me.settle();
    equal(await evaluate(PAD), '', 'none once it is gone');
  });

  test(`at ${lookName(look)} a result taller than the window starts in view, with nothing over it`, {
    skip, timeout: 120000,
  }, async (t) => {
    // Checked from the top of the page. The answer doesn't matter here, its height does.
    const me = await writer(t, look), { evaluate } = me;
    await evaluate("document.getElementById('proof-status').style.minHeight = '1500px'");
    await me.click(TOOLS.check);
    await me.wait("document.activeElement?.id === 'proof-status'");
    await me.settle();
    const { over } = await me.see(), top = await evaluate('document.activeElement.getBoundingClientRect().top');
    ok(top >= over && top <= over + 32, `the result starts at ${top}, the strip ends at ${over}`);
    // Scrolled past its start, it still has the window to itself; back up at the article the strip is there again.
    await evaluate("scrollBy({ top: 300, behavior: 'instant' })");
    await me.settle();
    equal((await me.see()).over, 0, 'nothing lies over the result');
    await me.choose('p5-3');
    ok((await me.see()).over > 0, 'the article has its strip');
  });

  test(`at ${lookName(look)} Tab through the email, over the canvas, stops on nothing under the sheet`, {
    skip, timeout: 120000,
  }, async (t) => {
    // The page Email's own tests use: its list of differences from Web always comes.
    const section = createM1Page(), [, { id }] = section.blocks;
    const me = await writer(t, look, section), { evaluate, press } = me;
    await me.choose(id);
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
    // Down to Width in the editor's bar, and back up into the preview.
    for (const [shift, last] of /** @type {const} */ ([[0, 'Width'], [8, 'Email']])) {
      for (let i = 0; i < 24 && stops.at(-1)?.name !== last; i++) {
        await press('Tab', shift);
        await me.settle();
        if (await evaluate("document.activeElement.localName === 'iframe'")) continue;
        stops.push({ ...await evaluate(STOP), end: Math.round((await me.see()).end) });
      }
    }
    console.log(`DOCK ${lookName(look)} ${JSON.stringify(stops)}`);
    ok(stops.some(({ name }) => name === 'Width'), 'Tab reaches the editor\'s bar');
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

for (const look of [WIDE, PHONE]) {
  test(`at ${lookName(look)} the page stays where it was last put, also as a save lands during a drag`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await writer(t, look), { evaluate, send } = me;
    /** Where the page stands in each of twelve frames after `act`. @param {string} act */
    const frames = (act) => evaluate(`(async () => { ${act}; const seen = new Set();
      for (let i = 0; i < 12; i++) { seen.add(Math.round(scrollY));
        await new Promise((done) => requestAnimationFrame(done)); }
      return [...seen]; })()`);
    const put = `scrollBy({ top: ${block('p5-3')}.getBoundingClientRect().top - 20, behavior: 'instant' })`;
    const edit = (/** @type {string} */ id) => `${EDITOR}.apply({ op: 'patch-block', id: '${id}',
      set: { text: 'Changed ' + performance.now() } }, 'Changed words')`;
    await me.choose('p7-1');
    // The block's first line ends under the strip each time: that is where the last word put it.
    equal((await frames(`${EDITOR}.focusBlock('p5-3'); ${put}`)).length, 1, 'after a block is chosen');
    await me.wait(`!${EDITOR}.readOnly`);
    equal((await frames(`${edit('p5-3')}; ${put}`)).length, 1, 'after an edit');
    await me.wait(`!${EDITOR}.readOnly`);
    await evaluate(`(() => { const real = fetch; window.fetch = async (path, init) => {
      if (init?.method) await new Promise((done) => setTimeout(done, 500));
      return real(path, init); }; })()`);
    const { rev } = await me.draft();
    await evaluate(`${edit('p9-1')}; ${put}`);
    const { x, y, from } = await evaluate(`(() => { const { left, right, top, bottom } = ${block('p5-3')}
      .getBoundingClientRect(); return { x: (left + right) / 2, y: bottom - 12, from: scrollY }; })()`);
    const mouse = (/** @type {string} */ type, /** @type {number} */ at, buttons = 1) =>
      send('Input.dispatchMouseEvent', { type, x, y: at, buttons, button: 'left', clickCount: 1 });
    await mouse('mousePressed', y);
    await mouse('mouseMoved', y + 60);
    await me.saved(rev);
    const during = await frames('');
    await mouse('mouseMoved', y);
    await mouse('mouseReleased', y, 0);
    deepEqual(during, [Math.round(from)], 'while the block is held');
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
