import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { blockName, canvasLabel } from './block-name.js';

test('image names use the label, alt, caption and type in that order', () => {
  for (const type of ['figure', 'image']) {
    const block = { id: 'picture', type, title: 'Old title', heading: 'Old heading' };
    /** @type {[Record<string, unknown>, string][]} */
    const cases = [
      [{ label: ' Trail sign ', alt: 'Painted arrow', caption: 'North fork' }, 'Trail sign'],
      [{ label: '\u200b', alt: 'Painted arrow', caption: 'North fork' }, 'Painted arrow'],
      [{ alt: ' ', caption: ' North fork ' }, 'North fork'],
      [{ child: { src: '/trail.png', alt: 'Trail marker' } }, 'Trail marker'],
      [{ text: 'Legacy caption' }, 'Legacy caption'],
      [{ alt: '' }, 'Image'],
      [{ alt: '', decorative: true }, 'Image (decorative)'],
      [{ alt: '', decorative: 'yes', label: 'Page ornament' }, 'Page ornament'],
      [{ decorative: 'yes', caption: 'North fork' }, 'North fork'],
      [{ decorative: 'no' }, 'Image'],
    ];
    for (const [data, name] of cases) {
      const image = { ...block, ...data };
      deepEqual([canvasLabel(image), blockName(image)], [name, name]);
    }
  }
});

test('image names reuse the shared grapheme and word cut', () => {
  const marks = '👩🏽‍🚀'.repeat(47);
  const block = { id: 'picture', type: 'figure', alt: `${marks}End` };
  equal(canvasLabel(block), `${marks}…`);
  equal(blockName(block), `${marks}…`);
  equal(canvasLabel({ id: 'empty', type: 'figure' }, ''), '');
});
