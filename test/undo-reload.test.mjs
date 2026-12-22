// A reload between "the server stored the save" and "the page heard so" keeps Undo and Redo. A change made anywhere
// else still ends them, with a note.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openReloadTab } from '../test-support/reload-tab.mjs';

const QUIET = { note: '', error: '' };
const CHANGED = { note: 'Undo starts over: the page was changed outside this tab since your last edit here.',
  error: '', undo: 0, redo: 0 };
/** Another tab's heading. @param {string} heading */
const theirs = (heading) => (/** @type {any} */ page) => { page.section.blocks[0].heading = heading; };

/** A tab with two saved edits, at revision 3. @param {import('node:test').TestContext} t */
async function edited(t) {
  const tab = await openReloadTab(t);
  const start = tab.heading();
  tab.edit('One');
  await tab.saved('2');
  tab.edit('Two');
  await tab.saved('3');
  const stored = async () => (await tab.draft()).section.blocks[0].heading;
  let rev = 3;
  /** Undo or Redo, saved, with the server's heading after it. @param {'undo' | 'redo'} side @param {string} heading */
  const step = async (side, heading) => {
    rev = Number((await tab.draft()).rev) + 1;
    assert.equal(tab.editor[side](), true, side);
    await tab.saved(String(rev));
    assert.equal(await stored(), heading);
  };
  /** The page as the other tab left it: no step can touch it. @param {string} heading */
  const untouched = async (heading) => {
    const before = await tab.draft();
    assert.deepEqual([tab.editor.undo(), tab.editor.redo()], [false, false]);
    assert.equal(tab.heading(), heading);
    assert.deepEqual(await tab.draft(), before);
    await tab.reload();
    assert.deepEqual(tab.state(), { ...CHANGED, note: '' }, 'said once');
  };
  return { tab, start, stored, step, untouched };
}

test('a normal reload keeps the steps and says nothing', async (t) => {
  const { tab, start, step } = await edited(t);
  await tab.reload();
  assert.equal(tab.heading(), 'Two');
  assert.deepEqual(tab.state(), { ...QUIET, undo: 2, redo: 0 });
  await step('undo', 'One');
  await step('undo', start);
  await tab.reload();
  assert.deepEqual(tab.state(), { ...QUIET, undo: 0, redo: 2 });
  await step('redo', 'One');
});

test('a save that was stored but never answered keeps the steps through a reload', async (t) => {
  const { tab, start, step } = await edited(t);
  const stored = tab.holdAnswer();
  tab.edit('Three');
  assert.equal(await stored, 200, 'the server stored it');
  assert.equal((await tab.draft()).rev, '4');
  assert.equal(tab.heard, '3', 'the page has not heard so');

  await tab.reload();
  assert.equal(tab.heading(), 'Three', 'no text is lost');
  assert.deepEqual(tab.state(), { ...QUIET, undo: 3, redo: 0 });
  await tab.reload();
  assert.deepEqual(tab.state(), { ...QUIET, undo: 3, redo: 0 }, 'a second reload is a normal one');

  await step('undo', 'Two');
  await step('undo', 'One');
  await step('undo', start);
  await step('redo', 'One');
  await step('redo', 'Two');
  await step('redo', 'Three');
  tab.edit('Four');
  await tab.saved('11');
  assert.deepEqual(tab.state(), { ...QUIET, undo: 4, redo: 0 });
});

test('the first edit, an Undo and a Redo are kept the same way', async (t) => {
  const tab = await openReloadTab(t);
  const start = tab.heading();
  /** @param {() => unknown} change @param {number} undo @param {number} redo @param {string} heading */
  const cut = async (change, undo, redo, heading) => {
    const stored = tab.holdAnswer();
    change();
    assert.equal(await stored, 200);
    await tab.reload();
    assert.equal(tab.heading(), heading);
    assert.deepEqual(tab.state(), { ...QUIET, undo, redo });
  };
  await cut(() => tab.edit('One'), 1, 0, 'One');
  await cut(() => tab.editor.undo(), 0, 1, start);
  await cut(() => tab.editor.redo(), 1, 0, 'One');
});

