import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMinRowsForText, detectTextClipping, measureTextBlock } from './text-fit.js';

test('measures heading, text and legacy content with their own line metrics', () => {
  const heading = { type: 'heading', heading: 'Title', text: 'Prior text', content: 'Prior content' };
  assert.deepEqual(measureTextBlock(heading), {
    lineCount: 1, requiredHeight: 28, requiredWidth: 60, maxTokenWidth: 60, horizontalOverflow: false,
  });
  assert.equal(measureTextBlock({ type: 'heading', text: 'Title' }).requiredHeight, 28);
  assert.equal(measureTextBlock({ type: 'heading', content: 'Title' }).requiredWidth, 60);
  assert.equal(measureTextBlock({ type: 'paragraph', text: 'Title', content: 'Prior content' }).requiredWidth, 40);
  assert.equal(measureTextBlock({ type: 'paragraph', content: 'Title' }).requiredHeight, 20);
});

test('wraps greedily at spaces and retains exact fits', () => {
  const block = 'alpha   beta\tgamma';
  assert.deepEqual(measureTextBlock(block, { width: 80 }), {
    lineCount: 2, requiredHeight: 40, requiredWidth: 80, maxTokenWidth: 40, horizontalOverflow: false,
  });
  assert.equal(measureTextBlock(block, { width: 79.5 }).lineCount, 3);
  assert.equal(measureTextBlock(block, { width: 128 }).lineCount, 1);
});

test('estimates wrapping from 360 to 1440 pixels', () => {
  const block = { type: 'paragraph', text: Array(100).fill('notes').join(' ') };
  for (const [width, lines] of [[360, 15], [480, 10], [768, 7], [1024, 5], [1280, 4], [1440, 4]]) {
    const measured = measureTextBlock(block, { width });
    assert.equal(measured.lineCount, lines, `width ${width}`);
    assert.equal(measured.requiredHeight, lines * 20);
    assert.equal(measured.horizontalOverflow, false);
  }
});

test('at 200% zoom a fixed-width heading needs more lines and taller lines', () => {
  const block = { type: 'heading', heading: Array(10).fill('title').join(' ') };
  const normal = measureTextBlock(block, { width: 360 });
  const zoomed = measureTextBlock(block, { width: 360, zoom: 2 });
  assert.equal(normal.lineCount, 2);
  assert.equal(normal.requiredHeight, 56);
  assert.deepEqual(zoomed, {
    lineCount: 5, requiredHeight: 280, requiredWidth: 264, maxTokenWidth: 120, horizontalOverflow: false,
  });
  assert.equal(computeMinRowsForText(block, 360, 48, { zoom: 2 }), 6);
  assert.equal(detectTextClipping(block, { width: 360, height: 56 }, { zoom: 2 }).verticalDelta, 224);
  assert.equal(measureTextBlock(block, { width: 360, zoom: 2, copyScale: 1.4 }).requiredHeight, 560);
});

test('40% localized copy growth changes wrapping and exposes newly oversized tokens', () => {
  const block = Array(20).fill('notes').join(' ');
  const base = measureTextBlock(block, { width: 360 });
  const grown = measureTextBlock(block, { width: 360, copyScale: 1.4 });
  assert.equal(base.lineCount, 3);
  assert.equal(base.maxTokenWidth, 40);
  assert.equal(grown.lineCount, 4);
  assert.equal(grown.maxTokenWidth, 56);
  assert.equal(grown.requiredHeight, 80);
  const rect = { width: 360, height: 20 };
  assert.equal(detectTextClipping('x'.repeat(40), rect).horizontalOverflow, false);
  const result = detectTextClipping('x'.repeat(40), rect, { copyScale: 1.4 });
  assert.equal(result.horizontalDelta, 88);
  assert.equal(result.verticalClipping, false);
});

test('RTL words wrap normally and combining marks and bidi controls add no width', () => {
  const rtl = 'السَّلَام عليكم';
  const options = { surface: /** @type {const} */ ('tui'), width: 6 };
  const expected = { lineCount: 2, requiredHeight: 2, requiredWidth: 6, maxTokenWidth: 6, horizontalOverflow: false };
  assert.deepEqual(measureTextBlock(rtl, options), expected);
  assert.deepEqual(measureTextBlock(`\u2067${rtl}\u2069`, options), expected);
  assert.deepEqual(measureTextBlock('שלום 123', { width: 64 }), measureTextBlock('note 123', { width: 64 }));
});

test('oversized tokens and URLs stay intact across the web width range', () => {
  const token = 'x'.repeat(190);
  const url = `https://example.invalid/${token}`;
  for (const width of [360, 768, 1440]) {
    const result = measureTextBlock(`before ${url} after`, { width });
    assert.equal(result.lineCount, 3);
    assert.equal(result.horizontalOverflow, true);
    assert.equal(result.maxTokenWidth, url.length * 8);
    assert.equal(result.requiredWidth, result.maxTokenWidth);
  }
  assert.equal(measureTextBlock(token, { width: 1440 }).lineCount, 1);
});

