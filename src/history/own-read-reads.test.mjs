// own-read.js reads with the built-ins taken at load: a page that later replaces a Reflect, Object, Array, Number,
// RegExp or String member or the array iterator, or plants an index or a descriptor field on a prototype, changes
// nothing read, and no getter, setter or get trap runs. Every planted member is put back in a finally, and
// Array.prototype's length with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { UNREADABLE, ownEntries, ownList, ownRecord, ownSelection } from './own-read.js';
const ownKeys = Reflect.ownKeys;

const SELECTION = { section: 's1', ids: ['a', 'b'] };
const ENTRY = { label: 'Moved', actor: 'person', text: false, before: SELECTION, after: null, ops: [{ op: 'move' }] };
// The values every planted check reads, with what each reads as on an untouched page.
const readAll = () => [ownList([1, 'two', null]), ownList([]), ownList([1, , 3]), ownRecord({ a: 1, b: [2] }),
  ownRecord(undefined), ownRecord([]), ownSelection(SELECTION), ownSelection({ section: 's', ids: [1] }),
  ownEntries([ENTRY, ENTRY]), ownEntries([{ ...ENTRY, actor: '' }])];
/** @param {unknown[]} answers */
const plain = (answers) => answers.map((answer) => answer !== null && typeof answer === 'object' &&
  !Array.isArray(answer) ? { ...answer } : answer);
const EXPECTED = plain(readAll());

test('an untouched page reads as it always has', () => {
  assert.deepEqual(EXPECTED, [[1, 'two', null], [], UNREADABLE, { a: 1, b: [2] }, {}, UNREADABLE,
    { section: 's1', ids: ['a', 'b'] }, UNREADABLE, [{ ...ENTRY, before: { ...SELECTION } },
      { ...ENTRY, before: { ...SELECTION } }], UNREADABLE]);
});
