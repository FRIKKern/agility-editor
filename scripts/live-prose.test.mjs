import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { canvasLabel, renderCanvas } from '../src/canvas/grid.js';
import { buildProse, CARD, METRIC, proseHtml, QUOTE as RULED } from '../src/canvas/prose.js';
import { displayBlock } from '../src/model/bound-display.js';
import { createM1Page } from '../src/model/m1-page.js';
import { escapeHtml } from './lib/barkui-serve.mjs';
import { renderLive } from './lib/dev-live-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;
const MARK = 'data-block="b"';
const CALLOUT = { id: 'b', type: 'callout', title: 'Take note', text: 'Add a key detail.' };
const QUOTE = { id: 'b', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };
const RICH = [{ children: [{ text: 'Read ' }, { text: 'carefully & slowly', marks: ['strong'] }] }];
const QUIET = ' style="color: inherit;"';
const CARDED = `${MARK} style="${CARD}"`;
// A quote is set in from a muted rule, its words slanted.
const QUOTED = `${MARK} style="${RULED}"`;
const SLANT = ' style="margin: 0; font-style: italic;"';

/** The block as the live page writes it, and as the canvas draws it, from the same shown block. */
function both(/** @type {any} */ block, fields = []) {
  const shown = displayBlock(block, {}, fields);
  return {
    live: proseHtml(shown, { mark: MARK, escape: escapeHtml, fields }),
    canvas: buildProse(document, shown, canvasLabel(shown), fields).outerHTML,
  };
}

test('a callout draws its title above its body on a card, a quote its text above its attribution', () => {
  equal(both(CALLOUT).live, `<div ${CARDED}><p dir="auto"><strong>Take note</strong></p>`
    + '<p dir="auto">Add a key detail.</p></div>');
  equal(both(QUOTE).live, `<blockquote ${QUOTED}><p dir="auto"${SLANT}>Good tools stay out of the way.</p>`
    + `<footer dir="auto"${QUIET}><small>— A designer</small></footer></blockquote>`);
});

test('a paragraph keeps its words and uses automatic direction', () => {
  equal(both({ id: 'b', type: 'paragraph', text: 'Fish & chips' }).live, `<p ${MARK} dir="auto">Fish &amp; chips</p>`);
  equal(both({ id: 'b', type: 'paragraph', content: 'From content' }).live, `<p ${MARK} dir="auto">From content</p>`);
  equal(both({ id: 'b', type: 'paragraph', text: '' }).live, `<p ${MARK} dir="auto"></p>`);
});

test('a missing part is left out, never drawn empty', () => {
  equal(both({ ...CALLOUT, title: undefined }).live, `<div ${CARDED}><p dir="auto">Add a key detail.</p></div>`);
  equal(both({ ...CALLOUT, text: '' }).live, `<div ${CARDED}><p dir="auto"><strong>Take note</strong></p></div>`);
  equal(both({ ...CALLOUT, title: '', text: '' }).live, `<div ${CARDED}></div>`);
  equal(both({ id: 'b', type: 'callout', content: '' }).live, `<div ${CARDED}></div>`);
  equal(both({ ...QUOTE, attribution: ' ' }).live,
    `<blockquote ${QUOTED}><p dir="auto"${SLANT}>Good tools stay out of the way.</p></blockquote>`);
});

test('a quote with empty text draws only its attribution on the canvas and live page', () => {
  const block = { id: 'q-7f3', type: 'quote', text: '', attribution: 'Me' };
  const { live, canvas } = both(block);
  equal(live, `<blockquote ${QUOTED}><footer dir="auto"${QUIET}><small>— Me</small></footer></blockquote>`);
  equal(canvas, live.replace(` ${MARK}`, ''));
});

test('a bound callout keeps its title and shows its placeholder as the body', () => {
  const fields = [{ name: 'note', title: 'Key detail' }];
  equal(both({ ...CALLOUT, binding: { field: 'note' } }, fields).live,
    `<div ${MARK} style="${CARD} overflow-wrap: anywhere;"><p dir="auto"><strong>Take note</strong></p>`
    + '<p dir="auto">[Key detail: no value yet]</p></div>');
});

test('a callout card is a tint with an accent rule, all in BarkUI tokens; a quote and a paragraph have none', () => {
  // The muted hover step stands off the cream paper and the dark background.
  equal(CARD, 'background: var(--ui-muted-hover, var(--ui-muted)); '
    + 'border-inline-start: calc(var(--ui-spacing, 0.25rem)*1) solid var(--ui-primary); '
    + 'border-radius: var(--ui-radius, 0.375rem); '
    + 'border-start-start-radius: 0; border-end-start-radius: 0; '
    + 'padding: calc(var(--ui-spacing, 0.25rem)*3) calc(var(--ui-spacing, 0.25rem)*4);');
  equal(both(CALLOUT).canvas.includes(CARD), true);
  for (const block of [QUOTE, { id: 'b', type: 'paragraph', text: 'Plain' }])
    equal(/--ui-muted(?:-hover)?\)/.test(both(block).canvas), false, block.type);
});

