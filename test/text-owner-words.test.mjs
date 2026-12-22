// The text-owner cases ask what a sentence means, not how it is put: other words for the same are taken, and words that
// mean something else are not.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as words from '../test-support/text-owner-words.mjs';

/** Each meaning, sentences that have it, and some that don't. @type {[keyof typeof words, string[], string[]][]} */
const MEANINGS = [
  ['ELSEWHERE', ['This page changed somewhere else.', 'Someone else saved this page.', 'There is a newer version.',
    'Changed in another tab.'], ['Draft not saved. Your edits are still here.', 'The save isn’t confirmed.']],
  ['SAVING', ['Saving…', 'Saving...', 'Barkpark draft · Saving…', 'Your words are being saved'],
    ['Draft not saved.', 'Saved.', 'Unsaved changes']],
  ['SAVED', ['Saved.', 'Saved', 'Barkpark draft · Saved', 'All changes saved', 'Saved.\nThis must be fixed first.'],
    ['Draft not saved.', 'Not saved', 'Unsaved changes', 'Your last edit wasn’t saved.', 'Saving…']],
  ['NOT_SAVED', ['Draft not saved. No room.', 'Your last edit wasn’t saved.', 'The save is not confirmed.',
    'Couldn’t reach the editor’s server.', 'The save failed.', 'Unsaved', 'We could not confirm the save.',
    'The connection was lost.'], ['Saving…', 'Saved.', 'Try again.']],
  ['REASON', ['Draft not saved. No room.', 'Barkpark had a problem, so the save isn’t confirmed.',
    'Barkpark rejected this page.'], ['Draft not saved. Your edits are still here.', 'Not saved. Try again.']],
  ['LOCKED', ['The page is locked.', 'This page is view-only.', 'Read only', 'You can’t edit this page right now.',
    'The page cannot be changed now.'], ['Your words are still here.', 'Saving…', 'Editing.']],
  ['KEPT', ['Your words are still here.', 'Your changes are kept.', 'What you wrote is safe.',
    'Your text is still here'],
    ['The page is locked.', 'Read-only: edit locked', 'Your words are gone.', 'Here is a page.']],
  ['WRONG', ['Something went wrong.', 'The page couldn’t be drawn.', 'Reload the page.', 'Drawing failed'],
    ['Saved.', 'Ready', 'Saving…']],
];

for (const [name, does, doesNot] of MEANINGS) test(`${name}: what it takes, and what it doesn’t`, () => {
  assert.deepEqual(does.filter((each) => !words[name].test(each)), [], 'it takes all of these');
  assert.deepEqual(doesNot.filter((each) => words[name].test(each)), [], 'and none of these');
});
