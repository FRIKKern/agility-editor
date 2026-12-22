// A list's markers hang the same whatever way its words read: beside one point in Hebrew, in a list that is all
// Arabic, and on a page that reads from right to left. In the editor, on the live page and on a published site page.
// Its words from right to left still end with the column. On a phone the marker stands on the line, as in every list.
import { equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { lookTab, query } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { startPage } from './lib/start-page.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const twelve = (/** @type {string} */ word) => Array.from({ length: 12 }, (_, i) => `${word} ${i + 1}`);
const LONG = 'Goat’s cheese from the stall by the gate, which also sells butter and buttermilk until noon.';
const place = (/** @type {any[]} */ blocks) => blocks.map((block, i) =>
  ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
/** @type {Record<string, { dir: string, blocks: any[] }>} */ const PAGES = {
  plain: { dir: 'ltr', blocks: place([
    { id: 'title', type: 'heading', level: 1, heading: 'At the market' },
    { id: 'intro', type: 'paragraph', text: LONG },
    { id: 'dots', type: 'list', items: ['Strawberries', LONG, { text: 'Cheese', children: [{ type: 'list',
      items: ['Goat', LONG] }] }] },
    { id: 'numbers', type: 'list', ordered: true, items: twelve('Stall number') },
    { id: 'steps', type: 'steps', steps: [{ title: 'Rinse', text: LONG }, { title: 'Boil' }] },
    { id: 'tasks', type: 'list', task: true, items: ['Bring a bag', LONG] },
  ]) },
  mixed: { dir: 'ltr', blocks: place([
    { id: 'title', type: 'heading', level: 1, heading: 'At the market' },
    { id: 'intro', type: 'paragraph', text: 'A short guide to the stalls.' },
    { id: 'dots', type: 'list', items: ['Strawberries', 'תותים', LONG] },
    { id: 'numbers', type: 'list', ordered: true, items: [...twelve('Stall number').slice(0, 11), 'דוכן אחרון'] },
    { id: 'steps', type: 'steps', steps: [{ title: 'Rinse', text: 'In cold water.' }, { title: 'לבשל' }] },
    { id: 'tasks', type: 'list', task: true, items: ['Bring a bag', 'להביא תיק'] },
    { id: 'arabic', type: 'list', items: ['فراولة', 'بطاطس جديدة', 'جبن الماعز'] },
  ]) },
  rtl: { dir: 'rtl', blocks: place([
    { id: 'title', type: 'heading', level: 1, heading: 'السوق في الصباح' },
    { id: 'intro', type: 'paragraph', text: 'تصل الفراولة الأولى في الأسبوع الثاني من يونيو.' },
    { id: 'dots', type: 'list', items: ['فراولة', 'Strawberries', 'بطاطس جديدة'] },
    { id: 'numbers', type: 'list', ordered: true, items: twelve('كشك رقم') },
  ]) },
};

/** A page as a site publishes it. @param {any[]} blocks */
function sitePage(blocks) {
  const section = startPage();
  section.blocks = blocks.map(({ wide: _w, compact: _c, ...block }) => block);
  for (const frame of /** @type {const} */ (['wide', 'compact'])) {
    section.layout.frames[frame].places = Object.fromEntries(blocks.map((b) => [b.id, { area: b[frame] }]));
  }
  const page = renderPageShape({ id: 'market', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
    sections: [section], fields: [], readingOrder: section.blocks.map(({ id }) => id) });
  ok('css' in page, 'the site page is drawn');
  return '<!doctype html><meta name="viewport" content="width=device-width"><style>body { margin: 0 }\n'
    + `${page.css}</style>${page.html}`;
}

/** Where the title's box, each list's box and the words of its points start and end, from the page's own start. */
const READ = `(async () => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const grid = document.querySelector('[data-slot=agility-canvas]:not([hidden])'), all = grid.getBoundingClientRect();
  const rtl = getComputedStyle(grid).direction === 'rtl';
  const from = (r) => rtl ? { start: all.right - r.right, end: all.right - r.left }
    : { start: r.left - all.left, end: r.right - all.left };
  const root = (id) => grid.querySelector(':scope > [data-block-id=' + id + '] > *, [data-block=' + id + ']');
  const lists = {};
  for (const id of ['dots', 'numbers', 'steps', 'tasks', 'arabic']) {
    const list = root(id);
    if (!list) continue;
    lists[id] = { ...from(list.getBoundingClientRect()), points: [...list.children].map((li) => {
      const node = document.createTreeWalker(li, NodeFilter.SHOW_TEXT).nextNode(), range = document.createRange();
      range.selectNodeContents(node);
      const turned = (getComputedStyle(node.parentElement).direction === 'rtl') !== rtl;
      return { turned, ...from(range.getBoundingClientRect()) };
    }) };
  }
  return { inside: document.documentElement.scrollWidth <= innerWidth,
    title: from(root('title').getBoundingClientRect()), lists };
})()`;
const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;

test('a list’s markers hang the same whatever way its words read', { timeout: 300000, skip: !findChrome() },
  async (t) => {
    const { seed, view, open, evaluate, send } = await lookTab(t, PAGES.plain.blocks);
    /** @type {string[]} */ const wrong = [];
    const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ what) => {
      if (!(Math.abs(a - b) <= 1)) wrong.push(`${what}: ${round(a)}, not ${round(b)}`);
    };
    for (const [name, { dir, blocks }] of Object.entries(PAGES)) {
      await seed(blocks);
      for (const width of [390, 1440]) {
        for (const surface of ['editor', 'live', 'site']) {
          await view(width, 'light');
          if (surface === 'site') {
            const { frameTree } = await send('Page.getFrameTree');
            await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: sitePage(blocks) });
          } else {
            await open(surface === 'editor' ? '/' : '/live', surface === 'editor'
              ? "document.querySelector('bp-agility')?.readOnly === false" : "!!document.querySelector('[data-block]')",
            'light');
          }
          await evaluate(`document.documentElement.dir = '${dir}'`);
          const { inside, title, lists } = await evaluate(READ), where = `${name} ${width} ${surface}`;
          console.log(where, JSON.stringify({ inside, title, lists }, (_, v) => typeof v === 'number' ? round(v) : v));
          if (!inside) wrong.push(`${where}: wider than the window`);
          for (const [id, { start, end, points }] of Object.entries(lists)) {
            const what = `${where} ${id}`, hangs = width === 1440 && id !== 'tasks';
            if (hangs !== start < title.start - 1) wrong.push(`${what}: ${hangs ? 'doesn’t hang' : 'hangs'}`);
            if (name !== 'plain') near(end, title.end, `${what}, its end`);
            points.forEach((/** @type {any} */ point, /** @type {number} */ i) => {
              if (point.turned) near(point.end, title.end, `${what} ${i + 1}, its first word`);
              else if (hangs) near(point.start, title.start, `${what} ${i + 1}, its first word`);
            });
            if (!hangs) near(start, title.start, `${what}, its start`);
          }
          if (EVIDENCE) {
            await mkdir(EVIDENCE, { recursive: true });
            const clip = await evaluate(`(() => { const r = ${query('[data-slot=agility-canvas]:not([hidden])')}
              .getBoundingClientRect();
              return { x: 0, y: r.top + scrollY, width: innerWidth, height: r.height, scale: 1 };
            })()`);
            const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
            await writeFile(join(EVIDENCE, `${name}-${width}-${surface}.png`), Buffer.from(data, 'base64'));
          }
        }
      }
    }
    equal(wrong.join('\n'), '');
  });