test('rich prose uses the displayed words and explicit empty content stays empty', () => {
  equal(both({ id: 'b', type: 'paragraph', content: [] }).live, `<p ${MARK} dir="auto"></p>`);
  equal(both({ id: 'b', type: 'quote', content: RICH }).live,
    `<blockquote ${QUOTED}><p dir="auto"${SLANT}>Read carefully &amp; slowly</p></blockquote>`);
  equal(both({ id: 'b', type: 'callout', content: RICH }).live,
    `<div ${CARDED}><p dir="auto">Read carefully &amp; slowly</p></div>`);
  equal(both({ id: 'b', type: 'callout', content: [] }).live, `<div ${CARDED}></div>`);
  const callout = both({ id: 'b', type: 'callout', text: [] });
  equal(callout.live, `<div ${CARDED}></div>`);
  equal(callout.canvas, `<div style="${CARD}"></div>`);
  equal(both({ id: 'b', type: 'body', text: 'Plain body text' }).live, `<p ${MARK} dir="auto">Plain body text</p>`);
});

test('the canvas and the live page draw authored prose alike', () => {
  for (const block of [CALLOUT, QUOTE, { ...CALLOUT, title: undefined }, { ...CALLOUT, text: '' },
    { ...QUOTE, attribution: undefined }, { ...QUOTE, text: '<b>&</b>', attribution: '"Them" & <us>' },
    { ...CALLOUT, binding: { field: 'note' } }, { id: 'b', type: 'paragraph', text: 'Plain' },
    { id: 'b', type: 'paragraph', content: [] }, { ...QUOTE, text: undefined, content: RICH },
    { ...CALLOUT, text: undefined, content: RICH }]) {
    const { live, canvas } = both(block);
    // Parsed, so an escaped quote in the live text and a bare one on the canvas read alike.
    const parsed = document.createElement('template');
    parsed.innerHTML = live.replace(` ${MARK}`, '');
    equal(canvas, parsed.content.firstElementChild?.outerHTML, JSON.stringify(block));
  }
});

test('wordless prose keeps its type name on the canvas and an empty element on the live page', () => {
  const paragraph = both({ id: 'b', type: 'paragraph' });
  equal(paragraph.canvas, '<p dir="auto">Paragraph</p>');
  equal(paragraph.live, `<p ${MARK} dir="auto"></p>`);
  const callout = both({ id: 'b', type: 'callout' });
  equal(callout.canvas, `<div style="${CARD}"><p dir="auto">Callout</p></div>`);
  equal(callout.live, `<div ${CARDED}></div>`);
  const quote = both({ id: 'b', type: 'quote' });
  equal(quote.canvas, `<blockquote style="${RULED}"><p dir="auto"${SLANT}>Quote</p></blockquote>`);
  equal(quote.live, `<blockquote ${QUOTED}></blockquote>`);
  equal(both({ id: 'b', type: 'cards', label: 'Cards' }).live, `<p ${MARK} dir="auto">Cards</p>`);
});

test('a metric draws as a tile, with only its visible figure and label read on the live page', () => {
  const metric = { ...CALLOUT, tone: 'metric', title: '48%', text: 'Readers who finish the page' };
  const { live, canvas } = both(metric);
  equal(live, `<div ${MARK} style="${METRIC}">`
    + '<p dir="auto" style="font-size: 2rem; line-height: 1.25; font-variant-numeric: tabular-nums;">'
    + '<strong>48%</strong></p>'
    + `<p dir="auto"${QUIET}>Readers who finish the page</p></div>`);
  equal(canvas, live.replace(` ${MARK}`, ''));
  equal(/var\(--ui-muted-hover,/.test(METRIC) && !/#[0-9a-f]{3}|rgb|hsl|border-inline/i.test(METRIC), true,
    'BarkUI tokens only, and no callout accent rule');
});

test('the canvas and live page only render a link element for actions with a displayed destination', () => {
  const section = createM1Page();
  const action = section.blocks.find(({ type }) => type === 'action');
  section.blocks = [action];
  Object.assign(action, { label: 'Read the guide', href: '/saved' });
  const fields = [{ name: 'cta', title: 'Guide URL' }];
  const canvas = document.createElement('div');
  const live = document.createElement('template');
  /** @type {Array<[typeof action.binding, string, string | null, string]>} */
  const cases = [
    [{ field: 'cta', mode: 'link' }, 'span', null, '[Guide URL: no value yet]'],
    [{ field: 'cta' }, 'span', null, '[Guide URL: no value yet]'],
    [{ field: 'cta', mode: 'link', fallback: '/fallback' }, 'a', '/fallback', 'Read the guide'],
    [{ field: 'cta', mode: 'text' }, 'a', '/saved', '[Guide URL: no value yet]'],
  ];
  for (const [binding, tag, href, words] of cases) {
    action.binding = binding;
    renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, fields });
    live.innerHTML = renderLive({ section, fields }, 'wide', '');
    // /live leaves out a bound action with no value (#400); only the canvas keeps its placeholder.
    const shown = 'fallback' in Object(binding);
    for (const root of [canvas, live.content]) {
      const node = root.querySelector('[data-slot="agility-action"]');
      if (root === live.content && !shown) {
        equal(node, null);
        continue;
      }
      equal(node?.localName, tag);
      equal(node?.getAttribute('href'), href);
      equal(node?.textContent, words);
    }
  }
});

test('Shift+Enter in quote text stays visible on the canvas and in the reader', () => {
  const { live, canvas } = both({ ...QUOTE, text: 'First\nSecond' });
  for (const html of [live, canvas]) {
    equal(html.includes('white-space: pre-line;'), true);
    equal(html.includes('First\nSecond</p>'), true);
    equal(html.includes('font-style: italic;'), true);
    equal(html.includes('— A designer'), true);
  }
});
