import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { attributionLine, blockWords, bodyKey } from './block-words.js';
import { displayBlock } from './bound-display.js';

const CALLOUT = { id: 'c', type: 'callout', title: 'Take note', text: 'Add a key detail.' };
const QUOTE = { id: 'q', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };

test('a callout reads its title and body, a quote its text and attribution', () => {
  deepEqual(blockWords(CALLOUT), { title: 'Take note', text: 'Add a key detail.', attribution: '' });
  deepEqual(blockWords(QUOTE), { title: '', text: 'Good tools stay out of the way.', attribution: 'A designer' });
  equal(attributionLine('A designer'), '— A designer');
});

test('the body falls back as Email reads it; blank, missing or non-string words read as none', () => {
  equal(blockWords({ type: 'callout', content: 'From content' })?.text, 'From content');
  equal(blockWords({ type: 'callout', slots: { body: 'From the body slot' } })?.text, 'From the body slot');
  equal(blockWords({ type: 'quote', slots: { body: 'A quote has no body slot' } })?.text, '');
  deepEqual(blockWords({ type: 'callout', title: '  ', text: ['rich'] }), { title: '', text: '', attribution: '' });
  equal(blockWords({ type: 'callout', title: 'T', attribution: 'Only a quote has one' })?.attribution, '');
  equal(blockWords({ type: 'quote', title: 'Only a callout has one' })?.title, '');
});

test('any other block, or no block, has none', () => {
  for (const block of [{ type: 'paragraph', text: 'x' }, { type: 'heading', title: 'x' }, null, 'callout', []]) {
    equal(blockWords(block), null);
  }
});

test('a bound callout reads its placeholder as the body and keeps its own title', () => {
  const shown = displayBlock({ ...CALLOUT, binding: { field: 'note' } });
  deepEqual(blockWords(shown), { title: 'Take note', text: '[note: no value yet]', attribution: '' });
});

test('the body is read from, and so written back to, the first of text, content and a callout\'s slots.body', () => {
  equal(bodyKey(CALLOUT), 'text');
  equal(bodyKey({ type: 'callout', text: ' ', content: 'From content' }), 'content');
  equal(bodyKey({ type: 'callout', text: '', slots: { body: 'From the body slot' } }), 'slots.body');
  equal(bodyKey({ type: 'quote', slots: { body: 'A quote has no body slot' } }), 'text');
  equal(bodyKey({ type: 'callout', content: ['rich'] }), 'text', 'with no words anywhere, a new body is its text');
});
