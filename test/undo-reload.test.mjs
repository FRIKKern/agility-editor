// A reload between "the server stored the save" and "the page heard so" keeps Undo and Redo.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openReloadTab } from '../test-support/reload-tab.mjs';

const QUIET = { note: '', error: '' };

test('a normal reload keeps the steps and says nothing', async (t) => {
  const tab = await openReloadTab(t);
  tab.edit('One');
  await tab.saved('2');
  tab.edit('Two');
  await tab.saved('3');
  await tab.reload();
  assert.equal(tab.heading(), 'Two');
  assert.deepEqual(tab.state(), { ...QUIET, undo: 2, redo: 0 });
});

test('a save that was stored but never answered keeps the steps through a reload', async (t) => {
  const tab = await openReloadTab(t);
  tab.edit('One');
  await tab.saved('2');
  tab.edit('Two');
  await tab.saved('3');
  const stored = tab.holdAnswer();
  tab.edit('Three');
  assert.equal(await stored, 200, 'the server stored it');
  assert.equal((await tab.draft()).rev, '4');
  assert.equal(tab.heard, '3', 'the page has not heard so');

  await tab.reload();
  assert.equal(tab.heading(), 'Three', 'no text is lost');
  assert.deepEqual(tab.state(), { ...QUIET, undo: 3, redo: 0 });
});
