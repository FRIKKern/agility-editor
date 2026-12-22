// The editor puts words, lists and quotes on an article's line inline, and readers get it from a stylesheet. Hold the
// two together, and leave every other block and every other page alone. dev-left-edge.test.mjs and
// dev-list-room.test.mjs measure the pixels.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS } from '../scripts/lib/dev-live-page.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { SITE_CSS } from '../src/canvas/page-css.js';
import { blockHtml } from '../src/canvas/page-render.js';

const { document } = new JSDOM('').window;
const START = 'padding-inline-start', SIDES = ['margin-inline-start', START];
const QUOTE = [[START, 'var(--inset)'], ['--quote', 'self-start'], ['--quote-words', 'start']];
const items = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => `Item ${i + 1}`);
const steps = items(10).map((text) => ({ title: 'Step', text }));
const quote = { type: 'quote', text: 'Words.' };
const BLOCKS = [
  { id: 'dots', type: 'list', items: items(12) },
  { id: 'numbers', type: 'list', ordered: true, items: items(9) },
  { id: 'ten', type: 'list', ordered: true, items: items(10) },
  { id: 'late', type: 'list', ordered: true, start: 98, items: items(3) },
  { id: 'steps', type: 'steps', steps },
  { id: 'tasks', type: 'list', task: true, items: [{ text: 'One', checked: true }] },
  { id: 'quote', ...quote },
  { id: 'arabic', type: 'quote', text: '« 1. الطعام Good food »', attribution: 'A grower' },
  { id: 'arabic-pull', type: 'pullquote', text: 'الطعام الجيد' },
  { id: 'card', type: 'callout', text: 'Words.' },
  { id: 'columns', type: 'columns', columns: [{ blocks: [{ id: 'within', ...quote }] }] },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A shape' },
  { id: 'words', type: 'paragraph', text: 'Words.' },
];

/** @param {boolean} article */
function draw(article) {
  const section = startPage(), canvas = document.createElement('div');
  section.layout.article = article;
  section.blocks = structuredClone(BLOCKS);
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, fitContent: true });
  return (/** @type {string} */ id) => {
    const node = /** @type {HTMLElement} */ (canvas.querySelector(`[data-block-id="${id}"]`));
    return [node, /** @type {HTMLElement} */ (node.firstElementChild)];
  };
}

test('a list and a quote get the same rule in the editor as for readers', () => {
  const at = draw(true);
  for (const id of ['dots', 'numbers', 'steps']) {
    const [node, list] = at(id);
    deepEqual(SIDES.map((side) => node.style.getPropertyValue(side)), ['', 'var(--inset)'], id);
    for (const css of [LIVE_CSS, SITE_CSS]) {
      for (const side of SIDES) {
        const value = list.style.getPropertyValue(side);
        ok(value && css.includes(`${side}: ${value} !important;`), `${id}: ${side}: ${value}`);
      }
    }
  }
  const [node] = at('quote');
  deepEqual(QUOTE.map(([key]) => [key, node.style.getPropertyValue(key)]), QUOTE);
  const rule = QUOTE.map(([key, value]) => `${key}: ${value};`).join(' ');
  for (const css of [LIVE_CSS, SITE_CSS]) {
    ok(css.includes(`:has(> blockquote):not(:has(> blockquote > p:dir(rtl))) { ${rule} }`));
  }
  equal(at('words')[0].style.getPropertyValue(START), 'var(--inset)');
  equal(at('tasks')[1].style.getPropertyValue(START), '0px');
});

test('a list says how many digits its longest number has, the same in the editor and for readers', () => {
  const at = draw(true);
  for (const [id, digits] of [['dots', ''], ['numbers', ''], ['ten', '2'], ['late', '3'], ['steps', '2']]) {
    const block = BLOCKS.find((b) => b.id === id);
    const page = new JSDOM(blockHtml(block, undefined, new Set(), undefined, 'p', true)).window.document;
    const root = /** @type {HTMLElement} */ (page.querySelector('ol, ul'));
    for (const list of [at(id)[1], root]) equal(list.style.getPropertyValue('--digits').trim(), digits, id);
  }
});

test('pictures, cards and right-to-left quotes keep their place, and without the article look every block does', () => {
  const still = ['arabic', 'arabic-pull', 'card', 'columns', 'photo'];
  for (const [article, ids] of /** @type {[boolean, string[]][]} */ ([[true, still],
    [false, BLOCKS.map(({ id }) => id)]])) {
    const at = draw(article);
    for (const id of ids) {
      ok(!('line' in at(id)[0].dataset), id);
      for (const key of [...SIDES, '--quote']) equal(at(id)[0].style.getPropertyValue(key), '', `${id} ${key}`);
    }
  }
});

test('a quote inside a column of an article is still centred', () => {
  const [node] = draw(true)('columns'), within = node.querySelector('blockquote');
  ok(within?.getAttribute('style')?.includes('justify-items: var(--quote, center)'));
  for (let up = within?.parentElement; up; up = up.parentElement) equal(up.style.getPropertyValue('--quote'), '');
});
