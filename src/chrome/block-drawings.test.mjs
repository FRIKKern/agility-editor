// Each block in "+ Block" stands beside a small drawing of its own, which only the eye meets: a screen reader and the
// keyboard find the same names, words and buttons as without it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { listBlockTemplates } from '../core/block-templates.js';
import { createBlockPalette } from './block-palette.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('');
const { panel } = createBlockPalette(window.document, { onInsert() {} });
const catalog = listBlockTemplates();
/** @param {string} id @returns {Element} */
const row = (id) => panel.querySelector(`[data-template-id=${id}]`);

test('every block in the catalog has one drawing, right before its name, and no two are the same', () => {
  /** @type {Map<string, string>} */ const seen = new Map();
  ok(catalog.length > 0);
  for (const { id, title } of catalog) {
    const drawings = row(id).querySelectorAll('svg');
    equal(drawings.length, 1, `${title} has one drawing`);
    const [drawing] = drawings;
    ok(drawing.querySelector('path')?.getAttribute('d'), `${title}'s drawing has a line`);
    equal(drawing.nextSibling?.textContent, title, `${title}'s drawing stands before its name`);
    const shape = [...drawing.children].flatMap((part) => [...part.attributes].map(({ value }) => value)).join(' ');
    equal(seen.get(shape), undefined, `${title} has a drawing of its own`);
    seen.set(shape, title);
  }
});

test('the drawings are one hand: a 16 by 16 grid, a line of 1.5 and the colour of the words', () => {
  for (const { id } of catalog) {
    const drawing = row(id).querySelector('svg');
    equal(drawing?.getAttribute('viewBox'), '0 0 16 16', id);
    const line = drawing.querySelector('path');
    deepEqual(['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'].map((k) => line.getAttribute(k)),
      ['none', 'currentColor', '1.5', 'butt', 'round'], id);
    for (const dot of drawing.querySelectorAll('circle')) equal(dot.getAttribute('fill'), 'currentColor', id);
  }
});

test('a screen reader and the keyboard meet the same names and buttons as without the drawings', () => {
  for (const drawing of panel.querySelectorAll('[data-template-id] svg')) {
    equal(drawing.getAttribute('aria-hidden'), 'true');
    equal(drawing.getAttribute('focusable'), 'false');
    equal(drawing.querySelector('title, desc, text, [tabindex]'), null);
    equal(drawing.hasAttribute('tabindex') || drawing.hasAttribute('role'), false);
  }
  const said = [...panel.querySelectorAll('[data-template-id]')].map((item) => {
    const button = item.querySelector('ui-button');
    return [item.getAttribute('data-template-id'), item.querySelector('h4')?.textContent ?? '',
      button?.getAttribute('aria-label'), button?.textContent];
  });
  deepEqual(said, [
    ['heading', '', 'Add Heading', 'Heading'],
    ['paragraph', '', 'Add Paragraph', 'Paragraph'],
    ['image', '', 'Add Image', 'Image'],
    ['quote', '', 'Add Quote', 'Quote'],
    ['action', '', 'Add Action', 'Action'],
    ['two-columns', '', 'Add Two columns', 'Two columns'],
    ['three-columns', '', 'Add Three columns', 'Three columns'],
    ['hero', 'Hero', 'Add Hero', 'Add Hero'],
    ['split-feature', 'Split feature', 'Add Split feature', 'Add Split feature'],
    ['callout-card', 'Callout card', 'Add Callout card', 'Add Callout card'],
    ['metric-strip', 'Metric strip', 'Add Metric strip', 'Add Metric strip'],
    ['list', 'List', 'Add List', 'Add List'],
    ['form-group', 'Form group', 'Add Form group', 'Add Form group'],
  ]);
});
