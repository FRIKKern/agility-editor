// Three ready-made columns from + Block, as an author gets them: two presses, the first heading open for typing, and
// one Undo. Then the same page filled in, with a heading of two lines, an empty picture, a long word and a wide
// typeface: equal columns of 200 px or more where they stand side by side, else one below the other in the page's
// order, 32 px of air round the row, and no words over other words. The editor, readers and the email, light and dark.
// With AGILITY_EVIDENCE_DIR set it saves columns-<surface>-<width>-<theme>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pressInView } from '../test-support/chrome-env.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn, pressMailToggle } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;
const TRIGGER = '[data-slot=agility-block-popover] ui-popover-trigger button';
const THREE = '[data-template-id=three-columns] [data-slot=button]';
const EDITOR = '[data-slot=agility-canvas]:not([hidden])';
const READY = "document.querySelector('bp-agility')?.readOnly === false";
const START = [{ id: 'title', type: 'heading', level: 1, heading: 'A day by the river' },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A shape' }]
  .map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const KEYS = ['first', 'second', 'third'];
const id = (/** @type {string} */ key, /** @type {string} */ part) => `three-columns-${key}-${part}-1`;
const patch = (/** @type {string} */ block, /** @type {object} */ set) => ({ op: 'patch-block', id: block, set });
const WORDS = 'Rent one for an hour or a day. We open when the ice is gone.';
const FILL = [
  patch(id('first', 'picture'), { src: '/media/start-shape.png', alt: 'A shape' }),
  patch(id('first', 'heading'), { heading: 'Rowing boats for the whole family' }),
  patch(id('third', 'picture'), { src: '/media/start-shape.png', alt: 'A shape' }),
  patch(id('third', 'heading'), { heading: 'Redningsvestutleie' }),
  ...KEYS.map((key) => patch(id(key, 'text'), { text: WORDS })),
];

/** Each column's place and width, the air round the row, and words that lie over other words or outside their column.
 * @param {string} root */
const READ = (root) => `(async () => { await document.fonts.ready;
  const box = (id) => { const at = document.querySelector('${root} [data-block-id="' + id + '"]')
    ?? document.querySelector('${root} [data-block="' + id + '"]')?.closest('[data-slot=agility-block]');
    const size = (node) => node?.getBoundingClientRect().toJSON();
    return at && { ...size(at), inner: size(at.firstElementChild) }; };
  const keys = ${JSON.stringify(KEYS)}, of = (key, part) => box('three-columns-' + key + '-' + part + '-1');
  const heads = keys.map((key) => of(key, 'heading')), texts = keys.map((key) => of(key, 'text'));
  const words = [], wide = [];
  for (const block of ${query(root)}.children) {
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT), range = document.createRange();
    const edge = block.getBoundingClientRect();
    for (let at = walk.nextNode(); at; at = walk.nextNode()) {
      if (!at.data.trim() || !at.parentElement.checkVisibility()) continue;
      range.selectNodeContents(at);
      for (const { left: l, right: r, top: t, bottom: b, width } of range.getClientRects()) if (width) {
        words.push({ block, l, r, t: t + 2, b: b - 2 });
        if (r > edge.right + 1) wide.push(at.data.slice(0, 30));
      }
    }
  }
  const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const over = words.some((a) => words.some((b) => a.block !== b.block && meet(a, b)));
  const round = (list) => list.map((n) => Math.round(n * 10) / 10);
  return { left: round(heads.map((one) => one.left)), top: round(heads.map((one) => one.top)),
    room: round(texts.map((one) => one.inner.width)), column: round(heads.map((one) => one.width)),
    air: of('first', 'picture').inner.top - box('photo').inner.bottom,
    order: round(keys.flatMap((key) => [of(key, 'heading').top, of(key, 'text').top])), over, wide,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`;

test('two presses give three columns, the first heading is open for typing, and one Undo takes them back', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const { view, open, evaluate, click, capture, send } = await lookTab(t, START, CAPTURES);
  await view(1440, 'light');
  await open('/', READY, 'light');
  await click(TRIGGER);
  await until(() => evaluate(`!!${query('[data-group=side] [data-slot=button]')}?.checkVisibility()`), Boolean);
  await capture('columns-menu-1440-light', '[data-slot=agility-block-palette]');
  // The last row in sight can be half shown. Scroll the row into view before the second press.
  await pressInView({ evaluate, send }, THREE);
  await until(() => evaluate('document.activeElement?.localName'), (name) => name === 'textarea');
  deepEqual(await evaluate(`[document.activeElement.closest('[data-block-id]').dataset.blockId,
    document.activeElement.value, getSelection().toString().length || document.activeElement.selectionEnd]`),
  [id('first', 'heading'), 'Write a heading', 15]);
  await send('Input.insertText', { text: 'Rowing boats' });
  await until(() => evaluate(`document.activeElement.value`), (value) => value === 'Rowing boats');
  // Enter goes on in the text below, in the same column.
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
      ...(type === 'keyDown' && { text: '\r' }) });
  }
  await until(() => evaluate("document.activeElement.closest('[data-block-id]')?.dataset.blockId"),
    (at) => at === id('first', 'text'));
  if (CAPTURES) { // The window as the author sees it, with the panel under the page.
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, 'columns-typing-1440-light.png'), Buffer.from(data, 'base64'));
  }
  // What is written is in the window, over the panel and under the row at the top.
  ok(await evaluate(`(() => { const r = document.activeElement.getBoundingClientRect();
    return [[r.left + 4, r.top + 2], [r.left + 4, r.bottom - 2]].every(([x, y]) =>
      document.elementFromPoint(x, y) === document.activeElement); })()`), 'the text being written is in sight');
  const undo = '.top ui-button[aria-label^=Undo] [data-slot=button]';
  await click(undo);
  await click(undo);
  await until(() => evaluate(`${query('bp-agility')}.section.blocks.length`), (count) => count === 2);
});

