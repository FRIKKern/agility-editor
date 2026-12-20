// Prose remains one text run. A long narrow passage within a paragraph controls its measure,
// even when surrounded by much wider letters. The browser tests count the rendered characters.
import { doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { escapeHtml, renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { measuredStyle, measureWidth, needsMeasure } from '../src/canvas/reader-type.js';
import { figureHtml } from '../src/canvas/figure.js';
import { JSDOM } from 'jsdom';
import { liveEmptySection } from '../scripts/lib/dev-live-page.mjs';
import { blockHtml, renderPageShape } from '../src/canvas/page-render.js';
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
  equal(limit(draw(narrow)), 25);
  equal(limit(draw(mixed)), 25);
  ok(draw(mixed).includes('>' + mixed + '</p>'));
  match(draw('W'.repeat(200)), /max-inline-size: 51ch/);
  ok(!draw('i'.repeat(80)).includes('max-inline-size'));
  match(draw('<script>' + narrow), /&lt;script&gt;/);
});

test('lists, callouts, captions and standalone prose share the narrow measure', () => {
  const expected = 25;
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
  const expected = 25;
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
  const expected = 25;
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
  const cases = [['i\u0301', '25ch'], ['a\u0308\u0301', '51ch'], ['👩‍💻', 'min(4ch, 5em)'],
    ['🇳🇴', 'min(4ch, 5em)'], ['𝑖', '21ch']];
  for (const [cluster, expected] of cases) {
    equal(needsMeasure(cluster.repeat(80)), false, cluster);
    equal(measureWidth(cluster.repeat(80)), '', cluster);
    equal(measureWidth(cluster.repeat(81)), expected, cluster);
  }
  equal(measureWidth('i\u0301'.repeat(160)), '25ch');
});

test('a window with no known advance limits prose and alt text without changing spacing', () => {
  const text = '𐐀'.repeat(82);
  const style = measuredStyle(text);
  equal(style, 'max-inline-size: min(4ch, 5em); overflow-wrap: anywhere;');
  const figure = figureHtml({ id: 'f', type: 'figure', src: '/picture.png', alt: text }, opts);
  match(figure, /--agility-alt: min\(4ch, 5em\);/);
  doesNotMatch(figure, /spacing/);
});

test('measure the transformed eyebrow even when its authored text fits in 80 graphemes', () => {
  const words = 'Straßenfest in Berlin – Musik und Straßenkunst auf der Hauptstraße am 12. August';
  equal(words.length, 80);
  equal(words.toUpperCase().length, 83);
  equal(measureWidth(words, 'eyebrow'), 'calc(var(--agility-column, 64.5ch) + 5em)');
  equal(measureWidth(words.toUpperCase(), 'eyebrow'), 'calc(var(--agility-column, 64.5ch) + 5em)');
  equal(measureWidth(words), '');
});

test('standalone zero-width characters neither fill the window nor change the width of listed pairs', () => {
  for (const mark of ['\u200b', '\ufeff', '\u200c', '\u200d']) {
    equal(measureWidth((mark + 'i').repeat(80)), '');
    equal(measureWidth(('v' + mark + '.').repeat(80)), '32ch');
  }
  equal(measureWidth('👩‍💻'.repeat(80)), '');
});

test('the empty message stays unmeasured but its authored heading gets the full prose cap', () => {
  const title = 'il'.repeat(41);
  const section = { ...readerDocuments()[0], blocks: [], title };
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  const page = renderPageShape({ id: 'home', draft: false, rev: 'r1', updatedAt: null,
    sections: [section], fields: [], readingOrder: [] });
  ok('html' in page);
  for (const html of [liveEmptySection(section), page.html]) {
    const { document } = new JSDOM(html).window;
    const heading = document.querySelector('[data-live-empty] :is(h1,h2)');
    equal(heading.textContent, title);
    equal(heading.style.maxInlineSize, '25ch');
    equal(document.querySelector('[data-live-empty] p').style.maxInlineSize, '');
  }
});

test('the cap stays below 81 Linux glyph advances, even on a machine without those fonts', () => {
  // OpenType hmtx units. ch follows the primary zero even when DejaVu supplies a missing glyph.
  const samples = [
    { face: 'DejaVu Sans', zero: 1303, advances: { J: 604, Ĵ: 604, '⁁': 512, 'ⱼ': 358, '𝖩': 604 } },
    { face: 'Liberation Serif with DejaVu fallback', zero: 1024, advances: { '⁁': 512, 'ⱼ': 358 } },
    { face: 'Noto Sans', zero: 572, advances: { J: 273, '˙': 183, 'ⱼ': 168 } },
  ];
  for (const { face, zero, advances } of samples) {
    for (const [char, width] of Object.entries(advances)) {
      const cap = measureWidth(char.repeat(82));
      const required = 81 * width / zero;
      ok(cap.endsWith('ch') && parseFloat(cap) < required, [face, char, cap, required].join(' '));
    }
  }
});

test('the DejaVu Sans floor includes negative kerning on both sides of a hyphen', () => {
  // The tighter 81-character window starts and ends with a hyphen. Both -Y and Y- kern by -243 units.
  const width = (41 * 739 + 40 * 1251 - 80 * 243) / 1303;
  for (const pair of ['-Y', 'Y-']) {
    const cap = measureWidth(pair.repeat(160));
    ok(cap.endsWith('ch') && parseFloat(cap) < width, pair + ' ' + cap);
  }
});

test('ordinary text selects a calibrated width unless a dense passage constrains it', () => {
  const passage = readerDocuments()[2].blocks[1].text;
  equal(measureWidth(passage), 'var(--agility-column, 50ch)');
  equal(measureWidth(passage + narrow), '25ch');
  equal(measureWidth(narrow + passage), '25ch');
});

test('crossing the fallback threshold cannot widen the old 4ch minimum', () => {
  const mixed = '𐐀'.repeat(75) + '⃀'.repeat(6);
  equal(measureWidth(mixed), 'min(4ch, 5em)');
  doesNotMatch(measuredStyle(mixed), /spacing/);
});
