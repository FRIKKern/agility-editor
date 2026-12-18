import { equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, DRAFT_TOO_LARGE, MAX_DRAFT_BYTES, draftTooLarge, tooLargeWords }
  from './draft-size.js';

test('a page too big to save is said in an author’s words: the page, its size in MB, and what to do', () => {
  for (const words of [DRAFT_SIZE_HELP, DRAFT_IMAGE_TOO_LARGE]) {
    equal(/MiB|draft/i.test(words), false, words);
    match(words, /over 1 MB/);
    match(words, /smaller image/, 'it says what to do');
  }
  equal(MAX_DRAFT_BYTES > 1e6, true, '"over 1 MB" is true whenever the page is over the limit');
});

test('the server’s 413 uses the same words, though the editor shows its own for any 413', () => {
  equal(/MiB|draft|body/i.test(DRAFT_TOO_LARGE), false, DRAFT_TOO_LARGE);
  equal(DRAFT_SIZE_HELP.startsWith(DRAFT_TOO_LARGE), true);
});

test('a save too big to send says the image’s words only when the change is a new embedded image', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=', page = (blocks) => ({ blocks });
  equal(tooLargeWords(page([{ id: 'f1', src: png }]), page([])), DRAFT_IMAGE_TOO_LARGE);
  equal(tooLargeWords(page([{ id: 'f1', src: 'DATA:image/png;base64,AA' }]), page([])), DRAFT_IMAGE_TOO_LARGE);
  equal(tooLargeWords(page([{ id: 'f1', src: png }]), page([{ id: 'f1', src: png }])), DRAFT_SIZE_HELP);
  equal(tooLargeWords(page([{ id: 'f2', src: png }]), page([{ id: 'f1', src: png }])), DRAFT_IMAGE_TOO_LARGE);
  equal(tooLargeWords(page([{ id: 'f1', src: 'https://example.com/a.png' }]), page([])), DRAFT_SIZE_HELP);
  equal(tooLargeWords(page([{ id: 'p1', text: 'Hi' }]), page([])), DRAFT_SIZE_HELP);
  // The last block of an id in the page before names its source, as a Map built from the list does.
  equal(tooLargeWords(page([{ id: 'f1', src: png }]), page([{ id: 'f1', src: 'x' }, { id: 'f1', src: png }])),
    DRAFT_SIZE_HELP);
  equal(draftTooLarge('x'.repeat(MAX_DRAFT_BYTES)), false);
  equal(draftTooLarge('é'.repeat(MAX_DRAFT_BYTES / 2 + 1)), true, 'bytes, not characters');
});
