import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { blockTitle } from './tui-title.js';

test('paragraph titles follow the displayed source, including an explicitly empty paragraph', () => {
  const paragraph = { id: 'pe', type: 'paragraph', label: 'Introduction' };
  const rich = [{ text: 'Marked words', marks: ['strong'] }];
  equal(blockTitle({ ...paragraph, content: rich }, false), 'Marked words');
  equal(blockTitle({ ...paragraph, text: 'Plain', content: rich }, false), 'Plain');
  equal(blockTitle({ ...paragraph, text: '', content: rich }, false), '');
  equal(blockTitle({ ...paragraph, content: [] }, false), '');
  equal(blockTitle({ ...paragraph, content: '\u200b' }, false), 'Introduction');
  equal(blockTitle(paragraph, false), 'Introduction');
});

test('callout and quote titles read the visible title or rich body', () => {
  const content = [{ children: [{ text: 'Take ' }, { text: 'care.' }] }];
  equal(blockTitle({ id: 'q', type: 'quote', content }, false), 'Take care.');
  equal(blockTitle({ id: 'c', type: 'callout', content }, false), 'Take care.');
  equal(blockTitle({ id: 'c', type: 'callout', title: 'A note', content }, false), 'A note');
  equal(blockTitle({ id: 'q', type: 'quote', content: [] }, false), '');
});

test('figure and image titles follow the Web caption and its visible fallback names', () => {
  for (const type of ['figure', 'image']) {
    const figure = { id: 'f', type };
    equal(blockTitle({ ...figure, slots: { title: 'Slot title' } }, true), '');
    equal(blockTitle({ ...figure, text: '', label: 'A label' }, true), '');
    equal(blockTitle({ ...figure, caption: '', text: 'Hidden text' }, true), '');
    equal(blockTitle({ ...figure, label: '\u200b' }, true), '');
    equal(blockTitle({ ...figure, label: '\u200b', title: ' A title ' }, true), 'A title');
    equal(blockTitle({ ...figure, label: 'A label', child: { caption: 'Nested caption' } }, true), 'A label');
  }
});
