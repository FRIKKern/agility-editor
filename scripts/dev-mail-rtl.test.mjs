import { deepEqual, equal } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, until } from '../test-support/look-tab.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_READER_RTL_CAPTURES;
const blocks = [
  { id: 'title', type: 'heading', level: 1, heading: 'جولات الربيع' },
  { id: 'intro', type: 'paragraph', text: 'Meet at the trailhead.' },
  { id: 'left', type: 'paragraph', text: 'Spring starts in مارس.' },
  { id: 'right', type: 'paragraph', text: 'تبدأ الجولة في Spring.' },
  { id: 'steps', type: 'list', items: ['أحضر خريطة.', 'Bring water.'] },
  { id: 'link', type: 'link', label: 'מידע נוסף.', href: 'https://example.test/spring' },
].map((block, index) => ({ ...block, wide: [index + 1, 1, index + 2, 16], compact: [index + 1, 1, index + 2, 9] }));

// Measure glyph positions in the preview markup at the frame's width.
const measure = `(async () => {
  const doc = await ${mailCopyIn()};
  await doc.fonts.ready;
  const words = (el) => {
    const range = doc.createRange();
    const glyph = (i) => {
      range.setStart(el.firstChild, i);
      range.setEnd(el.firstChild, i + 1);
      return range.getBoundingClientRect();
    };
    const first = glyph(0), last = glyph(el.firstChild.length - 1);
    const { left, right } = el.getBoundingClientRect();
    const { direction, textAlign } = doc.defaultView.getComputedStyle(el);
    return [direction, textAlign, Math.abs(first.right - right) < 2,
      Math.abs(first.left - left) < 2, last.left < first.left];
  };
  const list = doc.querySelector('ul:has(li)');
  const item = list.querySelector('li');
  return [
    ...[...doc.querySelectorAll('h1, p')].slice(0, 4).map(words),
    words(item.firstElementChild ?? item), doc.defaultView.getComputedStyle(item).direction,
    doc.defaultView.getComputedStyle(doc.querySelector('a')).direction,
    doc.defaultView.matchMedia('(prefers-color-scheme: dark)').matches,
  ];
})()`;

test('Email lays out each line at its reading start', { timeout: 180000, skip: !findChrome() }, async (t) => {
  const { choose, evaluate, open, pick, seed, send, view } = await lookTab(t, blocks, CAPTURES);
  // The whole window, Email preview and inbox row included. A clip of the stage lands off it at 1440.
  const capture = async (/** @type {string} */ name) => {
    if (!CAPTURES) return;
    await evaluate(`scrollTo({ top: 0, behavior: 'instant' });
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const results = [];
  for (const width of [390, 1440]) {
    for (const theme of ['light', 'dark']) {
      const name = `${width}-${theme}`;
      await view(width, theme, 2000);
      await open('/', 'document.querySelector("bp-agility")?.readOnly === false', theme);
      equal(await evaluate('innerWidth'), width);
      await choose('email');
      if (width === 390) await pick('Preview width', 'mobile');
      if (theme === 'dark') await pick('Dark-mode checks', 'on');
      const email = await until(() => evaluate(measure), Array.isArray);
      results.push([`email-${name}`, email]);
      await capture(`email-${name}`);
    }
  }
  const rtl = ['rtl', 'start', true, false, true];
  const ltr = ['ltr', 'start', false, true, false];
  t.diagnostic(JSON.stringify(results));
  deepEqual(results, results.map(([name]) => [name, [rtl, ltr, ltr, rtl, rtl, 'ltr', 'rtl',
    String(name).endsWith('-dark')]]));

  // An empty page draws no email, only the panel's English message, left to right.
  await seed([]);
  await view(390, 'light', 2000);
  await open('/', 'document.querySelector("bp-agility")?.readOnly === false', 'light');
  await choose('email');
  const empty = await until(() => evaluate(`(() => {
    const note = [...document.querySelectorAll('#mail-preview *')].find((el) => !el.children.length
      && el.checkVisibility() && el.textContent.startsWith('Nothing to preview yet.'));
    const frame = document.querySelector('#mail-preview [data-slot=agility-mail-content] iframe');
    return note && [getComputedStyle(note).direction, !!frame?.checkVisibility()];
  })()`), Boolean);
  deepEqual(empty, ['ltr', false]);
  await capture('email-empty-390-light');
});
