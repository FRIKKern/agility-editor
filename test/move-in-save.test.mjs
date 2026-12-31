// A save is on its way, the author moves a block, and the save ends before the app has answered the move (`accept`,
// contract 0.2). The move is kept when the app says yes. When it says no, the block is put back and the author is told.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moved, old, saving, WAYS } from '../test-support/move-in-save.mjs';

for (const way of WAYS) test(`${way}: a move the app says yes to after the save is kept`, async (t) => {
  const { app, move, saved, answers, places, flush } = await saving(t);
  await move(way);
  await saved();
  assert.deepEqual([app.dirty, app.unsaved], [false, true], 'nothing to save yet, and leaving would lose the move');
  await answers('yes');
  assert.deepEqual(places(), { page: moved, seen: moved, stored: old });
  assert.deepEqual([app.dirty, app.unsaved], [true, true]);
  await app.save();
  await flush();
  assert.deepEqual(places(), { page: moved, seen: moved, stored: moved }, 'the next save stores it');
  assert.equal(app.unsaved, false);
});

for (const way of WAYS) test(`${way}: a no after the save puts the block back and is told`, async (t) => {
  const { app, move, saved, answers, places, bar, heard } = await saving(t);
  await move(way);
  await saved();
  await answers('no');
  assert.deepEqual(places(), { page: old, seen: old, stored: old });
  assert.match(bar(), /Could not move Paragraph “Draft”\. No room/);
  assert.equal(heard.filter((words) => words.includes('Could not move')).length, 1);
  assert.equal(app.unsaved, false);
});
