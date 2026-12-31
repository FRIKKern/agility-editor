// A move waits for the app's answer (`accept`, contract 0.2) as something else ends first: another save, a publish, a
// reopen, or a wait that is too long. The move is kept, or it is told of as lost and the block is shown where it is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moved, old, saving, WAYS, yes } from '../test-support/move-in-save.mjs';

const LOST = /^Could not move Paragraph “Draft”\.$/;
const SILENT = /^No answer came\. Paragraph “Draft” is shown where it was\.$/;
const back = { page: old, seen: old, stored: old };

for (const how of ['yes', 'no']) test(`a publish that ends while the move waits, and then a ${how}`, async (t) => {
  const { app, db, editor, move, saved, answers, places, bar, flush } = await saving(t, true);
  await move('Space');
  await saved();
  assert.ok(app.published);
  assert.ok(app.unsaved);
  await answers(how);
  if (how === 'no') {
    assert.deepEqual(places(), back);
    assert.match(bar(), /^Could not move Heading “Hero”\. No room$/);
    assert.deepEqual([editor.rev, app.unsaved], [db.rows.published._rev, false]);
    return;
  }
  assert.deepEqual(places(), { page: moved, seen: moved, stored: old });
  await app.save();
  await flush();
  assert.equal(app.published, false, 'the move is a new draft');
  assert.deepEqual(db.rows.draft.sections[0].layout.frames.wide.places.h1.area, moved);
});

for (const how of ['yes', 'no']) test(`a second save while the same move waits, and then a ${how}`, async (t) => {
  const { app, db, editor, move, saved, answers, places, asked } = await saving(t);
  await move('Space');
  await saved();
  // What the save answered, given to the editor once more, is nothing new.
  editor.rev = (await app.save()).rev;
  assert.equal(db.posts.length, 2);
  assert.ok(app.unsaved);
  await answers(how);
  assert.equal(asked.length, 1, 'the app is asked once');
  if (how === 'no') {
    assert.deepEqual(places(), back);
    assert.deepEqual([editor.rev, editor.fieldRevs], [db.page.rev, {}]);
    return;
  }
  assert.equal(editor.rev, 'move');
  await app.save();
  assert.deepEqual(places(), { page: moved, seen: moved, stored: moved });
});

for (const way of WAYS) test(`${way}: an app that never answers holds nothing up for long`, async (t) => {
  const { app, editor, move, saved, write, key, focused, answers, places, bar, flush, text, events } = await saving(t);
  await move(way);
  await saved();
  await write('p1', '!');
  assert.ok(app.unsaved, 'leaving now would lose the move');
  await app.save();
  editor.accept = async () => yes('words');
  t.mock.timers.tick(10_000);
  assert.deepEqual(places(), back);
  assert.match(bar(), SILENT);
  await flush();
  assert.equal(focused().value, 'Edited!', 'the letters have a text');
  key('Escape');
  await flush();
  assert.equal(text('p1'), 'Edited!');
  await app.save();
  assert.equal(app.unsaved, false);
  const { rev } = editor;
  await answers('yes');
  assert.deepEqual(places(), { page: moved, seen: moved, stored: old }, 'a yes after that puts it in');
  assert.equal(text('p1'), 'Edited!');
  assert.equal(events.length, 2);
  assert.equal(editor.rev, rev, 'the page has been saved since: it keeps that revision');
  assert.ok(app.unsaved);
  await app.save();
  assert.deepEqual(places(), { page: moved, seen: moved, stored: moved });
});

for (const way of WAYS) test(`${way}: a reopen while the move waits`, async (t) => {
  const { app, move, saved, answers, places, bar, heard, flush } = await saving(t);
  await move(way);
  await saved();
  heard.length = 0;
  await app.reopen();
  await flush();
  assert.deepEqual(places(), back);
  assert.match(bar(), LOST);
  assert.deepEqual(heard, [bar()]);
  assert.equal(app.unsaved, false);
  await answers('yes');
  assert.deepEqual(places(), back);
});

for (const ends of ['a save', 'a publish']) test(`Alt that is still held as ${ends} ends moves the block`, async (t) => {
  const { app, editor, block, key, saved, answers, places, asked, flush } = await saving(t, ends === 'a publish');
  editor.focusBlock('h1');
  block().focus();
  key('ArrowRight', { altKey: true });
  // Shorter than Alt waits for the next key.
  const { rev } = await saved(false);
  assert.equal(asked.length, 0);
  key('Alt', {}, 'keyup');
  await flush();
  assert.deepEqual(asked[0].fence, { ifRev: rev, ifFieldRev: {} });
  await answers('yes');
  assert.deepEqual(places(), { page: moved, seen: moved, stored: old });
  assert.ok(app.unsaved);
});

test('a reopen while Alt is held tells that the move is lost', async (t) => {
  const { app, editor, block, key, saved, places, bar, flush } = await saving(t);
  await saved();
  editor.focusBlock('h1');
  block().focus();
  key('ArrowRight', { altKey: true });
  await app.reopen();
  await flush();
  assert.deepEqual(places(), back);
  assert.match(bar(), LOST);
});

test('a new size that waits is told of as one', async (t) => {
  const { app, editor, block, key, saved, asked, bar, flush } = await saving(t);
  editor.focusBlock('h1');
  block().focus();
  key('ArrowRight', { shiftKey: true });
  await flush();
  key('Shift', {}, 'keyup');
  await flush();
  assert.equal(asked.length, 1);
  await saved();
  await app.reopen();
  await flush();
  assert.match(bar(), /^Could not resize Paragraph “Draft”\.$/);
});

test('the app hears once that something is unsaved, and once that nothing is', async (t) => {
  const { app, editor, move, saved, answers } = await saving(t);
  await move('Space');
  /** @type {boolean[]} */ const told = [];
  editor.addEventListener('bp-agility:unsaved', () => told.push(app.unsaved));
  await saved();
  await answers('no');
  assert.deepEqual(told, [true, false]);
});
