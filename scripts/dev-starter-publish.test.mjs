// A page with a template's words left in it, in the browser: Publish request says how many blocks are left, and a press
// goes to the first, at 1440 and 390 px, with normal text and text twice as large. Once each is written over or
// deleted, Check page is what comes next.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { is } from './lib/keyboard-journey.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const EDITOR = query('bp-agility');
const PUBLISH = '[data-slot=agility-publish] [data-slot=button]';
const NOTE = `${query('[data-slot=agility-publish] small')}.textContent`;
const PAGE = [
  { id: 'main', type: 'heading', heading: 'Trail guide', level: 1, wide: [1, 1, 3, 12], compact: [1, 1, 3, 9] },
  { id: 'body', type: 'paragraph', text: 'Start at the gate and keep left at the fork. '.repeat(12),
    wide: [3, 1, 15, 12], compact: [3, 1, 25, 9] },
  { id: 'next', type: 'heading', heading: 'Write a heading', level: 2, wide: [15, 1, 17, 12], compact: [25, 1, 27, 9] },
  { id: 'last', type: 'paragraph', text: 'Write a paragraph.', wide: [17, 1, 19, 12], compact: [27, 1, 29, 9] },
];
const SAID = `(() => { const node = ${query('[data-slot=agility-publish-why]')}, box = node.getBoundingClientRect();
  return { text: node.textContent, seen: node.checkVisibility() && box.height > 0,
    inside: box.left >= 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth }; })()`;
const IN_VIEW = `(({ top, bottom }) => bottom > 0 && top < innerHeight)(
  ${query('bp-agility [data-block-id=next]')}.getBoundingClientRect())`;

test('Publish request waits for starter words, and a press goes to the first', { timeout: 240000, skip: !findChrome() },
  async (t) => {
    const look = await lookTab(t, PAGE), { view, open, seed, evaluate, send, click } = look, { press } = keyboard(look);
    for (const [width, large, theme] of /** @type {[number, boolean, string][]} */ ([[1440, false, 'light'],
      [1440, true, 'dark'], [390, false, 'light'], [390, true, 'light'], [390, false, 'dark']])) {
      const at = `${width}-${large ? 200 : 100}-${theme}`, phone = width === 390;
      const shot = async (/** @type {string} */ name) => {
        await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
        if (!EVIDENCE) return;
        await mkdir(EVIDENCE, { recursive: true });
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(EVIDENCE, `starter-${at}-${name}.png`), Buffer.from(data, 'base64'));
      };
      await seed(PAGE);
      await send('Page.setFontSizes', { fontSizes: large ? { standard: 32, fixed: 26 } : { standard: 16, fixed: 13 } });
      await send('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: phone ? 5 : 1 });
      await view(width, theme, 844);
      await open('/', `${EDITOR}?.readOnly === false && !${query('#check')}.hasAttribute('disabled')`, theme);
      await evaluate('document.fonts.ready.then(() => true)');
      equal(await evaluate(NOTE), 'Starter words in 2 blocks', at);
      await shot('1-before');

      if (phone) {
        const [x, y] = await evaluate(`(({ x, y, width, height }) => [x + width / 2, y + height / 2])(
          ${query(PUBLISH)}.getBoundingClientRect())`);
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else if (large) {
        await evaluate(`${query(PUBLISH)}.focus()`);
        await press('Enter');
      } else await click(PUBLISH);
      await until(() => evaluate(is('[data-block-id=next]')), Boolean);
      const said = await until(() => evaluate(SAID), ({ seen }) => seen);
      ok(said.inside, `${at}: the words are inside the window`);
      equal(said.text, '2 blocks still have starter words. The first says “Write a heading”. '
        + 'Write something else there, or delete the block.', at);
      ok(await evaluate(IN_VIEW), `${at}: the block is in view`);
      await shot('2-first');

      // Enter opens the words, chosen, so typing takes their place.
      await press('Enter');
      await until(() => evaluate(is('[data-slot=agility-text]')), Boolean);
      await send('Input.insertText', { text: 'Before you go' });
      await press('Escape');
      await until(() => evaluate(NOTE), (note) => note === 'Starter words in 1 block');
      deepEqual(await evaluate(`${EDITOR}.section.blocks.map((block) => block.heading ?? '')`),
        ['Trail guide', '', 'Before you go', ''], at);
      await until(() => evaluate(`!${EDITOR}.hasAttribute('draft-saving')`), Boolean);
      await evaluate(`${EDITOR}.focusBlock('last')`);
      await press('Delete');
      await until(() => evaluate(NOTE), (note) => note === 'Run Check page first');
      await shot('3-none-left');
    }
  });
