// Undo after a reload, around a Reset or an Undo reset. When one of them follows a change without an answer, or is that
// change, the page is read before more is sent (standalone-request.js). So the next change may be built on a page this
// tab made and never heard of. The kept steps follow to that page, or go: they never come back on another page, and
// nobody else is blamed for what this tab did.
import assert from 'node:assert/strict';
import test from 'node:test';
import { edited, EMPTY, goesOn, NOTE, startsOver, words } from '../test-support/own-page-undo.mjs';

/** @typedef {import('../test-support/own-page-undo.mjs').Tab} Tab */

/** The next change is stored, and its answer lost. @param {Tab} tab @param {() => void} change @param {RegExp} said */
async function unanswered(tab, change, said) {
  const stored = tab.cutAnswer();
  change();
  assert.equal(await stored, 200);
  await tab.says(said);
}
const lostReset = (/** @type {Tab} */ tab) => unanswered(tab, () => tab.reset(), /isn’t clear whether the page was reset/);
const lostSave = (/** @type {Tab} */ tab) => unanswered(tab, () => tab.edit('Three'), /not saved/);
/** Reset, and one edit after it. @param {Tab} tab */
async function resetAndEdit(tab) {
  tab.reset();
  await tab.saved('4');
  tab.edit('Four');
  await tab.saved('5');
}

/** @type {Record<string, { undo: number, to: string, run: (tab: Tab) => Promise<unknown> }>} */
const ON = {
  'a Reset without an answer, and then an edit': { undo: 3, to: 'Two', async run(tab) {
    await lostReset(tab);
    tab.edit('Three');
    await tab.saved('5');
    await tab.reload();
  } },
  'a save without an answer, and a Reset that never got there': { undo: 3, to: 'Two', async run(tab) {
    await lostSave(tab);
    const sent = tab.loseSave();
    tab.reset();
    await sent;
    await tab.reload();
  } },
  'a save without an answer, and a Reset that wasn’t sent': { undo: 3, to: 'Two', async run(tab) {
    await lostSave(tab);
    tab.failRead();
    tab.reset();
    await tab.says(/The page wasn’t reset/);
    await tab.reload();
  } },
  'an Undo reset after an edit, which never got there': { undo: 1, to: 'Welcome', async run(tab) {
    await resetAndEdit(tab);
    const sent = tab.loseSave();
    tab.undoReset();
    await sent;
    await tab.reload();
  } },
  'an Undo reset without an answer, and then an edit': { undo: 2, to: 'Four', async run(tab) {
    await resetAndEdit(tab);
    await unanswered(tab, () => tab.undoReset(), /isn’t clear whether the reset was undone/);
    tab.edit('Five');
    await tab.saved('7');
    await tab.reload();
  } },
};
for (const [what, { undo, to, run }] of Object.entries(ON)) test(`goes on: ${what}`, async (t) => {
  const tab = await edited(t);
  await run(tab);
  await goesOn(tab, undo, to);
});

/** @type {Record<string, { note?: string, heading: string, run: (tab: Tab) => Promise<unknown> }>} */
const OVER = {
  'a Reset without an answer, and an edit that never got there': { heading: 'Welcome', async run(tab) {
    await lostReset(tab);
    const sent = tab.loseSave();
    tab.edit('Three');
    await sent;
    await tab.reload();
  } },
  'a Reset without an answer, someone else’s change, and then an edit': { note: NOTE, heading: 'Theirs',
    async run(tab) {
      await lostReset(tab);
      await tab.elsewhere(words('Theirs'));
      tab.edit('Three');
      await tab.says(/changed somewhere else/);
      assert.doesNotMatch(tab.kept(), /Three/, 'what was refused is not kept');
      await tab.reload();
    } },
  'a save without an answer, and a Reset that was stored': { heading: 'Welcome', async run(tab) {
    await lostSave(tab);
    const stored = tab.holdAnswer();
    tab.reset();
    assert.equal(await stored, 200);
    await tab.reload();
  } },
  'an Undo reset after an edit, and a reload before its answer': { heading: 'Two', async run(tab) {
    await resetAndEdit(tab);
    assert.notEqual(tab.kept(), EMPTY, 'there are steps to mix it up with');
    const stored = tab.holdAnswer();
    tab.undoReset();
    assert.equal(await stored, 200);
    await tab.reload();
  } },
  'an Undo reset after an edit, and then someone else’s change': { note: NOTE, heading: 'Theirs', async run(tab) {
    await resetAndEdit(tab);
    const stored = tab.holdAnswer();
    tab.undoReset();
    await stored;
    await tab.elsewhere(words('Theirs'));
    await tab.reload();
  } },
};
for (const [what, { run, ...is }] of Object.entries(OVER)) test(`starts over: ${what}`, async (t) => {
  const tab = await edited(t);
  await run(tab);
  await startsOver(tab, is);
});

test('Reset after the server started over says what it did, and no error', async (t) => {
  const tab = await edited(t);
  await tab.restart(1, () => {});
  await tab.reload();
  tab.edit('Three');
  await tab.saved('2');
  tab.reset();
  await tab.says(/The page is back/);
  assert.equal(tab.state().error, '');
});
