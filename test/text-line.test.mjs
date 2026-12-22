// The editor puts words, lists and quotes on an article's line inline, and readers get it from a stylesheet. Hold the
// two together, and leave every other block and every other page alone. dev-left-edge.test.mjs measures the pixels.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS } from '../scripts/lib/dev-live-page.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { SITE_CSS } from '../src/canvas/page-css.js';
import { canvasType } from '../src/canvas/prose.js';

const { document } = new JSDOM('').window;
const SIDES = ['margin-inline-start', 'padding-inline-start'];
const BLOCKS = [
  { id: 'dots', type: 'list', items: ['One', 'Two'] },
  { id: 'numbers', type: 'list', ordered: true, items: ['One', 'Two'] },
  { id: 'steps', type: 'steps', steps: [{ title: 'One', text: 'First.' }] },
  { id: 'quote', type: 'quote', text: 'Words.' },
  { id: 'card', type: 'callout', text: 'Words.' },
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
    for (const css of [LIVE_CSS, SITE_CSS]) {
      for (const side of SIDES) {
        const room = node.style.getPropertyValue(side), hang = list.style.getPropertyValue(side);
        ok(room && hang, `${id} ${side}: ${room} / ${hang}`);
        ok(css.includes(`${side}: ${room};`), `${id}: the block's ${side}`);
        ok(css.includes(`${side}: ${hang} !important;`), `${id}: the list's ${side}`);
      }
    }
  }
  for (const id of ['quote', 'words']) equal(at(id)[0].style.getPropertyValue(SIDES[1]), 'var(--inset)', id);
  for (const { id } of BLOCKS) equal('line' in at(id)[0].dataset, !['card', 'photo'].includes(id), id);
});

test('pictures and cards keep their place, and a page without the article look keeps all of them', () => {
  for (const [article, ids] of /** @type {[boolean, string[]][]} */ ([[true, ['card', 'photo']],
    [false, BLOCKS.map(({ id }) => id)]])) {
    const at = draw(article);
    for (const id of ids) for (const side of SIDES) equal(at(id)[0].style.getPropertyValue(side), '', `${id} ${side}`);
  }
});

test('only an article starts its quotes on the line', () => {
  const canvas = document.createElement('div');
  canvasType(canvas, true);
  equal(canvas.style.getPropertyValue('--quote'), 'self-start');
  canvasType(canvas, false);
  equal(canvas.style.getPropertyValue('--quote'), '');
});
