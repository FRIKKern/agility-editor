// A refused save says why, but not that something went wrong: that much the words before it have said.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notSaved } from './standalone-request.js';

test('a refused save says why only when there is something to add', () => {
  const first = 'Draft not saved. Your edits are still here.';
  assert.equal(notSaved('The disk is full.'), `${first} The disk is full.`);
  for (const why of ['Something went wrong.', 'something went wrong', '']) assert.equal(notSaved(why), first);
});
