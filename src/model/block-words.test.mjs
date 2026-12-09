import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import {
  attributionLine, blockWords, bodyKey, cleanWords, isRichBody, isRichParagraph, paragraphWords, titleWords,
} from './block-words.js';
import { displayBlock } from './bound-display.js';

const CALLOUT = { id: 'c', type: 'callout', title: 'Take note', text: 'Add a key detail.' };
const QUOTE = { id: 'q', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };

test('cleaning removes bidi controls beside digits without inserting spaces', () => {
  equal(cleanWords('דגם\u200f2'), 'דגם2');
  equal(cleanWords('דגם\u200f2\nפריט\u200f3', true), 'דגם2\nפריט3');
});

test('a callout reads its title and body, a quote its text and attribution', () => {
  deepEqual(blockWords(CALLOUT), { title: 'Take note', text: 'Add a key detail.', attribution: '' });
  deepEqual(blockWords(QUOTE), { title: '', text: 'Good tools stay out of the way.', attribution: 'A designer' });
  equal(attributionLine('A designer'), '— A designer');
});

test('the body falls back as Email reads it; blank, missing or non-string words read as none', () => {
  equal(blockWords({ type: 'callout', content: 'From content' })?.text, 'From content');
  equal(blockWords({ type: 'callout', slots: { body: 'From the body slot' } })?.text, 'From the body slot');
  equal(blockWords({ type: 'quote', slots: { body: 'A quote has no body slot' } })?.text, '');
  deepEqual(blockWords({ type: 'callout', title: '  ', text: [] }), { title: '', text: '', attribution: '' });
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
  equal(bodyKey({ type: 'callout', content: ['rich'] }), 'content', 'the displayed rich body comes from content');
  equal(bodyKey({ type: 'callout', content: [] }), 'text', 'with no words anywhere, a new body is its text');
});

test('a paragraph reads the first supported source, preserving explicitly empty words', () => {
  const paragraph = { id: 'p', type: 'paragraph' };
  const rich = [{ _type: 'block', children: [{ text: 'A ' }, { text: 'story', marks: ['strong'] }] }];
  equal(paragraphWords({ ...paragraph, content: rich }), 'A story');
  equal(paragraphWords({ ...paragraph, text: { runs: ['In ', 'text'] }, content: 'Hidden' }), 'In text');
  equal(paragraphWords({ ...paragraph, text: 'Plain', content: rich }), 'Plain');
  equal(paragraphWords({ ...paragraph, text: '', content: rich }), '');
  equal(paragraphWords({ ...paragraph, content: [] }), '');
  equal(paragraphWords(paragraph), undefined);
  equal(paragraphWords({ ...paragraph, type: 'quote', content: rich }), undefined);
});

test('only the rich source selected for the paragraph locks plain editing', () => {
  const paragraph = { id: 'p', type: 'paragraph' };
  const content = [{ text: 'Rich', marks: ['strong'] }];
  equal(isRichParagraph({ ...paragraph, content }), true);
  equal(isRichParagraph({ ...paragraph, text: content }), true);
  equal(isRichParagraph({ ...paragraph, text: 'Plain', content }), false);
  equal(isRichParagraph({ ...paragraph, text: '', content }), false);
});

test('a quote or callout reads rich content as words and keeps plain text precedence', () => {
  const content = { blocks: [{ text: 'Read' }, { runs: ['the ', { text: 'guide' }] }] };
  for (const type of ['quote', 'callout']) {
    const block = { id: type, type, content };
    equal(blockWords(block)?.text, 'Read the guide ');
    equal(bodyKey(block), 'content');
    equal(isRichBody(block), true);
    equal(blockWords({ ...block, text: 'Plain' })?.text, 'Plain');
    equal(isRichBody({ ...block, text: 'Plain' }), false);
    equal(isRichBody({ ...block, content: 'Plain' }), false);
  }
  equal(isRichBody({ id: 'p', type: 'paragraph', content }), false);
  equal(isRichBody({ id: 'c', type: 'callout', content: [] }), false);
  equal(blockWords({ type: 'callout', content: [], slots: { body: 'Backup' } })?.text, 'Backup');
});

test('one rule for an empty callout title: a string with visible words, else none', () => {
  for (const blank of [undefined, null, '', '  ', '\u200b', '\u200b\u2060', '\u0301', '\u0007',
    '\u2800', 0, false, ['x']]) {
    equal(titleWords(blank), '', JSON.stringify(blank));
    equal(blockWords({ type: 'callout', title: blank, text: 'Body' })?.title, '');
  }
  equal(titleWords(' Note '), ' Note ');
  equal(titleWords('\u2800⠁'), '\u2800⠁');
});

test('a callout reads rich text as words, as Email shows it, and locks plain editing', () => {
  const block = { id: 'c', type: 'callout', text: [{ type: 'text', text: 'Rich words' }], content: 'Other',
    slots: { body: 'Slot' } };
  equal(blockWords(block)?.text, 'Rich words');
  equal(bodyKey(block), 'text');
  equal(isRichBody(block), true);
  equal(isRichBody({ ...block, text: 'Plain' }), false);
  equal(isRichBody({ id: 'c', type: 'callout', slots: { body: 'Slot' } }), false);
});
