import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderLiveHtml } from '../scripts/lib/live-page.mjs';
import { renderSitePage } from '../scripts/lib/site-live.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { CANVAS_WORDS } from '../src/canvas/prose.js';
import { measuredStyle, measureWidth } from '../src/canvas/reader-type.js';
import { readerDocuments } from '../test-support/reader-documents.mjs';

const state = { selected: [], lifted: null, fitContent: true };
const doc = html => new JSDOM(html).window.document;

const [, , walk, phone] = readerDocuments();
const paragraphs = [...walk.blocks, ...phone.blocks].filter(b => b.type === 'paragraph');
paragraphs.push({ id: 'repeated', type: 'paragraph', text: 'p '.repeat(80) + 'p' });

// The original renderer on f3f9060e. A calibrated column and a fixed cap are different
// even when the fallback number is the same.
const original = {
  invitation: 'var(--agility-column, 50ch)', path: '48ch', return: 'var(--agility-column, 51ch)',
  choice: '48ch', compare: '51ch', reach: '49ch', prepare: '', repeated: '47ch',
};

test('the plain measure matches main on all eight samples', () => {
  const widths = paragraphs.map(({ id, text }) => [id, measureWidth(text, 'plain')]);
  assert.deepEqual(Object.fromEntries(widths), original);
});

test('paragraph and eyebrow widths follow section mode on the canvas and every reader', () => {
  const section = startPage();
  const eyebrow = { id: 'eyebrow', type: 'eyebrow', text: walk.blocks[1].text };
  section.blocks = [...paragraphs, eyebrow];
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  const canvas = doc('').createElement('div');
  for (const article of [true, false]) {
    if (!article) delete section.layout.article;
    renderCanvas(canvas, section, 'wide', state);
    const published = renderPageShape({ id: 'sample', draft: false, rev: '1', updatedAt: '2026-12-01T10:00:00Z',
      sections: [section], fields: [], readingOrder: section.blocks.map(b => b.id) });
    assert.equal(published.status, 200);
    const parts = [{ slot: 'main', section }];
    const pages = {
      published: doc(published.html), live: doc(renderLive({ section }, 'wide')),
      standalone: doc(renderLiveHtml(section)),
      site: doc(renderSitePage({ page: { title: 'Paragraphs' }, parts }, {}, null, '')),
    };
    for (const { id, text } of paragraphs) {
      const expected = measuredStyle(text, '', article ? 'body' : 'plain');
      const para = canvas.querySelector(`[data-block-id="${id}"] p`);
      assert.equal(para.getAttribute('style') ?? '', expected, id + ' canvas');
      for (const [name, page] of Object.entries(pages)) {
        const style = page.querySelector(`[data-block="${id}"]`).getAttribute('style') ?? '';
        assert.equal(style, expected, id + ' ' + name);
      }
    }
    const checkEyebrow = node => {
      const style = node.getAttribute('style');
      assert.ok(style.includes('--agility-column: calc(61ch'));
      assert.equal(style.includes('+ 13ch * max(0, sign(0.001em - abs(1ch - 0.59424em)))'), article);
    };
    checkEyebrow(canvas.querySelector('[data-block-id="eyebrow"] p'));
    for (const page of Object.values(pages)) checkEyebrow(page.querySelector('[data-block="eyebrow"]'));
  }
});

test('an empty editor drops article paper and type on first mount and after clearing a page', () => {
  const canvas = doc('').createElement('div');
  canvas.setAttribute('style', CANVAS_WORDS);
  canvas.style.setProperty('--agility-vw', '4px');
  for (const section of [null, startPage(), null]) {
    renderCanvas(canvas, section, 'wide', state);
    assert.equal(canvas.hasAttribute('data-article'), !!section);
    assert.equal(!!canvas.style.getPropertyValue('--agility-column'), !!section);
    assert.equal(!!canvas.style.fontFamily, !!section);
    assert.equal(canvas.style.getPropertyValue('--agility-vw'), '4px');
    if (!section) {
      assert.equal(canvas.style.background, '');
      assert.equal(canvas.style.lineHeight, '');
      assert.equal(canvas.style.fontSize, 'var(--agility-type-body, 1rem)');
    }
  }
});
