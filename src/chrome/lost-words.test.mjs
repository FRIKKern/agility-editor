// The questions before Load, Reset and Undo reset name what will be lost, each as what it is, and nothing else. They
// are short: both answers are to be in sight on a phone with 200 % text (../../scripts/dev-undo-reset-offer.test.mjs).
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { loadLoses, resetLoses, undoLoses } from './lost-words.js';

const GOOD = ' This can’t be undone.';
const BACK = 'Your edits will be removed. Undo reset brings them back until you reload';
const WORDS = 'words you haven’t applied', COMING = 'the picture on its way', BEFORE = 'the page before the last Reset';

test('Load: nothing is asked when nothing is lost, and the page Undo reset has is named', () => {
  equal(loadLoses(false, {}, false), '');
  equal(loadLoses(false, {}, true), `The page from before Reset will be lost.${GOOD}`);
  equal(loadLoses(false, { words: true }, false), `Words you haven’t applied will be lost.${GOOD}`);
  equal(loadLoses(false, { words: true, picture: true }, true),
    `Words you haven’t applied, ${COMING} and the page before Reset will be lost.${GOOD}`);
  equal(loadLoses(true, {}, false), 'Your unsaved edit will be lost. Press Copy my edit first to keep its words.');
  // When more is lost, "its words" could mean something other than the edit's.
  const copy = 'will be lost. Press Copy my edit first to keep the edit’s words.';
  equal(loadLoses(true, {}, true), `Your unsaved edit and the page from before Reset ${copy}`);
  // Not in the copy, as when a field is only emptied.
  equal(loadLoses(true, { words: true }, false), `Your unsaved edit and ${WORDS} ${copy}`);
  equal(loadLoses(true, { words: true }, true), `Your unsaved edit, ${WORDS} and the page before Reset ${copy}`);
  equal(loadLoses(true, { words: true, picture: true }, true),
    `Your unsaved edit, ${WORDS}, ${COMING} and the page before Reset ${copy}`);
});

test('Load: what isn’t applied is kept by Copy my edit, when it takes it, and the page Undo reset has is not', () => {
  const held = { words: true }, both = { words: true, picture: true }, MINE = 'Your unsaved edit';
  const copy = (/** @type {string} */ what) => ` will be lost. Press Copy my edit first to keep ${what}.`;
  for (const [mine, begun, kept, says] of /** @type {[boolean, typeof held, boolean, string][]} */ ([
    [false, held, false, `Words you haven’t applied${copy('them')}`],
    [false, held, true, `Words you haven’t applied and the page before Reset${copy('those words')}`],
    [false, both, false, `Words you haven’t applied and ${COMING}${copy('those words')}`],
    [true, held, false, `${MINE} and ${WORDS}${copy('your words')}`],
    [true, both, false, `${MINE}, ${WORDS} and ${COMING}${copy('your words')}`],
    [true, held, true, `${MINE}, ${WORDS} and the page before Reset${copy('those words too')}`],
    [true, both, true, `${MINE}, ${WORDS}, ${COMING} and the page before Reset${copy('those words too')}`],
  ])) equal(loadLoses(mine, begun, kept, true), says);
});

test('Reset: the blocks go, how long they can come back, and what can’t', () => {
  equal(resetLoses('edits', {}, false), `${BACK}.`);
  equal(resetLoses('17 blocks', {}, false),
    'Your 17 blocks will be removed. Undo reset brings them back until you reload.');
  equal(resetLoses('1 block', {}, false), 'Your 1 block will be removed. Undo reset brings it back until you reload.');
  equal(resetLoses('edits', {}, true), `${BACK}, but not ${BEFORE}.`);
  equal(resetLoses('edits', { picture: true }, false), `${BACK}, but not ${COMING}.`);
  equal(resetLoses('edits', { words: true }, true), `${BACK}, but not ${WORDS} or the page before that.`);
  equal(resetLoses('edits', { words: true, picture: true }, true),
    `${BACK}, but not ${WORDS}, ${COMING} or the page before that.`);
  equal(resetLoses('', {}, false), 'The page has no blocks, so none are removed. Undo reset empties it again.');
  equal(resetLoses('', { words: true }, false),
    'The page has no blocks, so none are removed. Undo reset empties it again. Words you haven’t applied will be '
      + 'lost.');
});

test('Undo reset: what was written since, in a form too, and a picture', () => {
  const back = 'The page from before Reset comes back. What you have written since will be lost';
  equal(undoLoses({}), `${back}.${GOOD}`);
  equal(undoLoses({ words: true }), `${back}, also in an open form or field.${GOOD}`);
  equal(undoLoses({ picture: true }), `${back}. So will the picture on its way.${GOOD}`);
});
