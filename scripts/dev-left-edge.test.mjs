// The title, headings, text and lists of an article start on the same line down the page, in the editor and for
// readers. Words from right to left share a line on the other side. Quotes are centred on the page.
// Pictures, cards and forms keep the wider column.
// Measured on the painted words. Bullets and numbers hang outside the line where the page has room beside it; on a
// narrower one they stand on the line and the words move in (dev-list-room.test.mjs).
import { equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const LONG = 'The first strawberries arrive in the second week of June, and they sell out before eleven. Ask the '
  + 'growers which ones keep, and buy the rest for the same evening.';
const PASTED = 'What to buy in June\nNew potatoes come straight from the field “with the soil on” – that’s how you '
  + 'know. They need no peeling, only a brush and cold water.\n· Strawberries\n· New potatoes\n· Goat’s cheese';
const LINE = ['title', 'intro', 'part', 'text', 'pasted', 'dots', 'small', 'numbers', 'steps', 'brow',
  'long-part', 'button'];
const CENTRED = ['quote', 'arabic-quote'];
const RIGHT = ['arabic-part', 'arabic', 'arabic-list'];
const WIDER = ['photo', 'card', 'form'];
const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'What to buy at the market in June' },
  { id: 'intro', type: 'paragraph', text: 'A short guide to the stalls.' },
  { id: 'part', type: 'heading', level: 2, heading: 'Come early' },
  { id: 'text', type: 'paragraph', text: LONG },
  { id: 'dots', type: 'list', items: ['Strawberries', 'New potatoes', { text: 'Goat’s cheese, from the stall by the '
    + 'gate, which also sells butter and buttermilk until noon' }] },
  { id: 'quote', type: 'quote', text: 'Good food needs little help.', attribution: 'A grower' },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A shape',
    caption: 'The square before it opens.' },
  { id: 'small', type: 'heading', level: 3, heading: 'In this order' },
  { id: 'numbers', type: 'list', ordered: true,
    items: Array.from({ length: 11 }, (_, i) => `Stall number ${i + 1}`) },
  { id: 'pasted', type: 'paragraph', text: PASTED },
  { id: 'long-quote', type: 'quote', text: LONG },
  { id: 'steps', type: 'steps', steps: [{ title: 'Rinse', text: LONG }, { title: 'Boil', text: 'Ten minutes.' }] },
  { id: 'brow', type: 'eyebrow', text: 'Before you go' },
  { id: 'long-part', type: 'heading', level: 2, heading: LONG },
  { id: 'card', type: 'callout', title: 'Closed on Mondays', text: 'The square is empty then.' },
  { id: 'form', type: 'form', title: 'Ask a grower', questions: [{ label: 'Your question' }], submit: 'Send' },
  { id: 'arabic-part', type: 'heading', level: 2, heading: 'السوق في الصباح' },
  { id: 'arabic', type: 'paragraph', text: 'تصل الفراولة الأولى في الأسبوع الثاني من يونيو.' },
  { id: 'arabic-list', type: 'list', items: ['فراولة', 'بطاطس جديدة'] },
  { id: 'arabic-quote', type: 'quote', text: 'الطعام الجيد يحتاج إلى القليل.', attribution: 'مزارع' },
  { id: 'button', type: 'action', label: 'See the map', href: '/map' },
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));

/** Every block's painted words and box in page pixels, from the left edge of the drawn page. */
const READ = `(async () => {
  await document.fonts.ready;
  const grid = document.querySelector('[data-slot=agility-canvas]:not([hidden])');
  const from = (grid.closest('main[data-live]') ?? grid).getBoundingClientRect();
  const out = {};
  for (const block of grid.children) {
    const id = block.dataset.blockId ?? block.querySelector('[data-block]')?.dataset.block;
    const root = block.firstElementChild;
    if (!id || !root) continue;
    const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = document.createRange();
    let left = Infinity, right = -Infinity, lines = new Set();
    for (let node = words.nextNode(); node; node = words.nextNode()) {
      if (!node.data.trim()) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (!r.width) continue;
        left = Math.min(left, r.left); right = Math.max(right, r.right); lines.add(Math.round(r.top));
      }
    }
    const box = root.getBoundingClientRect();
    out[id] = { left: left - from.left, right: right - from.left, lines: lines.size, box: box.left - from.left,
      width: box.width };
  }
  return { width: from.width, out };
})()`;
const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;