test('terminal layouts wrap at 80, 100 and 120 columns and report whole cells', () => {
  const block = { type: 'paragraph', text: Array(81).fill('notes').join(' ') };
  const opts = /** @type {const} */ ({ surface: 'tui' });
  for (const [width, lines, used] of [[80, 7, 77], [100, 6, 95], [120, 5, 119]]) {
    assert.deepEqual(measureTextBlock(block, { ...opts, width }), {
      lineCount: lines, requiredHeight: lines, requiredWidth: used, maxTokenWidth: 5, horizontalOverflow: false,
    });
    assert.equal(computeMinRowsForText(block, width, 2, opts), Math.ceil(lines / 2));
    assert.equal(detectTextClipping(block, { width, height: lines - 1 }, opts).verticalDelta, 1);
    const overflow = detectTextClipping('x'.repeat(121), { width, height: 1 }, opts);
    assert.equal(overflow.horizontalOverflow, true);
    assert.equal(overflow.horizontalDelta, 121 - width);
  }
});

test('terminal widths account for wide glyphs and graphemes', () => {
  const opts = /** @type {const} */ ({ surface: 'tui', width: 4 });
  const text = '漢字 👩🏽‍💻 e\u0301';
  assert.deepEqual(measureTextBlock(text, opts), {
    lineCount: 2, requiredHeight: 2, requiredWidth: 4, maxTokenWidth: 4, horizontalOverflow: false,
  });
  const grown = measureTextBlock('漢字', { ...opts, zoom: 2, copyScale: 1.4 });
  assert.equal(grown.requiredWidth, 12);
  assert.equal(grown.requiredHeight, 2);
  assert.equal(grown.horizontalOverflow, true);
});

test('explicit breaks preserve empty lines and nonbreaking spaces preserve tokens', () => {
  const text = 'one\r\n\rtwo\u2028three\u2029';
  assert.equal(measureTextBlock(text).lineCount, 5);
  assert.equal(measureTextBlock('one\u00a0two', { width: 24 }).maxTokenWidth, 56);
  assert.equal(measureTextBlock('one two', { width: 24 }).horizontalOverflow, false);
});

test('clipping flags and deltas resolve independently and allow a flush fit', () => {
  const block = '1234567890';
  const tight = detectTextClipping(block, { width: 72.5, height: 13.5 });
  assert.equal(tight.horizontalDelta, 7.5);
  assert.equal(tight.verticalDelta, 6.5);
  assert.equal(tight.verticalClipping, true);
  assert.equal(tight.horizontalOverflow, true);
  const exact = detectTextClipping(block, { width: 80, height: 20 });
  assert.equal(exact.verticalClipping, false);
  assert.equal(exact.horizontalOverflow, false);
  assert.equal(exact.verticalDelta, 0);
  assert.equal(exact.horizontalDelta, 0);
  assert.equal(detectTextClipping(block, { width: 80, height: 19 }).horizontalOverflow, false);
  assert.equal(detectTextClipping(block, { width: 79, height: 20 }).verticalClipping, false);
  assert.equal(computeMinRowsForText(block, 80, 20), 1);
  assert.equal(computeMinRowsForText(block, 80, 9), 3);
});

test('blank blocks and collapsed boxes produce deterministic geometry', () => {
  const blank = { type: 'paragraph', text: '   \t', content: 'Earlier copy' };
  assert.deepEqual(measureTextBlock(blank, { width: 0 }), {
    lineCount: 0, requiredHeight: 0, requiredWidth: 0, maxTokenWidth: 0, horizontalOverflow: false,
  });
  assert.equal(computeMinRowsForText(blank, 0, 20), 0);
  const collapsed = detectTextClipping('hi', { width: 0, height: 0 });
  assert.equal(collapsed.horizontalDelta, 16);
  assert.equal(collapsed.verticalDelta, 20);
  assert.equal(measureTextBlock(null).lineCount, 0);
});

test('rejects unusable dimensions and scaling factors', () => {
  assert.throws(() => measureTextBlock('note', { width: -1 }), RangeError);
  assert.throws(() => measureTextBlock('note', { zoom: 0 }), RangeError);
  assert.throws(() => measureTextBlock('note', { copyScale: Infinity }), RangeError);
  assert.throws(() => computeMinRowsForText('note', 360, 0), RangeError);
  assert.throws(() => computeMinRowsForText('note', 80, 0.5, { surface: 'tui' }), RangeError);
  assert.throws(() => detectTextClipping('note', { width: 80.5, height: 1 }, { surface: 'tui' }), RangeError);
  assert.throws(() => detectTextClipping('note', { width: NaN, height: 20 }), RangeError);
  assert.throws(() => detectTextClipping('note', { width: 360, height: Infinity }), RangeError);
});

test('all three entry points are repeatable and accept frozen input', () => {
  const block = Object.freeze({ type: 'heading', heading: 'A safe heading to measure', content: 'Prior copy' });
  const opts = Object.freeze({ width: 120, zoom: 2, copyScale: 1.4 });
  const rect = Object.freeze({ width: 240, height: 100 });
  const first = measureTextBlock(block, opts);
  assert.deepEqual(measureTextBlock(block, opts), first);
  assert.equal(computeMinRowsForText(block, rect.width, 40, opts), 6);
  const clipped = detectTextClipping(block, rect, opts);
  assert.deepEqual(clipped, detectTextClipping(block, rect, opts));
  assert.equal(clipped.requiredHeight, 224);
  assert.equal(clipped.verticalDelta, 124);
  first.requiredHeight = 0;
  assert.notEqual(measureTextBlock(block, opts).requiredHeight, 0);
});
