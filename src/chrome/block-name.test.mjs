import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { blockNames, nameDash } from './block-name.js';

test('image ordinals mark only collisions and skip authored names', () => {
  const blocks = [
    { id: 'first', type: 'figure' },
    { id: 'named', type: 'image', label: 'Image 2' },
    { id: 'second', type: 'image' },
    { id: 'decorative', type: 'figure', alt: '', decorative: true },
    { id: 'sign', type: 'figure', alt: 'Trail sign' },
  ];
  deepEqual([...blockNames(blocks, (block) => /** @type {{ id: string }} */ (block).id).values()],
    ['Image 1', 'Image 2', 'Image 3', 'Image (decorative)', 'Trail sign']);
});

test('an omitted bound image still uses the name shown on its canvas', () => {
  const block = { id: 'picture', type: 'figure', binding: { field: 'photo' } };
  const fields = [{ name: 'photo', title: 'Cover photo' }];
  const gaps = [{ blockId: 'picture', message: 'Missing', alone: 'Missing', block }];
  const name = (/** @type {typeof block & { label?: string }} */ image) =>
    blockNames([image], () => 'picture', {}, fields, gaps).get('picture');
  deepEqual([name(block), name({ ...block, label: 'Trail sign' })], ['[Cover photo: no value yet]', 'Trail sign']);
});

test('a name that ends a sentence drops its full stop before the dash; an ellipsis keeps its dots', () => {
  deepEqual([nameDash('A plain background.', 'Shown as a text stand-in.'), nameDash('Wait...', 'x'),
    nameDash('Map', 'x')], ['A plain background — Shown as a text stand-in.', 'Wait... — x', 'Map — x']);
});