test('an article’s words start on one line down the page, in the editor and for readers', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const { view, open, evaluate, send, click } = await lookTab(t, BLOCKS);
  const shot = async (/** @type {string} */ name, /** @type {string} */ selector) => {
    if (!EVIDENCE) return;
    await mkdir(EVIDENCE, { recursive: true });
    const clip = await evaluate(`(() => { const r = ${query(selector)}.getBoundingClientRect();
      return { x: Math.max(0, r.left + scrollX), y: r.top + scrollY, width: r.width, height: r.height, scale: 1 };
    })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    await writeFile(join(EVIDENCE, `${name}.png`), Buffer.from(data, 'base64'));
  };
  /** @type {string[]} */ const wrong = [];
  const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ what) => {
    if (!(Math.abs(a - b) <= 1)) wrong.push(`${what}: ${round(a)}, not ${round(b)}`);
  };
  const EDITOR = '[data-slot=agility-canvas]:not([hidden])';
  for (const width of [390, 768, 1280, 1440, 2560]) {
    for (const [path, ready, page] of [['/', "document.querySelector('bp-agility')?.readOnly === false", EDITOR],
      ['/live', "!!document.querySelector('[data-block=button]')", 'main[data-live]']]) {
      const where = `${width} ${path === '/' ? 'editor' : 'reader'}`, name = where.replace(' ', '-');
      for (const theme of width === 390 || width === 1440 ? ['dark', 'light'] : ['light']) {
        await view(width, theme);
        await open(path, ready, theme);
        await shot(`${name}-${theme}`, page);
      }
      const { width: drawn, out } = await evaluate(READ);
      equal(Object.keys(out).length, BLOCKS.length, where);
      const line = out.intro.left, column = Math.min(out.title.width, out.text.width);
      console.log(where, JSON.stringify({ drawn, column: round(column),
        left: Object.fromEntries(LINE.map((id) => [id, round(out[id].left)])),
        right: Object.fromEntries(RIGHT.map((id) => [id, round(out[id].right)])),
        wider: Object.fromEntries(WIDER.map((id) => [id, [round(out[id].box), round(out[id].width)]])),
        quotes: Object.fromEntries([...CENTRED, 'long-quote'].map((id) =>
          [id, [round(out[id].left), round(out[id].right), out[id].lines]])),
        lines: Object.fromEntries(LINE.map((id) => [id, out[id].lines])) }));
      // A button's words sit inside its own padding, so its box is what stands on the line.
      // So does a list where there is no room for its markers in the margin.
      const boxed = width < 1280 ? ['button', 'dots', 'numbers', 'steps'] : ['button'];
      for (const id of LINE) near(boxed.includes(id) ? out[id].box : out[id].left, line, `${where} ${id}`);
      for (const id of RIGHT) near(out[id].right, line + out.title.width, `${where} ${id}, right edge`);
      for (const id of CENTRED) {
        near((out[id].left + out[id].right) / 2, out.photo.box + out.photo.width / 2, `${where} ${id}, centred`);
      }
      for (const id of WIDER) near(out[id].box, out.photo.box, `${where} ${id}, as wide as a picture`);
      ok(out.photo.box <= line + 1 && out.photo.width >= out.text.width - 1, `${where}: a picture keeps its width`);
    }
  }
  await view(390, 'light');
  await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
  await click('[data-block-id=dots]');
  equal(await evaluate(`${query('[data-block-id=dots]')}.ariaSelected`), 'true');
  await shot('390-chosen-list', '[data-block-id=dots]');
  equal(wrong.join('\n'), '');
});
