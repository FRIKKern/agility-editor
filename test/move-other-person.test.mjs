// A move waits for the app's answer (`accept`, contract 0.2). Another person saves meanwhile, and the app gives the
// editor the new `rev`, `fieldRevs` or both. The author must see the move when the app says yes, as it is stored then,
// or be told that it is lost and see the block where it was.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { area, moved, old, saving, WAYS } from '../test-support/move-in-save.mjs';

const GIVES = /** @type {const} */ ({ rev: ['rev'], fieldRevs: ['fieldRevs'], 'rev and fieldRevs': ['rev', 'fieldRevs'] });
const ANSWERS = /** @type {const} */ (['yes', 'no', 'no answer']);
const LOST = /^Could not move Paragraph “Draft”\./;
const SILENT = /^No answer came\. Paragraph “Draft” is shown where it was\.$/;

/** Gives the editor what the app was told of. @param {any} editor @param {readonly string[]} what */
function give(editor, what) {
  if (what.includes('rev')) editor.rev = 'other';
  if (what.includes('fieldRevs')) editor.fieldRevs = { title: 'other' };
}

/** The page in the app's own store, where each step goes in by itself. A move the app says yes to is stored before the
 * other person saves. One it says no to came after that, on an old revision.
 * @param {import('node:test').TestContext} t */
async function shared(t) {
  const page = await saving(t), { editor, answers, flush } = page;
  await page.saved();
  const stored = editor.section, rev = editor.rev;
  const at = (/** @type {string} */ id) => stored.blocks.find((/** @type {any} */ block) => block.id === id);
  return { ...page, rev, text: (/** @type {string} */ id) => at(id)?.text,
    /** @param {string} how @param {string} [changes] the block the other person changes, or 'h1 away' */
    otherSaves(how, changes = 'p1') {
      if (how === 'yes') stored.layout.frames.wide.places.h1.area = moved;
      if (changes !== 'h1 away') { at(changes).text = 'Theirs'; return; }
      stored.blocks = stored.blocks.filter((/** @type {any} */ block) => block.id !== 'h1');
      for (const { places } of Object.values(stored.layout.frames)) delete places?.h1;
    },
    async ends(/** @type {string} */ how) {
      if (how !== 'no answer') { await answers(how); return; }
      t.mock.timers.tick(10_000);
      await flush();
    },
    places: () => ({ page: area(editor.section), seen: page.places().seen,
      stored: stored.layout.frames.wide.places.h1?.area }) };
}

/** @param {Awaited<ReturnType<typeof shared>>} page @param {string} how @param {readonly string[]} what
 * @param {boolean} [away] the other person took the block away: it is stored nowhere */
function right({ editor, places, bar, heard, rev }, how, what, away = false) {
  const at = how === 'yes' ? moved : old;
  assert.deepEqual(places(), { page: at, seen: at, stored: away ? undefined : at });
  const words = how === 'no answer' ? SILENT : LOST, told = heard.filter((said) => words.test(said)).length;
  if (how === 'yes') {
    assert.deepEqual(heard.filter((said) => LOST.test(said) || SILENT.test(said)), []);
    assert.deepEqual([editor.rev, editor.fieldRevs], ['move', { title: 'move' }], 'by what the app answered');
    return;
  }
  assert.match(bar(), words);
  assert.equal(told, 1);
  if (how === 'no') assert.match(bar(), /No room/, 'with the app’s reason');
  assert.deepEqual([editor.rev, editor.fieldRevs],
    [what.includes('rev') ? 'other' : rev, what.includes('fieldRevs') ? { title: 'other' } : {}]);
}

for (const way of WAYS) for (const [name, what] of Object.entries(GIVES)) for (const how of ANSWERS) {
  test(`${way}: the app gives ${name}, then ${how}`, async (t) => {
    const page = await shared(t);
    await page.move(way);
    page.otherSaves(how);
    page.heard.length = 0;
    give(page.editor, what);
    await page.flush();
    await page.ends(how);
    right(page, how, what);
  });
}

