// A page with a template's words left in it, in the browser: Publish request says how many blocks are left, and a press
// goes to the first, at 1440 and 390 px, with normal text and text twice as large. Once each is written over or
// deleted, and the link has an address of its own, Check page is what comes next.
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
  { id: 'link', type: 'action', label: 'Plan your visit', href: 'https://example.com/', wide: [19, 1, 21, 12],
    compact: [29, 1, 31, 9] },
];
const SAID = `(() => { const node = ${query('[data-slot=agility-publish-why]')}, box = node.getBoundingClientRect();
  return { text: node.textContent, seen: node.checkVisibility() && box.height > 0,
    inside: box.left >= 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth }; })()`;
/** Where the block is, between what stays over the page: the bar above, and on a phone the panel below. */
const CLEAR = (/** @type {string} */ id) => `(() => {
  const box = (node) => node?.checkVisibility() ? node.getBoundingClientRect() : undefined;
  const block = box(${query('bp-agility [data-block-id=BLOCK]')}), bar = box(${query('[data-slot=agility-bar]')});
  const panel = document.querySelector('.inspector'), style = getComputedStyle(panel);
  const over = style.position === 'sticky' && style.bottom !== 'auto' ? box(panel) : undefined;
  return { top: block.top, bottom: block.bottom, bar: Math.max(0, bar?.bottom ?? 0), low: over?.top ?? innerHeight };
})()`.replace('BLOCK', id);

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
      equal(await evaluate(NOTE), 'Starter words or link in 3 blocks', at);
      await shot('1-before');

      const clear = async (/** @type {string} */ id) => {
        // At large text a block can be higher than the room there is: then its start is what shows.
        await until(() => evaluate(CLEAR(id)), ({ top, bottom, bar, low }) => top >= bar - 1
          && (bottom <= low + 1 || (bottom - top > low - bar && top < low)));
      };
      // On a phone no message may move the page: the bar is as high with it as without.
      const height = `${query('[data-slot=agility-bar]')}.offsetHeight`, before = await evaluate(height);
      const still = async (/** @type {string} */ when) => {
        if (phone) equal(await evaluate(height), before, `${at}: the bar keeps its height after ${when}`);
      };
      /** Presses Publish request, up in the header: by touch, with the keyboard or with the mouse. */
      const ask = async () => {
        await evaluate('scrollTo(0, 0)');
        if (large && !phone) {
          await evaluate(`${query(PUBLISH)}.focus()`);
          return press('Enter');
        }
        if (!phone) return click(PUBLISH);
        const [x, y] = await evaluate(`(({ x, y, width, height }) => [x + width / 2, y + height / 2])(
          ${query(PUBLISH)}.getBoundingClientRect())`);
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await ask();
      await until(() => evaluate(is('[data-block-id=next]')), Boolean);
      const said = await until(() => evaluate(SAID), ({ seen }) => seen);
      await still('the first press');
      ok(said.inside, `${at}: the words are inside the window`);
      equal(said.text, '3 blocks still have starter words or the example address. The first says “Write a heading”. '
        + 'Write something else there, or delete the block.', at);
      await clear('next');
      await shot('2-first');

      // Enter opens the words, chosen, so typing takes their place.
      await press('Enter');
      await until(() => evaluate(is('[data-slot=agility-text]')), Boolean);
      await send('Input.insertText', { text: 'Before you go' });
      await press('Escape');
      await until(() => evaluate(NOTE), (note) => note === 'Starter words or link in 2 blocks');
      deepEqual(await evaluate(`${EDITOR}.section.blocks.map((block) => block.heading ?? '')`),
        ['Trail guide', '', 'Before you go', '', ''], at);
      await until(() => evaluate(`!${EDITOR}.hasAttribute('draft-saving')`), Boolean);
      await ask();
      await until(() => evaluate(is('[data-block-id=last]')), Boolean);
      equal((await until(() => evaluate(SAID), ({ seen }) => seen)).text, '2 blocks still have starter words or the '
        + 'example address. The first says “Write a paragraph”. Write something else there, or delete the block.', at);
      await still('the second press');
      await clear('last');
      await shot('3-second');
      await press('Delete');
      await until(() => evaluate(NOTE), (note) => note === 'Example address in 1 block');
      await until(() => evaluate(`!${EDITOR}.hasAttribute('draft-saving')`), Boolean);

      // The button's words are the author's own, so the press goes on to the field for its link.
      await ask();
      const link = '[data-slot=agility-block-inspector] [name=href]';
      await until(() => evaluate(is(link)), Boolean);
      ok((await until(() => evaluate(SAID), ({ seen }) => seen)).text.startsWith('Action “Plan your visit” still leads'
        + ' to the example address, https://example.com/.'), at);
      await still('the press for the link');
      const [top, bottom] = await evaluate(`(({ top, bottom }) => [top, bottom])(
        ${query(link)}.getBoundingClientRect())`);
      ok(top >= 0 && bottom <= 844, `${at}: the field is in view (${top}–${bottom})`);
      await shot('4-link');
      await send('Input.insertText', { text: 'https://barkpark.example/' });
      await press('Enter');
      await until(() => evaluate(NOTE), (note) => note === 'Run Check page first');
      await shot('5-none-left');
    }
  });
