import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffStates } from './trace.mjs';

const state = () => ({ rows: 6, blocks: { a: { area: [1, 2, 3, 10], z: 1 }, b: { area: [3, 2, 5, 6], z: 2 } } });

test('equal states have no differences', () => assert.deepEqual(diffStates(state(), state()), []));

test('every kind of difference is named', () => {
  const got = state();
  got.rows = 7;
  got.blocks.a.area = [1, 3, 3, 10];
  got.blocks.b.z = 3;
  got.blocks.c = { area: [5, 2, 6, 4], z: 4 };
  got.dupes = ['a', 'a'];
  got.others = ['s2/x'];
  got.sections = ['s3'];
  const want = state();
  want.blocks.d = { area: [1, 1, 2, 2], z: 0 };
  assert.deepEqual(diffStates(want, got), [
    'rows: want 6, got 7', 'a: area want 1/2/3/10, got 1/3/3/10', 'b: z want 2, got 3', 'd: missing',
    'c: extra, not in the wanted state', 'a: more than one block has this id',
    's2/x: a block outside the replayed section', 's3: a section the replay does not load',
  ]);
});
