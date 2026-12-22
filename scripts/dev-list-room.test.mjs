// A list's bullets and numbers are whole wherever an article is read or written: inside its section, on the page, and
// clear of the frame around a chosen block. On phones, with text twice as large, and with numbers of three digits.
// Check page holds a page to the same, so an article with a list and steps has to pass it at all of its widths.
import { equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';
import { startPage } from './lib/start-page.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const items = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => `Stall number ${i + 1}`);
const LISTS = [
  { id: 'dots', type: 'list', items: items(3) },
  { id: 'numbers', type: 'list', ordered: true, items: items(11) },
  { id: 'steps', type: 'steps', steps: items(11).map((title) => ({ title, text: 'Ten minutes.' })) },
  { id: 'many', type: 'list', ordered: true, items: items(120) },
];
const LAST = { dots: '•', numbers: '11. ', steps: '11. ', many: '120. ' };
const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'At the market' },
  { id: 'intro', type: 'paragraph', text: 'A short guide to the stalls.' },
  ...LISTS,
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const EDITOR = "document.querySelector('bp-agility')?.readOnly === false";
const READER = "!!document.querySelector('[data-block=many]')";
// A chosen block's edge: its border and the ring inside it (layout.css).
const FRAME = 5;

/** The same page as a site publishes it. */
function sitePage() {
  const section = startPage();
  section.blocks = BLOCKS.map(({ wide: _w, compact: _c, ...block }) => block);
  for (const frame of /** @type {const} */ (['wide', 'compact'])) {
    section.layout.frames[frame].places = Object.fromEntries(BLOCKS.map((b) =>
      [b.id, /** @type {import('../src/model/types.js').Place} */ ({ area: b[frame] })]));
  }
  const page = renderPageShape({ id: 'market', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
    sections: [section], fields: [], readingOrder: section.blocks.map(({ id }) => id) });
  ok('css' in page, 'the site page is drawn');
  return '<!doctype html><meta name="viewport" content="width=device-width"><style>body { margin: 0 }\n'
    + `${page.css}</style>${page.html}`;
}

/** Each list's box, the first of its words and the width its widest marker paints, in window pixels. */
const READ = `(async () => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const grid = document.querySelector('[data-slot=agility-canvas]:not([hidden])');
  const { left, right } = grid.getBoundingClientRect(), last = ${JSON.stringify(LAST)}, lists = {};
  const words = (root) => {
    const node = document.createTreeWalker(root, NodeFilter.SHOW_TEXT).nextNode(), range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect().left;
  };
  for (const id in last) {
    const root = grid.querySelector(':scope > [data-block-id=' + id + '] > *, [data-block=' + id + ']');
    const block = root.parentElement.getBoundingClientRect(), box = root.getBoundingClientRect();
    const probe = document.createElement('span');
    probe.style.cssText = 'position: absolute; white-space: pre;';
    probe.textContent = last[id];
    root.firstElementChild.append(probe);
    const marker = probe.getBoundingClientRect().width;
    probe.remove();
    lists[id] = { block: block.left, left: box.left, right: box.right, words: words(root), marker };
  }
  const intro = grid.querySelector('[data-block-id=intro] > p, [data-block=intro]');
  return { left, right, line: words(intro), size: parseFloat(getComputedStyle(intro).fontSize), lists };
})()`;
const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;

test('a list keeps its bullets and numbers whole on narrow pages, with large text and in the editor’s frame', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const { view, open, evaluate, send } = await lookTab(t, BLOCKS);
  const shot = async (/** @type {string} */ name, /** @type {string} */ selector, most = Infinity) => {
    if (!EVIDENCE) return;
    await mkdir(EVIDENCE, { recursive: true });
    const clip = await evaluate(`(() => { const r = ${query(selector)}.getBoundingClientRect();
      return { x: 0, y: Math.max(0, r.top + scrollY - 8), width: innerWidth, height: r.height + 16, scale: 1 };
    })()`);
    clip.height = Math.min(clip.height, most);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
    await writeFile(join(EVIDENCE, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const site = sitePage();
  /** @type {string[]} */ const wrong = [];
  for (const width of [320, 390, 480, 768, 1440]) {
    for (const large of [false, true]) {
      for (const surface of ['editor', 'live', 'site']) {
        await view(width, 'light');
        if (surface === 'site') {
          const { frameTree } = await send('Page.getFrameTree');
          await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: site });
        } else await open(surface === 'editor' ? '/' : '/live', surface === 'editor' ? EDITOR : READER, 'light');
        await evaluate(`document.documentElement.style.fontSize = '${large ? 32 : 16}px'`);
        const { left, right, line, size, lists } = await evaluate(READ);
        const where = `${width} ${large ? '200%' : '100%'} ${surface}`;
        ok(large ? size >= 32 : size <= 20, `${where}: text of ${size}px`);
        for (const [id, { block, left: from, right: to, words, marker }] of Object.entries(lists)) {
          // A bullet stands closer to its words than a space: its place, not its glyph, is held by the box below.
          const start = words - marker, hung = from < line - 1;
          if (start < left - 0.5) wrong.push(`${where} ${id}: number at ${round(start)}, page from ${round(left)}`);
          if (from < left || to > right + 0.5) wrong.push(`${where} ${id}: box at ${round(from)} leaves the section`);
          if (surface === 'editor' && start < block + FRAME - 0.5) {
            wrong.push(`${where} ${id}: number at ${round(start)}, frame to ${round(block + FRAME)}`);
          }
          if (Math.abs((hung ? words : from) - line) > 1) wrong.push(`${where} ${id}: off the line at ${round(line)}`);
          if (width === 1440 && !large && !hung) wrong.push(`${where} ${id}: room to hang, and it doesn't`);
          if (width < 768 && hung) wrong.push(`${where} ${id}: hangs in a margin too small for it`);
        }
        console.log(where, JSON.stringify({ section: round(left), line: round(line), lists: Object.fromEntries(
          Object.entries(lists).map(([id, l]) => [id, [l.block, l.left, l.words - l.marker, l.words].map(round)])) }));
        const name = `room-${width}-${large ? 200 : 100}-${surface}`;
        if (surface === 'editor' && width < 768) {
          await evaluate(`${query('bp-agility')}.select(['numbers'])`);
          await until(() => evaluate(`${query('[data-block-id=numbers]')}.ariaSelected`), (on) => on === 'true');
          await shot(`${name}-chosen`, '[data-block-id=numbers]');
          await evaluate(`${query('bp-agility')}.select(['many'])`);
          await until(() => evaluate(`${query('[data-block-id=many]')}.ariaSelected`), (on) => on === 'true');
          await shot(`${name}-chosen-many`, '[data-block-id=many]', 6000);
        } else if (surface === 'site') await shot(name, '[data-section]', 2400);
      }
    }
  }
  equal(wrong.join('\n'), '');
});

test('Check page passes an article with lists and steps at every width it measures', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const { view, open, evaluate, click } = await lookTab(t, BLOCKS, undefined, { prove });
  await view(1280, 'light');
  await open('/', EDITOR, 'light');
  await click('#check [data-slot=button]');
  const bundle = await until(() => evaluate("document.querySelector('bp-agility').proofBundle"), Boolean);
  const failed = bundle.laws.filter((/** @type {{ status: string }} */ { status }) => status !== 'pass');
  console.log('Check page', bundle.status, JSON.stringify(failed), JSON.stringify(bundle.diffs));
  equal(bundle.status, 'pass', JSON.stringify(failed));
});
