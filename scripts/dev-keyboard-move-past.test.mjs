// Polish window 11, by real key presses: hold Alt and press Down until the heading has passed the three blocks drawn
// below it. Each overlap is said once when it begins and once when it ends, the note shows the same words, and the
// arrows then follow where the blocks are drawn now, not the order the page lists them in.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EDITOR = 'document.querySelector("bp-agility")';
const NOTE = 'bp-agility [data-slot=agility-key-note]';
const BLOCK = (/** @type {string} */ id) => `bp-agility [data-slot=agility-canvas] [data-block-id=${id}]`;
const P = 'Paragraph “Start with a shape. See how it fits on a wide…”';
const A = 'Action “Return to the top”';
// Which presses say an overlap, and what, once the heading is held over the three blocks below it in turn.
const OVERLAPS = [
  `1 Overlaps ${P}: one hides part of the other.`,
  '4 Overlaps Image “Figure”: one hides part of the other.',
  `5 No longer overlaps ${P}.`,
  `10 Overlaps ${A}: one hides part of the other.`,
  '11 No longer overlaps Image “Figure”.',
  `13 No longer overlaps ${A}.`,
];
// Where focus is: [ring drawn by keyboard, whole height in the window, nothing painted over its centre].
const SEEN = `(() => {
  const el = document.activeElement, r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 12));
  return [el.matches(':focus-visible'), r.top >= 0 && r.bottom <= innerHeight && r.height > 0,
    !!hit && (el.contains(hit) || hit.contains(el))];
})()`;

/** The start page with its four blocks in one column in both frames, so the heading passes three blocks in each. */
function stacked() {
  const section = createM1Page();
  /** @type {Record<string, [number, number, number, number]>} */
  const areas = { h1: [1, 2, 3, 12], p1: [3, 2, 6, 12], img: [6, 2, 12, 12], a1: [12, 2, 14, 8] };
  for (const [id, area] of Object.entries(areas)) section.layout.frames.wide.places[id].area = area;
  return section;
}

test('a heading held past three blocks says each overlap once as it begins and once as it ends', {
  skip: !findChrome(), timeout: 180000,
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { evaluate, send, key, click } = tab;
  const wait = async (/** @type {string} */ condition) => {
    for (const deadline = Date.now() + 15000; !(await evaluate(condition).catch(() => false)); await pause(25)) {
      if (Date.now() < deadline) continue;
      const focus = await evaluate('document.activeElement?.outerHTML.slice(0, 160)');
      assert.fail(`${condition} never held; focus on ${focus}`);
    }
  };
  const note = () => evaluate(`document.querySelector('${NOTE}')?.textContent ?? ''`);
  const focused = () => evaluate('document.activeElement?.dataset.blockId ?? document.activeElement?.localName');
  const alt = (/** @type {'rawKeyDown' | 'keyUp'} */ type) =>
    send('Input.dispatchKeyEvent', { type, key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18, modifiers: 1 });
  const shot = async (/** @type {string} */ name) => {
    assert.deepEqual(await evaluate(SEEN), [true, true, true], `${name}: focus shows, whole and on top`);
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (!dir) return;
    await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(dir, `${name}.png`), Buffer.from(data, 'base64'));
  };

  for (const [width, frame] of [[390, 'compact'], [1440, 'wide']]) {
    for (const theme of ['light', 'dark']) {
      await t.test(`${width} ${theme}`, async () => {
        await send('Page.navigate', { url: 'about:blank' });
        await wait(`location.href === 'about:blank' && document.readyState === 'complete'`);
        await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        const body = JSON.stringify({ section: stacked(), fields: [] });
        assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
        assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
        await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
        await wait(`${EDITOR}.frame === '${frame}'`);
        await evaluate('document.fonts.ready.then(() => true)');
        await click(BLOCK('p1'));
        await key('ArrowUp');
        assert.equal(await focused(), 'h1');

        // Hold Alt and press Down until the words say the last overlap has ended.
        const rev = await evaluate(`${EDITOR}.rev`);
        /** @type {string[]} */ const said = [];
        await alt('rawKeyDown');
        for (let i = 0; i < 20 && !/No longer overlaps Action/.test(said.at(-1) ?? ''); i++) {
          await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown',
            windowsVirtualKeyCode: 40, modifiers: 1 });
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', modifiers: 1 });
          said.push(await note());
        }
        await alt('keyUp');
        await wait(`${EDITOR}.rev !== '${rev}' && !${EDITOR}.readOnly`);
        t.diagnostic(`${width} ${theme}: ${said.length} presses: ${JSON.stringify(said)}`);
        const dir = process.env.AGILITY_EVIDENCE_DIR;
        if (dir) await writeFile(join(dir, `said-${width}-${theme}.json`), JSON.stringify(said, null, 1));

        const overlaps = said.flatMap((text, i) => {
          const words = text.replace(/^Row \d+, column \d+\.\s*/, '');
          return words ? [`${i + 1} ${words}`] : [];
        });
        assert.deepEqual(overlaps, OVERLAPS, 'each overlap is said as it begins and as it ends, and not in between');
        assert.equal(said.length, 13);
        assert.equal(await focused(), 'h1', 'focus stays on the moved heading');
        const shown = await evaluate(`(() => {
          const el = document.querySelector('${NOTE}'), r = el.getBoundingClientRect();
          return [getComputedStyle(el).position, el.textContent, r.top >= 0 && r.bottom <= innerHeight];
        })()`);
        assert.deepEqual(shown, ['fixed', said.at(-1), true], 'the note shows the words the press said, in view');
        assert.equal(await evaluate('document.scrollingElement.scrollWidth <= innerWidth'), true);
        await shot(`moved-past-${width}-${theme}`);

        // The arrows follow the drawn order: the action is drawn just above the heading now, the paragraph first.
        await key('ArrowUp');
        assert.equal(await focused(), 'a1', 'ArrowUp goes to the block drawn above');
        await shot(`arrow-up-${width}-${theme}`);
        await key('Home');
        assert.equal(await focused(), 'p1', 'Home goes to the block drawn first');
        await key('End');
        assert.equal(await focused(), 'h1', 'End goes to the block drawn last');
      });
    }
  }
});
