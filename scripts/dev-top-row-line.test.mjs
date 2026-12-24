// The line being written on Agility's own page, in headless Chrome at 360, 390, 768 and 1000 px. A save that is refused
// meanwhile is said under the row: from the first frame to the last the line stays in sight, and the page stands still,
// but where the words come just where the line is. And a hint that hangs there takes no press from the text under it.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { devLooks } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 180000 };
const SERVER = `(() => { const real = fetch; window.fetch = async (to, init) => {
  if (init?.method !== 'PUT') return real(to, init);
  await new Promise((done) => setTimeout(done, 300));
  return window.why ? Response.json({ error: window.why }, { status: window.how ?? 500 }) : real(to, init); }; })()`;

/** Every frame: what is said, where the paragraph that was written stands, and whether the caret's line is in sight. */
const LINE = (/** @type {string} */ id) => `(async () => { window.lines = [];
  const { caretLine } = await import('/src/chrome/caret-line.js').catch(() => ({}));
  const look = () => {
    const text = document.activeElement, on = text.matches('[data-slot=agility-text]');
    const { left, top, width } = text.getBoundingClientRect(), line = (caretLine?.(text) ?? top - 2) + 12;
    const said = document.querySelector('[data-slot=agility-said-line]').innerText.trim().replace(/\\s+/g, ' ');
    const block = document.querySelector('[data-block-id=${id}]').getBoundingClientRect().top;
    const one = [said, Math.round(block * 10) / 10,
      on && text.contains(document.elementFromPoint(left + width / 2, line)), Math.round(line)];
    if (lines.at(-1)?.join() !== one.join()) lines.push(one);
    requestAnimationFrame(look);
  };
  look(); })()`;
/** The text's paragraph begins so far down, or, at the page's top, where it is. `under`: the line would be covered.
 * @type {[number, number | null, number, boolean?][]} */
const WRITTEN = [360, 390, 768, 1000].flatMap((width) => /** @type {any} */ ([[width, 64, 500], [width, 300, 500],
  [width, null, 500], [width, 300, 409], [width, 64, 409, width < 600], [width, 0, 409, true]]));
for (const [width, down, how, under = false] of WRITTEN) {
  const where = down === null ? 'at the page’s top' : `${down} px down`;
  test(`at ${width} px a save refused with ${how} leaves the line being written, ${where}`, OPTIONS, async (t) => {
    const page = await devLooks(t, undefined, width >= 768), { evaluate, send, wait } = page;
    const { press } = keyboard(page), id = down === null ? 'p1-1' : 'p2-3';
    await page.open([width, width < 768 ? 'compact' : 'wide', 'light', 16], longArticle(3));
    await evaluate(SERVER);
    if (down !== null) await evaluate(`scrollBy({ top: document.querySelector('[data-block-id=${id}]')
      .getBoundingClientRect().top - ${down || 120}, behavior: 'instant' })`);
    await page.still();
    for (const clickCount of [1, 2]) {
      const [x, y] = await evaluate(`(() => { const { left, top } = document.querySelector('[data-block-id=${id}]')
        .getBoundingClientRect(); return [left + 12, top + 40]; })()`); // clear of a hint under the row
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
      await pause(120);
    }
    await wait(`document.activeElement.matches('[data-slot=agility-text]')`);
    await pause(400);
    await evaluate('document.activeElement.setSelectionRange(0, 0)');
    for (const letter of 'One') await press(letter);
    if (down === 0) await evaluate(`scrollBy({ top: document.activeElement.getBoundingClientRect().top - 10,
      behavior: 'instant' })`);
    await evaluate(`window.why = 'The disk is full.'; window.how = ${how}`);
    await press('Enter');
    await wait(`/^Saving/.test(document.querySelector('#draft-error').textContent)`);
    for (const letter of 'Tw') await press(letter);
    await pause(60);
    await evaluate(LINE(id));
    await wait(`/not saved|somewhere else/.test(document.querySelector('#draft-error').textContent)`);
    await pause(700);
    await page.shot(`still-${how}-${down ?? 'top'}`);
    await press('o');
    await pause(200);
    if (how === 500) {
      await evaluate(`window.why = ''; document.querySelector('#retry-save button').click()`);
      await wait(`!/not saved|Saving/.test(document.querySelector('#draft-error').textContent)`);
      await pause(500);
    }
    const lines = await evaluate('lines'), [[, first]] = lines;
    t.diagnostic(JSON.stringify(lines));
    ok(lines.some((/** @type {any} */ [said]) => /not saved|somewhere else/.test(said)), 'the refused save was said');
    for (const [said, top, seen] of lines) {
      ok(seen, `the line is in sight with “${said}”`);
      if (!under) equal(top, first, `the page stands still with “${said}”`);
    }
  });
}

for (const y of [60, 78]) {
  test(`at 1000 px a double-click at ${y} px keeps the text open, though the hint comes there`, OPTIONS, async (t) => {
    const page = await devLooks(t, undefined, true), { evaluate, send } = page;
    await page.open([1000, 'wide', 'light', 16], longArticle(3));
    await evaluate(`scrollBy({ top: document.querySelector('[data-block-id=p2-3]').getBoundingClientRect().top
      - ${y - 14}, behavior: 'instant' })`);
    await page.still();
    // How to begin stands in the row where it has room, and never over the text, where it took the first press.
    equal(await evaluate(`!!document.querySelector('[data-hang]')`), false, 'nothing hangs that nobody asked for');
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x: 400, y, button: 'left', clickCount });
      }
      await pause(120);
      if (clickCount > 1) continue;
      const [top, bottom] = await evaluate(`(() => { const { top, bottom } = document.querySelector('[data-hang]')
        .getBoundingClientRect(); return [top, bottom]; })()`);
      ok(top <= y && y <= bottom, `the hint is over ${y}, from ${top} to ${bottom}`);
    }
    await pause(500);
    equal(await evaluate('document.activeElement.dataset.slot'), 'agility-text');
  });
}