test('filled in, they stand side by side with 200 px or more, else one below the other, on every surface', {
  timeout: 300000, skip: !findChrome(),
}, async (t) => {
  const { view, open, evaluate, click, capture, choose, pick, send } = await lookTab(t, START, CAPTURES);
  await view(1440, 'light');
  await open('/', READY, 'light');
  await click(TRIGGER);
  await until(() => evaluate(`!!${query('[data-group=side] [data-slot=button]')}?.checkVisibility()`), Boolean);
  await pressInView({ evaluate, send }, THREE);
  await until(() => evaluate(`${query('bp-agility')}.section.blocks.length`), (count) => count === 11);
  await evaluate('document.activeElement?.blur()');
  await until(() => evaluate(READY), Boolean);
  equal(await evaluate(`${query('bp-agility')}.apply(${JSON.stringify(FILL)}, 'Words')`), true);
  const saved = () => evaluate(`fetch('/api/draft').then((r) => r.json()).then((d) => JSON.stringify(d.section))`);
  await until(saved, (page) => page.includes('Redningsvestutleie'));

  /** @type {string[]} */ const wrong = [];
  const judge = (/** @type {string} */ where, /** @type {any} */ at, /** @type {boolean} */ beside) => {
    const say = (/** @type {string} */ what) => wrong.push(`${where}: ${what} ${JSON.stringify(at)}`);
    if (at.over) say('words lie over words');
    if (at.wide.length) say('words run out of their column');
    if (at.sideways > 0 && where.includes('reader')) say('the page scrolls sideways');
    if (beside) {
      if (new Set(at.top).size > 1) say('the headings are not level');
      if (Math.max(...at.column) - Math.min(...at.column) > 0.5) say('the columns are not equal');
      if (Math.abs(at.air - 32) > 1) say('there are not 32 px over the row');
      if (Math.min(...at.room) < 199.5) say('a column is too narrow');
      if (!(at.left[0] < at.left[1] && at.left[1] < at.left[2])) say('they do not stand side by side');
    } else {
      if (new Set(at.left).size > 1) say('they do not share an edge');
      if (at.order.some((/** @type {number} */ top, /** @type {number} */ i) => i && top <= at.order[i - 1]))
        say('one column is not read before the next');
    }
  };
  for (const theme of /** @type {const} */ (['light', 'dark'])) {
    for (const width of theme === 'light' ? [1440, 1024, 984, 983, 768, 390] : [1440, 390]) {
      await view(width, theme);
      await open('/live', `!!${query(`[data-block="${id('third', 'text')}"]`)}`, theme);
      judge(`reader ${width} ${theme}`, await evaluate(READ('[data-section]')), width >= 984);
      await capture(`columns-reader-${width}-${theme}`, '[data-section]');
      await open('/', READY, theme);
      const shown = await evaluate(`Number(${query(EDITOR)}.dataset.viewport)`);
      judge(`editor ${width} ${theme}`, await evaluate(READ(EDITOR)), shown >= 984);
      equal(shown >= 984, width >= 984, `the editor at ${width} opens in the layout readers get there, not ${shown}`);
      await capture(`columns-editor-${width}-${theme}`, EDITOR);
    }
    await view(1440, theme, 2600);
    await open('/', READY, theme);
    await choose('email');
    await pressMailToggle({ evaluate, send }, '#mail-preview [aria-label="Load images"] [data-slot=button]', true);
    await pick('Dark-mode checks', theme === 'dark' ? 'on' : 'off');
    for (const size of ['desktop', 'mobile']) {
      await pick('Email width', size);
      const tops = await until(() => evaluate(`(async () => { const doc = await ${mailCopyIn()};
        return ${JSON.stringify(KEYS.flatMap((key) => [id(key, 'heading'), id(key, 'text')]))}.map((one) =>
          Math.round(doc.querySelector('[data-block-id="' + one + '"]').getBoundingClientRect().top)); })()`),
      Array.isArray);
      ok(tops.every((/** @type {number} */ top, /** @type {number} */ i) => !i || top > tops[i - 1]),
        `email ${size}: three columns come one below the other, ${tops}`);
      await capture(`columns-email-${size}-${theme}`, '#mail-preview [data-slot=agility-mail-stage]');
    }
  }
  // A typeface wider than the lab's own serif, as Georgia is: the narrowest row of three holds its words.
  await view(1024, 'light');
  await open('/live', `!!${query(`[data-block="${id('third', 'text')}"]`)}`, 'light');
  await evaluate(`{ const s = document.createElement('style');
    s.textContent = '[data-section] * { font-family: "DejaVu Serif", Georgia, serif !important }';
    document.head.append(s); }`);
  judge('reader 1024 wide typeface', await evaluate(READ('[data-section]')), true);
  await capture('columns-reader-1024-wide-face', '[data-section]');
  equal(wrong.join('\n'), '');
});