test('a page changed elsewhere ends the steps, with a note', async (t) => {
  const { tab, untouched } = await edited(t);
  await tab.elsewhere(theirs('Theirs'));
  await tab.reload();
  assert.deepEqual(tab.state(), CHANGED);
  await untouched('Theirs');
});

test('a change stored in place of our save is an outside change', async (t) => {
  const { tab, untouched } = await edited(t);
  const sent = tab.loseSave();
  tab.edit('Three');
  await sent;
  // The very next revision, and our heading too, but not all ours.
  await tab.elsewhere((page) => {
    theirs('Three')(page);
    page.section.blocks[1].text = 'Their paragraph';
  });
  assert.equal((await tab.draft()).rev, '4');
  await tab.reload();
  assert.deepEqual(tab.state(), CHANGED);
  await untouched('Three');
  assert.equal(tab.editor.section.blocks[1].text, 'Their paragraph');
});

for (const [what, heading] of [['another heading', 'Theirs'], ['the same words again', 'Three']]) {
  test(`a change stored after our save, with ${what}, is an outside change`, async (t) => {
    const { tab, untouched } = await edited(t);
    const stored = tab.holdAnswer();
    tab.edit('Three');
    assert.equal(await stored, 200);
    await tab.elsewhere(theirs(heading));
    await tab.reload();
    assert.deepEqual(tab.state(), CHANGED);
    await untouched(heading);
  });
}

test('a save that never got there leaves the page and the steps from before it', async (t) => {
  const { tab, step, start } = await edited(t);
  const sent = tab.loseSave();
  tab.edit('Three');
  await sent;
  await tab.reload();
  assert.equal(tab.heading(), 'Two', 'the server never had the last edit');
  assert.deepEqual(tab.state(), { ...QUIET, undo: 2, redo: 0 });
  await step('undo', 'One');
  await step('undo', start);
});

// A reload that opened the page without the lost edit has given that edit up. Nothing later brings it back or tells of
// it: the page can't know our own save, arriving late, from someone else's save of the same words.
for (const [what, later] of /** @type {const} */ ([
  ['other words saved elsewhere', 'Theirs'], ['the same words saved elsewhere', 'Lost'], ['our save arriving late', ''],
])) {
  test(`after a reload without the lost edit, ${what}: a tab with no steps says nothing`, async (t) => {
    const tab = await openReloadTab(t);
    const sent = tab.loseSave();
    tab.edit('Lost');
    const arrive = await sent;
    await tab.reload();
    assert.deepEqual(tab.state(), { ...QUIET, undo: 0, redo: 0 });
    if (later) await tab.elsewhere(theirs(later));
    else assert.equal(await arrive(), 200);
    await tab.reload();
    assert.equal(tab.heading(), later || 'Lost');
    assert.deepEqual(tab.state(), { ...QUIET, undo: 0, redo: 0 });
    tab.edit('Next');
    await tab.saved('3');
    assert.deepEqual(tab.state(), { ...QUIET, undo: 1, redo: 0 });
  });

  test(`after a reload without the lost edit, ${what}: earlier steps end, with a note`, async (t) => {
    const { tab, untouched } = await edited(t);
    const sent = tab.loseSave();
    tab.edit('Lost');
    const arrive = await sent;
    await tab.reload();
    assert.deepEqual(tab.state(), { ...QUIET, undo: 2, redo: 0 });
    if (later) await tab.elsewhere(theirs(later));
    else assert.equal(await arrive(), 200);
    await tab.reload();
    assert.deepEqual(tab.state(), CHANGED);
    await untouched(later || 'Lost');
  });
}

test('the same change made elsewhere, in place of our lost save, leaves the same page to undo', async (t) => {
  const { tab, step } = await edited(t);
  const sent = tab.loseSave();
  tab.edit('Three');
  await sent;
  await tab.elsewhere(theirs('Three'));
  await tab.reload();
  assert.deepEqual(tab.state(), { ...QUIET, undo: 3, redo: 0 });
  await step('undo', 'Two');
  await step('redo', 'Three');
});
