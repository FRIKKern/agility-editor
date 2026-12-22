import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { saidOf } from '../history/step-said.js';
import { blockEditLabel } from './block-content.js';

const action = { id: 'a1', type: 'action', label: 'Return to the top', href: '#top' };

test('an edit that leaves the words alone names the field it changed, in History and in Undo', () => {
  const label = blockEditLabel(action, { href: '#intro' });
  equal(label, 'Changed the link of Action “Return to the top”');
  equal(saidOf('undo', label), 'Undo: change the link of Action “Return to the top”');
  const heading = { id: 'h', type: 'heading', heading: 'Harbour notes', level: 2 };
  deepEqual([blockEditLabel(heading, { level: 3 }), blockEditLabel(heading, { anchor: 'notes' }),
    blockEditLabel(heading, { level: 3, anchor: 'notes' })], [
    'Changed the level of Heading “Harbour notes”', 'Changed the link target of Heading “Harbour notes”',
    'Changed the level and link target of Heading “Harbour notes”']);
  const image = { id: 'i', type: 'image', src: 'https://example.test/a.png', alt: 'A plain triangle.' };
  equal(blockEditLabel(image, { src: 'https://example.test/b.png' }).startsWith('Changed the image of Image'), true);
  const swap = { src: 'https://example.test/b.png', width: 30, height: 40 };
  equal(blockEditLabel(image, swap).startsWith('Changed the image of Image'), true, 'its size follows along');
  equal(blockEditLabel(image, { ...swap, alt: '' }).startsWith('Changed the image and alt text of Image'), true);
  equal(blockEditLabel(image, { width: 30 }).startsWith('Edited Image'), true, 'a size alone is another edit');
});

test('an edit to the words still reads as an edit, named by the words it leaves', () => {
  equal(blockEditLabel(action, { label: 'Back to the top' }), 'Edited Action “Back to the top”');
  equal(blockEditLabel(action, { label: 'Back up', href: '#intro' }), 'Edited Action “Back up”');
  equal(blockEditLabel(action), 'Edited Action “Return to the top”');
});

test('a name that ends a sentence drops its full stop inside the quotes, as Proof names it', () => {
  const paragraph = { id: 'p', type: 'paragraph', text: 'Shapes snap.' };
  equal(blockEditLabel(paragraph, { text: 'Shapes snap to the grid.' }),
    'Edited Paragraph “Shapes snap to the grid”');
});
