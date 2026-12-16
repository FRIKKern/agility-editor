// Golden paragraphs store their words as portable-doc text nodes, `content: [{ type: 'text', value }]`. Every one of
// them is drawn with its words on the canvas and on /live, never as an empty cell or a bare type name, and a hostile
// value stays text on both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { isRichParagraph, paragraphWords } from '../src/model/block-words.js';
import { validateSection } from '../src/model/place.js';
import { liveReaderBlock } from '../src/model/reader-words.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const ROOT = new URL('../goldens/', import.meta.url);

/** A text-node paragraph: content is a nonempty list of `{ type: 'text', value: string }`. @param {any} block */
const textNodeParagraph = (block) => block.type === 'paragraph' && Array.isArray(block.content)
  && block.content.length > 0 && block.content.every((node) => node?.type === 'text' && typeof node.value === 'string');

/** Barkpark's goldens name grid tokens bare ("md"); this repo's seam 1 spells them "token:row.md". @param {any} s */
function spelled(s) {
  const out = structuredClone(s);
  const { row, gap } = out.layout.grid;
  out.layout.grid = { row: row.startsWith('token:') ? row : `token:row.${row}`,
    gap: gap.startsWith('token:') ? gap : `token:gap.${gap}` };
  out.layout.relations ??= [];
  return out;
}

/** Every golden section that holds a text-node paragraph, in this repo's spelling. */
function goldenSections() {
  return readdirSync(ROOT).flatMap((dir) => readdirSync(new URL(`${dir}/`, ROOT)).flatMap((file) => {
    const golden = JSON.parse(readFileSync(new URL(`${dir}/${file}`, ROOT), 'utf8'));
    return ['before', 'after'].flatMap((key) => (golden[key]?.blocks ?? [])
      .filter((block) => block.type === 'section' && block.blocks.some(textNodeParagraph))
      .map((section) => ({ name: `${dir}/${file} ${key}`, section: spelled(section) })));
  }));
}

/** @param {any} block */
const wordsOf = (block) => block.content.map((node) => node.value).join('');

/** @param {any} section */
function drawCanvas(section) {
  const { window } = new JSDOM('<div data-slot="agility-canvas"></div>');
  globalThis.CSS ??= /** @type {any} */ ({ escape: (/** @type {string} */ s) => s });
  const canvas = /** @type {HTMLElement} */ (window.document.querySelector('div'));
  assert.ok(renderCanvas(canvas, section, 'wide', { selected: [], lifted: null }));
  return { window, canvas };
}

const sections = goldenSections();

test('the goldens hold text-node paragraphs, and each section they sit in is valid once spelled here', () => {
  const paragraphs = sections.flatMap(({ section }) => section.blocks.filter(textNodeParagraph));
  assert.ok(sections.length >= 10, `${sections.length} golden sections hold a text-node paragraph`);
  assert.ok(new Set(paragraphs.map(({ id }) => id)).size >= 5, 'paragraphs from several goldens');
  for (const { name, section } of sections) assert.deepEqual(validateSection(section), [], name);
});

test('every golden text-node paragraph reads its words, and readers do not miss it', () => {
  for (const { name, section } of sections) {
    for (const block of section.blocks.filter(textNodeParagraph)) {
      const words = wordsOf(block);
      assert.match(words, /\S/, `${name} ${block.id} has words to show`);
      assert.equal(paragraphWords(block), words, `${name} ${block.id}`);
      assert.equal(isRichParagraph(block), true, `${name} ${block.id} stays rich, so it is not typed over`);
      assert.ok(liveReaderBlock(block, []), `${name} ${block.id} is drawn for readers`);
    }
  }
});

test('the canvas draws each golden paragraph with its words', () => {
  for (const { name, section } of sections) {
    const { window, canvas } = drawCanvas(section);
    try {
      for (const block of section.blocks.filter(textNodeParagraph)) {
        const cell = canvas.querySelector(`[data-block-id="${block.id}"]`);
        assert.ok(cell, `${name} ${block.id} has a cell`);
        const p = cell.querySelector('p');
        assert.equal(p?.textContent, wordsOf(block), `${name} ${block.id}`);
        assert.match(cell.getAttribute('aria-label') ?? '', new RegExp(wordsOf(block).split(' ')[0]),
          `${name} ${block.id} is said with its words`);
      }
    } finally {
      window.close();
    }
  }
});

test('/live draws each golden paragraph with its words, in its own block', () => {
  for (const { name, section } of sections) {
    const html = renderLive({ section, fields: [] }, 'wide', []);
    for (const block of section.blocks.filter(textNodeParagraph)) {
      const cell = new RegExp(`<p data-block="${block.id}" dir="auto"[^>]*>([^<]*)</p>`).exec(html);
      assert.ok(cell, `${name} ${block.id} is drawn on /live`);
      assert.equal(cell[1], wordsOf(block), `${name} ${block.id}`);
    }
  }
});

test('a hostile text-node value stays text on the canvas and on /live', () => {
  const [{ section: golden }] = sections;
  const section = structuredClone(golden);
  const block = section.blocks.find(textNodeParagraph);
  const value = '<img src=x onerror=alert(1)> & "quoted" </p><script>alert(2)</script>';
  block.content = [{ type: 'text', value }, { type: 'text', value: ' after' }];
  const html = renderLive({ section, fields: [] }, 'wide', []);
  assert.equal(html.includes('<img src=x'), false);
  assert.equal(html.includes('<script>alert'), false);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &amp; '), 'escaped on /live');
  const { window, canvas } = drawCanvas(section);
  try {
    const cell = canvas.querySelector(`[data-block-id="${block.id}"]`);
    assert.equal(cell?.querySelector('p')?.textContent, `${value} after`);
    assert.equal(cell?.querySelector('img, script'), null, 'no element is made from the words');
  } finally {
    window.close();
  }
});

test('a paragraph whose text nodes are malformed draws no words, never a throw or a getter', () => {
  const [{ section: golden }] = sections;
  const section = structuredClone(golden);
  const block = section.blocks.find(textNodeParagraph);
  const getter = { type: 'text' };
  Object.defineProperty(getter, 'value', { get: () => assert.fail('read value accessor'), enumerable: true });
  const content = [getter, { type: 'text', value: 7 }, { type: 'text', value: { text: '' } }];
  content.length = 5;
  block.content = content;
  assert.equal(paragraphWords(block), '');
  assert.equal(liveReaderBlock(block, []), undefined, 'readers see an empty cell');
  const html = renderLive({ section, fields: [] }, 'wide', []);
  assert.equal(new RegExp(`data-block="${block.id}"`).test(html), false);
  const { window, canvas } = drawCanvas(section);
  try {
    // As with `content: []`, the cell stays and its paragraph is empty: nothing from a getter or a non-string shows.
    assert.equal(canvas.querySelector(`[data-block-id="${block.id}"] p`)?.textContent, '');
  } finally {
    window.close();
  }
});
