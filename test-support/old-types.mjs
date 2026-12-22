// The 46 PortableDoc examples and two invented types on every reader surface, as plain text. Used by old-types*.mjs.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { project } from '../src/chrome/tui-project.js';
import { readerState } from '../src/model/bound-display.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderTuiFrame } from '../src/ops/tui-render.js';

const read = (/** @type {number} */ part) =>
  JSON.parse(readFileSync(new URL(`./portable-examples-${part}.json`, import.meta.url), 'utf8')).examples;
/** @type {Record<string, { block: any, words: string[] }>} */
export const EXAMPLES = { ...read(1), ...read(2) };

/** Types no code has heard of, saved whole and shown to their author alone. `words`: what a reader sees. */
export const INVENTED = {
  'x-forecast': {
    block: { type: 'x-forecast', headline: 'Rain by noon', text: 'Bring a coat.', caption: 'Coast only',
      mode: 'raw_mode', none: null, zero: 0, off: false, empty: '', list: [], map: {}, 'a.b': 1, _key: 'k1',
      feed: 'https://private.example/feed.json', deep: { a: [{ b: [1, null, 'é\u2028'] }] } },
    words: [], author: ['headline: Rain by noon', 'text: Bring a coat.', 'caption: Coast only', 'mode: raw_mode',
      'feed: https://private.example/feed.json'],
  },
  'section with x-inner': {
    block: { type: 'section', unknown: { keep: [1, { a: null }] }, blocks: [
      { type: 'paragraph', content: [{ type: 'text', value: 'Before it.' }] },
      { type: 'x-inner', title: 'Inside', items: [{ label: 'High', value: 12 }, { label: 'Low', value: 4 }],
        odd: [null] },
      { type: 'paragraph', content: [{ type: 'text', value: 'After it.' }] }] },
    words: ['Before it.', 'After it.'], author: ['title: Inside', 'label: High', 'value: 12', 'label: Low'],
  },
};

/** What the test can't look for words in, and what each surface must give instead. */
export const WORDLESS = {
  divider: { why: 'a rule has no words', web: /<hr data-block="old">/, email: /^$/, terminal: /^─+$/ },
  heatmap: { why: 'its cells are numbers with no labels', says: 'Heatmap: can’t be shown here.' },
  video: { why: 'a film with no title or caption', says: 'Video: can’t be shown here.' },
};

/** A stored page with the block under test between two paragraphs, and the document's own field values.
 * @param {any} block @param {Record<string, unknown>} [values] */
export const pageOf = (block, values = {}) => ({
  id: 'story', draft: false, rev: 'a', updatedAt: null, values,
  fields: Object.keys(values).map((name) => ({ name, title: 'A field', type: 'portableDoc' })),
  readingOrder: ['top', 'old', 'end'],
  sections: [{ id: 'sec', type: 'section', blocks: [{ id: 'top', type: 'paragraph', text: 'Above' },
    { ...structuredClone(block), id: 'old' }, { id: 'end', type: 'paragraph', text: 'Below' }],
  layout: { mode: 'place', grid: { gap: 'token:gap.m', row: 'token:row.m' }, relations: [], frames: {
    wide: { ref: true, cols: 24, places: { top: { area: [1, 1, 2, 13] }, old: { area: [2, 1, 3, 13] },
      end: { area: [3, 1, 4, 13] } } }, compact: { cols: 8, derived: true } } } }],
});

const { DOMParser } = new JSDOM('').window;
/** An element's words, a picture's alt among them. @param {string} html @param {string} selector */
function textAt(html, selector) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const drawn = document.querySelector(selector), node = drawn?.closest('[data-slot=agility-block]') ?? drawn;
  if (!node) return '';
  for (const image of node.querySelectorAll('img')) image.replaceWith(`${image.alt} `);
  for (const line of node.querySelectorAll('br')) line.replaceWith('\n');
  return node.textContent;
}

/** The surfaces' own state for Email and Terminal, as the previews get it. @param {any} page */
const state = (page) => readerState(page.sections[0], page.fields, page.values);

/** The published page, or the findings that stopped it. @param {any} page @param {object} [options] */
function published(page, options) {
  const { status, findings, html } = /** @type {any} */ (renderPageShape(page, options));
  if (status !== 200) throw new Error(`The page was not drawn (${status}): ${JSON.stringify(findings)}`);
  return html;
}

/** Email's HTML, or the findings that stopped it. @param {any} page */
export function emailOf(page) {
  const { section, context, gaps } = state(page);
  const mail = inspectSection(section, context, /** @type {any[]} */ (section.blocks), gaps);
  if (!mail.html) throw new Error(`Email was not built: ${JSON.stringify(mail.findings)}`);
  return mail.html;
}

/** Terminal's frame without its borders. @param {any} page */
export function terminalOf(page, cols = 120) {
  const { panes } = project(/** @type {any} */ (state(page).section), {}, []);
  const pane = panes.filter(({ id }) => id === 'old');
  return pane.length ? renderTuiFrame(pane, { cols }).split('\n').slice(1, -1)
    .map((row) => row.slice(1, -1).trim()).join('\n').trim() : '';
}

/** The editor's canvas as the element draws it (element/bp-agility.js), without the type's label and the handles. What
 * readers don't see of the block is listed after its words.
 * @param {any} page */
export function editorOf(page) {
  const { window } = new JSDOM('<main></main>'), canvas = window.document.querySelector('main');
  renderCanvas(canvas, page.sections[0], 'wide', { selected: [], lifted: null, fields: page.fields,
    values: page.values, fitContent: true });
  const tile = canvas.querySelector('[data-block-id=old]');
  for (const own of tile.querySelectorAll('[data-slot=agility-read-only], [data-resize]')) own.remove();
  for (const image of tile.querySelectorAll('img')) image.replaceWith(`${image.alt} `);
  const text = tile.textContent;
  window.close();
  return text;
}

/** Each surface's words for the block under test. @type {Record<string, (page: any) => string>} */
export const SURFACES = {
  'published page': (page) => textAt(published(page), '[data-block=old]'),
  'published page, phone': (page) => textAt(published(page, { frame: 'compact' }), '[data-block=old]'),
  '/live': (page) => textAt(renderLive({ ...page, section: page.sections[0] }, 'wide', []), '[data-block=old]'),
  email: (page) => textAt(emailOf(page), '[data-block-id=old]'),
  'email, text part': (page) => renderMailPlainText({ blocks: [page.sections[0].blocks[1]], values: page.values }),
  terminal: terminalOf,
  editor: editorOf,
};

const squash = (/** @type {string} */ text) => text.replace(/\s+/gu, '');

/** The words that are missing, or out of order. White space is not compared: a surface wraps where it must.
 * @param {string} text @param {readonly string[]} words */
export function missing(text, words) {
  const shown = squash(text);
  let from = 0;
  return words.filter((word) => {
    const at = shown.indexOf(squash(word), from);
    if (at >= 0) from = at + squash(word).length;
    return at < 0;
  });
}
