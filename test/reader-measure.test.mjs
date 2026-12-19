// Prose remains one text run. A long narrow passage within a paragraph controls its measure,
// even when surrounded by much wider letters. The browser tests count the rendered characters.
import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { escapeHtml, renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { measuredStyle, measureWidth, needsMeasure } from '../src/canvas/reader-type.js';
import { figureHtml } from '../src/canvas/figure.js';
import { JSDOM } from 'jsdom';
import { blockHtml } from '../src/canvas/page-render.js';
import { buildProse, proseHtml } from '../src/canvas/prose.js';
import { readerDocuments } from '../test-support/reader-documents.mjs';

const opts = { mark: 'data-block="sample"', escape: escapeHtml };
const narrow = 'il'.repeat(100), mixed = 'W'.repeat(200) + narrow + 'W'.repeat(200);
const limit = (html) => {
  const width = Number(/max-inline-size: (\d+)ch/.exec(html)?.[1]);
  ok(width > 0 && width < 35, 'missing narrow measure');
  return width;
};

test('a narrow passage limits its whole paragraph, including when the average glyph is wide', () => {
  const draw = (text) => proseHtml({ type: 'paragraph', id: 'sample', text }, opts);
  equal(limit(draw(narrow)), limit(draw(mixed)));
  ok(draw(mixed).includes('>' + mixed + '</p>'));
  match(draw('W'.repeat(200)), /max-inline-size: 51ch/);
  ok(!draw('i'.repeat(80)).includes('max-inline-size'));
  match(draw('<script>' + narrow), /&lt;script&gt;/);
});

test('lists, callouts, captions and standalone prose share the narrow measure', () => {
  const expected = limit(proseHtml({ type: 'paragraph', id: 'sample', text: narrow }, opts));
  for (const block of [{ type: 'list', items: [mixed] }, { type: 'callout', title: 'Note', text: mixed }]) {
    equal(limit(proseHtml({ id: 'sample', ...block }, opts)), expected);
  }
  const figure = { type: 'figure', id: 'picture', src: '/picture.png', caption: mixed };
  equal(limit(figureHtml(figure, opts)), expected);
  const page = readerDocuments()[0];
  page.blocks = [{ type: 'paragraph', id: 'sample', text: mixed }, figure];
  const standalone = renderLiveHtml(page);
  equal(standalone.split('max-inline-size: ' + expected + 'ch').length, 3);
});

test('narrow text uses the same correction in canvas prose, step titles and bodies, and gallery captions', () => {
  const { document } = new JSDOM('').window;
  const p = { id: 'sample', type: 'paragraph', text: narrow };
  const expected = limit(proseHtml(p, opts));
  const list = { ...p, type: 'list', items: [narrow] };
  for (const block of [p, { ...p, type: 'callout' }, { ...p, type: 'quote' }, list]) {
    equal(limit(buildProse(document, block, '').outerHTML), expected);
  }
  const draw = (block) => blockHtml({ id: 'sample', ...block }, undefined, new Set());
  const steps = draw({ type: 'steps', steps: [{ title: narrow, text: narrow }] });
  equal(steps.split('max-inline-size: ' + expected + 'ch').length, 3);
  equal(limit(draw({ type: 'gallery', caption: narrow })), expected);
});

test('empty and refused image frames keep their shape and measure the visible description', () => {
  const expected = limit(proseHtml({ id: 'p', type: 'paragraph', text: narrow }, opts));
  for (const src of [undefined, 'data:text/plain,refused']) {
    const block = { type: 'figure', id: 'picture', src, alt: narrow, aspect: '16:9' };
    const frame = figureHtml(block, opts);
    match(frame, /aspect-ratio: 16 \/ 9/);
    equal(limit(frame), expected);
    ok(frame.includes('>' + narrow + '<'));
  }
});

test('eyebrows retain their type, spacing and colour when the measure starts at character 81', () => {
  const draw = (length) => blockHtml({ id: 'brow', type: 'eyebrow', text: 'a'.repeat(length) }, undefined, new Set());
  const style = /style="([^"]+)"/.exec(draw(80))[1];
  match(style, /text-transform: uppercase/);
  match(style, /letter-spacing: 0.08em/);
  match(style, /font-size: 0.875em/);
  match(style, /--ui-muted-foreground/);
  ok(draw(81).includes(style));
  match(draw(81), /max-inline-size/);
});

test('measure counts graphemes and preserves the advance of a listed base with combining marks', () => {
  for (const cluster of ['i\u0301', 'a\u0308\u0301', '👩‍💻', '🇳🇴', '𝑖']) {
    equal(needsMeasure(cluster.repeat(80)), false, cluster);
    equal(measureWidth(cluster.repeat(80)), '', cluster);
    ok(measureWidth(cluster.repeat(81)), cluster);
  }
  equal(measureWidth('i\u0301'.repeat(160)), measureWidth('i'.repeat(160)));
});

test('a window with no known advance uses real spacing in prose and generated image descriptions', () => {
  const text = '𐐀'.repeat(82);
  const style = measuredStyle(text);
  match(style, /letter-spacing: 0.125em/);
  match(style, /max-inline-size: 5em/);
  const figure = figureHtml({ id: 'f', type: 'figure', src: '/picture.png', alt: text }, opts);
  match(figure, /--agility-alt: 5em; --agility-alt-spacing: 0.125em/);
});

test('measure the transformed eyebrow even when its authored text fits in 80 graphemes', () => {
  const words = 'Straßenfest in Berlin – Musik und Straßenkunst auf der Hauptstraße am 12. August';
  equal(words.length, 80);
  equal(words.toUpperCase().length, 83);
  ok(measureWidth(words, 'eyebrow'));
  equal(measureWidth(words, 'eyebrow'), measureWidth(words.toUpperCase(), 'eyebrow'));
  equal(measureWidth(words), '');
});

test('standalone zero-width characters neither fill the window nor change the width of listed pairs', () => {
  for (const mark of ['\u200b', '\ufeff', '\u200c', '\u200d']) {
    equal(measureWidth((mark + 'i').repeat(80)), '');
    equal(measureWidth(('v' + mark + '.').repeat(80)), measureWidth('v.'.repeat(80)));
  }
  equal(measureWidth('👩‍💻'.repeat(80)), '');
});