for (const changes of ['h1', 'h1 away']) for (const [name, what] of Object.entries(GIVES)) for (const how of ANSWERS) {
  test(`${changes === 'h1' ? 'the same block is changed' : 'the block is taken away'}: ${name}, then ${how}`, async (t) => {
    const page = await shared(t);
    await page.move('Space');
    page.otherSaves(how, changes);
    page.heard.length = 0;
    give(page.editor, what);
    await page.flush();
    await page.ends(how);
    right(page, how, what, changes === 'h1 away');
  });
}

for (const [name, what] of Object.entries(GIVES)) for (const how of ['yes', 'no']) {
  test(`our own save ended first, then the app gives ${name}, then ${how}`, async (t) => {
    const { editor, move, saved, answers, places, bar, heard } = await saving(t);
    await move('Space');
    await saved();
    heard.length = 0;
    give(editor, what);
    await answers(how);
    const at = how === 'yes' ? moved : old;
    assert.deepEqual(places(), { page: at, seen: at, stored: old });
    if (how === 'yes') assert.deepEqual(heard.filter((words) => LOST.test(words)), []); else assert.match(bar(), LOST);
  });
}

test('the app gives the fieldRevs that stand already, then yes', async (t) => {
  const page = await shared(t);
  await page.move('Space');
  page.otherSaves('yes');
  page.editor.fieldRevs = page.editor.fieldRevs;
  await page.ends('yes');
  right(page, 'yes', []);
});

test('Alt is still held as the app gives rev: the move is asked for, or told of as lost', async (t) => {
  const { editor, block, key, asked, bar, flush } = await shared(t);
  editor.focusBlock('h1');
  block().focus();
  key('ArrowRight', { altKey: true });
  give(editor, ['rev']);
  key('Alt', {}, 'keyup');
  await flush();
  if (!asked.length) assert.match(bar(), LOST);
});

// What is right already, and must stay so.

for (const way of WAYS) for (const how of ['yes', 'no']) {
  test(`stays: ${way}: our own save fails with 412, then ${how}`, async (t) => {
    const { db, move, saved, answers, places, flush, bar } = await saving(t);
    await move(way);
    db.fail(412);
    await assert.rejects(saved(), /changed elsewhere/);
    await flush();
    await answers(how);
    const at = how === 'yes' ? moved : old;
    assert.deepEqual(places(), { page: at, seen: at, stored: old });
    if (how === 'no') assert.match(bar(), LOST); else assert.doesNotMatch(bar(), LOST);
  });
}

for (const [name, what] of Object.entries(GIVES)) for (const how of ANSWERS) {
  test(`stays: what the other person stored is never written over by the move: ${name}, then ${how}`, async (t) => {
    const page = await shared(t);
    await page.move('Space');
    page.otherSaves(how);
    give(page.editor, what);
    await page.flush();
    await page.ends(how);
    await page.flush();
    assert.equal(page.asked.length, 1, 'the move isn’t sent again');
    assert.equal(page.asked[0].fence.ifRev, page.rev, 'and went by the old revision');
    assert.equal(page.text('p1'), 'Theirs');
  });
}

test('stays: the app gives the rev that stands already, then yes', async (t) => {
  const page = await shared(t);
  await page.move('Space');
  page.otherSaves('yes');
  page.editor.rev = page.rev;
  await page.ends('yes');
  right(page, 'yes', []);
});

for (const [name, what] of Object.entries(GIVES)) {
  test(`stays: the block is lifted with Space, not dropped, as the app gives ${name}`, async (t) => {
    const { editor, block, key, asked, flush } = await shared(t);
    editor.focusBlock('h1');
    block().focus();
    key(' ');
    key('ArrowRight');
    give(editor, what);
    key(' ');
    await flush();
    assert.equal(asked.length, 1);
    assert.equal(asked[0].fence.ifRev, editor.rev);
  });
}
