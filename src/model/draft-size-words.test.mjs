import { equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, DRAFT_TOO_LARGE, MAX_DRAFT_BYTES } from './draft-size.js';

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
