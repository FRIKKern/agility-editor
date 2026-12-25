// Something typed and not applied, in an app (docs/TEXT-OWNER.md, rules 4 and 5): a number under Layout, and a new
// field's name or title. `app.reopen()` without `discard` keeps it and says what to do, and a new field counts as
// unsaved. The same on Agility's own page: unapplied-asks.test.mjs. More about numbers: layout-number-app.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { Event, mountPanel, STEP } from '../test-support/publish-panel.mjs';

const NUMBERS = 'Apply the numbers you typed under Layout, or put the old ones back.';
/** For a number that can't be used. */
const WRONG = 'Correct and apply the numbers you typed under Layout, or put the old ones back.';
const FIELD = 'Add the new field you began under “Fill from a field”, or empty its name and title.';
const reopens = (/** @type {string} */ first) => ({ message: `${first} Then reopen.` });

/** An app with its publish panel, and the paragraph chosen. @param {any} t */
async function open(t) {
  const it = await mountPanel(t), { app } = it, root = app.editor.parentElement;
  /** @type {boolean[]} */ const told = [];
  app.editor.addEventListener('bp-agility:unsaved', () => told.push(app.unsaved));
  const box = (/** @type {string} */ label) => label === 'Column span'
    ? root.querySelector('[data-slot=agility-place-inspector] [name=colSpan]')
    : root.querySelector(`input[aria-label="${label}"]`);
  const me = { ...it, box, told: () => told.splice(0), says: () => it.status.textContent,
    async choose(/** @type {string} */ id) { app.editor.focusBlock(id); await pause(5); },
    async click(/** @type {string} */ label) {
      root.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
      await pause(5);
    },
    type(/** @type {string} */ label, /** @type {string} */ value) {
      box(label).value = value;
      box(label).dispatchEvent(new Event('input', { bubbles: true }));
      return pause(5);
    } };
  await me.choose('p1');
  me.told();
  return me;
}

for (const value of ['0', '9']) {
  test(`reopen without discard keeps Column span ${value} that isn’t applied, and says what to do`, async (t) => {
    const { app, box, click, type } = await open(t);
    await click('Layout');
    const was = box('Column span').value;
    await type('Column span', value);
    await assert.rejects(app.reopen(), reopens(value === '9' ? NUMBERS : WRONG));
    assert.deepEqual([box('Column span').value, app.unsaved], [value, true]);
    await type('Column span', was);
    await app.reopen();
    assert.equal(app.unsaved, false);
  });
}

test('a number typed while the page is on its way keeps the page', async (t) => {
  const { app, box, click, type } = await open(t);
  await click('Layout');
  const opening = assert.rejects(app.reopen(), reopens(NUMBERS));
  await type('Column span', '9');
  await opening;
  assert.equal(box('Column span').value, '9');
});

test('a number that is applied is an edit like any other: a save, and the page opens again', async (t) => {
  const { app, click, type } = await open(t);
  await click('Layout');
  await type('Column span', '9');
  await click('Apply layout');
  await assert.rejects(app.reopen(), /^Error: Save your changes before reopening\.$/);
  await app.save();
  await app.reopen();
  assert.equal(app.unsaved, false);
});

for (const label of ['Field title', 'Field name']) {
  test(`${label} half-written is unsaved, and stops reopening and publishing until it is emptied`, async (t) => {
    const { app, box, buttons, choose, says, told, type } = await open(t);
    assert.deepEqual([app.unsaved, buttons()], [false, [STEP]]);
    await type(label, 'Summ');
    assert.deepEqual([app.unsaved, told()], [true, [true]], 'the app is told');
    assert.deepEqual([app.dirty, app.typing], [false, false], 'a save doesn’t help');
    assert.deepEqual([says(), buttons()], [`${FIELD} Then publish.`, []]);
    await assert.rejects(app.reopen(), reopens(FIELD));
    await choose('h1');
    assert.equal(app.unsaved, true, 'also while it waits at another block');
    await choose('p1');
    assert.equal(box(label).value, 'Summ');
    told();
    await type(label, '');
    assert.deepEqual([app.unsaved, told(), buttons()], [false, [false], [STEP]]);
    await app.reopen();
  });
}

test('words in Edit paragraph that are put back are not unsaved, and the app is told', async (t) => {
  const { app, click, told } = await open(t);
  await click('Edit paragraph');
  const box = app.editor.parentElement.querySelector('textarea[aria-label="Paragraph text"]'), was = box.value;
  for (const [value, holds] of [[`${was}x`, true], [was, false]]) {
    box.value = value;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    assert.deepEqual([app.typing, app.unsaved, told()], [holds, holds, [holds]]);
  }
});

test('reopen with discard takes a half-written field, and nothing is unsaved', async (t) => {
  const { app, box, choose, type } = await open(t);
  await type('Field name', 'summ');
  await app.reopen({ discard: true });
  await choose('p1');
  assert.deepEqual([app.unsaved, box('Field name').value], [false, '']);
});

test('a new field that is added is an edit like any other', async (t) => {
  const { app, click, says, type } = await open(t);
  await type('Field name', 'summ');
  await type('Field title', 'Summary');
  await click('Add field and fill this block');
  assert.deepEqual([app.dirty, says()], [true, 'Save your changes first, then publish.']);
});
