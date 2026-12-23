// No letter is lost in silence, in an app that mounts the editor: the same as every-letter.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lettersIn } from '../test-support/every-letter-tests.mjs';
import { WAYS } from '../test-support/held-saves.mjs';

lettersIn('an app');
lettersIn('an app', { once: true });

test('there are no other ways to write than these two files try', () => {
  assert.deepEqual(Object.keys(WAYS), ['Agility’s own page', 'an app']);
});
