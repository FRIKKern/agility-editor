// The questions before Load, Reset and Undo reset name what will be lost, each as what it is, and nothing else.
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { loadLoses, LOST, resetLoses, undoLoses } from './lost-words.js';

const GOOD = ' This can’t be undone.', COMING = 'the picture that is still on its way';
const BACK = 'Your edits will be removed. Undo reset brings them back until you reload the page.';
const WORDS = 'words in a form or field you haven’t applied';

test('Load: nothing is asked when nothing is lost, and the page Undo reset has is named', () => {
  equal(loadLoses(false, {}, false), '');
  equal(loadLoses(false, {}, true), `The page from before Reset will be lost.${GOOD}`);
  equal(loadLoses(false, { picture: true }, true),
    `The picture that is still on its way will be lost. The page from before Reset will be lost.${GOOD}`);
  equal(loadLoses(true, { words: true, picture: true }, true), `${LOST} It can’t take what you haven’t applied in a `
    + `form or field, or ${COMING}. The page from before Reset will be lost too.`);
});

test('Reset: a picture on its way isn’t called words, and only words can be applied', () => {
  equal(resetLoses('edits', {}, false), BACK);
  equal(resetLoses('edits', { picture: true }, false), `${BACK} The picture that is still on its way will be lost.`);
  equal(resetLoses('edits', { words: true }, false),
    `${BACK} The ${WORDS} will be lost. Apply them first to keep them.`);
  equal(resetLoses('edits', { words: true, picture: true }, true), `${BACK} The page from before the last Reset will `
    + `be lost. The ${WORDS}, and ${COMING} will be lost. Apply the words first to keep them.`);
  equal(resetLoses('', {}, false), 'The page has no blocks, so none are removed. Undo reset empties it again.');
});

test('Undo reset: what was written since, in a form too, and a picture', () => {
  const back = 'The page from before Reset comes back. What you have written since will be lost';
  equal(undoLoses({}), `${back}.${GOOD}`);
  equal(undoLoses({ words: true }), `${back}, also in an open form or field.${GOOD}`);
  equal(undoLoses({ picture: true }), `${back}. So will ${COMING}.${GOOD}`);
});
