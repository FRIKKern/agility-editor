import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { blockSaid, stepName } from './block-said.js';

const LONG = 'Shapes snap to the grid so every edge lines up with its neighbours on a wide page.';

test('a block is named by its type first, then its words', () => {
  equal(blockSaid({ type: 'heading', id: 'h1', heading: 'Welcome' }), 'Heading: Welcome');
  equal(blockSaid({ type: 'callout', id: 'c1', title: 'Note', text: 'More' }), 'Callout: Note');
  equal(blockSaid({ type: 'rich-text', id: 'r1', text: 'Hi' }), 'Rich text: Hi');
});

test('long words are cut to 48 graphemes at a word, after the type', () => {
  const name = blockSaid({ type: 'paragraph', id: 'p1', text: LONG });
  equal(name, 'Paragraph: Shapes snap to the grid so every edge lines up…');
  equal([...name.slice('Paragraph: '.length)].length <= 48, true);
});

test('an image keeps its label, alt, caption order after the type', () => {
  equal(blockSaid({ type: 'figure', id: 'i', label: 'Shapes', alt: 'A triangle' }), 'Image: Shapes');
  equal(blockSaid({ type: 'figure', id: 'i', alt: 'A triangle', caption: 'A study' }), 'Image: A triangle');
  equal(blockSaid({ type: 'figure', id: 'i', caption: 'A study' }), 'Image: A study');
});

test('a block with no words says its type once; an unknown type says only its words', () => {
  equal(blockSaid({ type: 'divider', id: 'd' }), 'Divider');
  equal(blockSaid({ type: 'figure', id: 'i' }), 'Image');
  equal(blockSaid({ type: 'figure', id: 'i', decorative: true }), 'Image (decorative)');
  equal(blockSaid({ type: 'paragraph', id: 'p', text: '​' }), 'Paragraph');
  equal(blockSaid(/** @type {any} */ ({ type: 7, id: 'x', text: 'Odd' })), 'Odd');
});

test('an undo step names its block type first, with the words it shows now in quotes', () => {
  equal(stepName({ type: 'heading', id: 'h1', heading: 'Harbour notes' }), 'Heading “Harbour notes”');
  equal(stepName({ type: 'paragraph', id: 'p1', text: LONG }),
    'Paragraph “Shapes snap to the grid so every edge lines up…”');
  equal(stepName({ type: 'divider', id: 'd1' }), 'Divider', 'a block with no words by its canvas label');
  equal(stepName({ type: 'mystery', id: 'm1', text: 'Hi' }), 'Mystery “Hi”');
  equal(stepName(null), 'Block', 'a block it cannot read is named by its type');
});
