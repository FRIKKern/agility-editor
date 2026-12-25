// What the panel remembers of other changes to a block, without a panel.
import assert from 'node:assert/strict';
import test from 'node:test';
import { theirsSince } from './theirs-since.js';

for (const part of ['items', 'questions']) test(
  `a change to ${part} is remembered until the rows are drawn again from it`, () => {
    const was = { id: 'a', [part]: ['Oil'] }, theirs = { id: 'a', [part]: ['Oil y'] };
    const remembered = (/** @type {boolean} */ level) => {
      const since = theirsSince(/** @type {any} */ ({ addEventListener() {} }));
      since.again(was);
      since.holds({ mine: [part], level: true });
      since.moved(was, theirs);
      // The author has taken their own change back, or written the same as somebody else.
      since.holds({ mine: [], level });
      since.moved(theirs, { ...theirs, more: 'Theirs' });
      assert.deepEqual(since.on(theirs)[part], ['Oil'], 'another part has changed');
      since.drawn(part);
      return since.on(theirs)[part];
    };
    assert.deepEqual(remembered(false), ['Oil y'], 'the rows show theirs now');
    assert.deepEqual(remembered(true), ['Oil'], 'the rows said it already: the author wrote it');
  });
