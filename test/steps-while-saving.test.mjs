// What an author asks for while the page is being saved, and then writes on: each step is taken at once and in order,
// so nothing asked for earlier runs on words written later. On Agility's own page and in an app.
import assert from 'node:assert/strict';
import test from 'node:test';
import { quiet, WAYS } from '../test-support/held-saves.mjs';

const LAST = 'Another paragraph', Z = { ctrlKey: true }, SHIFT_Z = { ctrlKey: true, shiftKey: true };

for (const [way, mount] of Object.entries(WAYS)) {
  /** "One" is on its way to the server, and its paragraph has the focus. @param {any} t */
  const during = async (t) => {
    const page = await mount(t);
    await page.open('h1');
    await page.key('Enter');
    await page.type('One');
    await page.key('Escape');
    assert.equal(page.waiting(), 1);
    return page;
  };
  /** The page, what is stored and a new visit agree. @param {Awaited<ReturnType<typeof during>>} page
   * @param {string[]} want */
  const agree = async (page, want) => {
    await page.settle();
    assert.deepEqual(page.words(), want);
    assert.deepEqual(page.stored(), page.editor.section);
    assert.deepEqual([page.unsaved(), page.warns()], [false, false]);
    assert.deepEqual(await page.reopened(), want);
  };
  const button = (/** @type {any} */ page, /** @type {string} */ name) =>
    page.editor.querySelector(`[data-slot=agility-bar] ui-button[aria-label="${name}"] [data-slot=button]`);
  const usable = (/** @type {any} */ page, /** @type {string} */ name) =>
    !button(page, name).closest('[disabled], [aria-disabled=true]') && !button(page, name).disabled;

  test(`${way}: Undo during a save, and then writing in the same place`, async (t) => {
    const page = await during(t), { key, type, open, words, caret } = page;
    await key('z', Z);
    assert.deepEqual(words(), ['Draft', LAST], 'at once');
    assert.deepEqual(caret(), ['h1']);
    await key('Enter');
    await type(' more');
    await page.answer();
    assert.deepEqual(caret().slice(0, 2), ['h1', 'Draft more']);
    await type(' words');
    await key('Escape');
    await agree(page, ['Draft more words', LAST]);
    await open('p1');
  });

  test(`${way}: a paragraph changed, Undo, and changed again, all during saves`, async (t) => {
    const page = await during(t), { key, type, open, box, undo } = page;
    await open('p1');
    box().select();
    await type('First');
    await key('Escape');
    await key('z', Z);
    assert.deepEqual(page.words(), ['Draft', 'One', LAST]);
    await key('Enter');
    box().select();
    await type('Second');
    await key('Escape');
    await page.settle();
    assert.deepEqual(page.words(), ['Draft', 'One', 'Second'], 'the last thing written stands');
    undo();
    await page.settle();
    assert.deepEqual(page.words(), ['Draft', 'One', LAST], 'and is what Undo takes first');
    await agree(page, ['Draft', 'One', LAST]);
  });

  test(`${way}: Redo during a save, and then writing`, async (t) => {
    const page = await during(t), { key, type, words, undo, redo } = page;
    await key('z', Z);
    await key('Z', SHIFT_Z);
    assert.deepEqual(words(), ['Draft', 'One', LAST], 'at once');
    await key('Enter');
    await type(' more');
    await page.answer();
    await type('!');
    await key('Escape');
    assert.deepEqual(words(), ['Draft', 'One more!', LAST]);
    assert.equal(usable(page, 'Redo'), false, 'nothing is left to redo after something new');
    redo();
    await page.settle();
    undo();
    await page.settle();
    assert.deepEqual(words(), ['Draft', 'One', LAST]);
    await agree(page, ['Draft', 'One', LAST]);
  });

  for (const arrow of ['ArrowDown', 'ArrowRight']) test(`${way}: Alt+${arrow} during a save, and then writing`,
    async (t) => {
      const page = await during(t), { key, type, caret, editor } = page, id = caret()[0], from = editor.section.layout;
      await key(arrow, { altKey: true });
      await key('Enter');
      const box = page.box();
      assert.equal(box.localName, 'textarea');
      await type(' more');
      await page.answer();
      await new Promise((done) => { setTimeout(done, 650); }); // A row of moves by key ends after 600 ms.
      await type(' words');
      assert.deepEqual(caret(), [id, 'One more words', 14, 14], 'the open text is left alone');
      await key('Escape');
      await page.settle();
      assert.deepEqual(new Set(page.words()), new Set(['Draft', 'One more words', LAST]));
      assert.notDeepEqual([editor.section.layout, page.words()], [from, ['Draft', 'One more words', LAST]], 'moved too');
      await agree(page, page.words());
    });

  test(`${way}: a move by key is kept when the answer comes in the middle of it`, async (t) => {
    const page = await during(t), { key, editor } = page, from = structuredClone(editor.section.layout);
    await key('ArrowRight', { altKey: true });
    await page.answer();
    await new Promise((done) => { setTimeout(done, 650); });
    assert.notDeepEqual(editor.section.layout, from);
    await agree(page, ['Draft', 'One', LAST]);
  });

  test(`${way}: Undo and Redo in the toolbar can be pressed during a save, and Publish request not`, async (t) => {
    const page = await during(t), { words } = page;
    t.diagnostic(page.editor.querySelector('[data-slot=agility-bar]').outerHTML);
    assert.deepEqual([usable(page, 'Undo'), usable(page, 'Redo')], [true, false]);
    button(page, 'Undo').click();
    await quiet();
    assert.deepEqual(words(), ['Draft', LAST]);
    assert.deepEqual([usable(page, 'Undo'), usable(page, 'Redo')], [false, true]);
    button(page, 'Redo').click();
    await quiet();
    assert.deepEqual([usable(page, 'Undo'), usable(page, 'Redo')], [true, false]);
    assert.equal(page.waiting(), 1, 'all of it in the save after this one');
    assert.equal(usable(page, 'Publish request'), false);
    await agree(page, ['Draft', 'One', LAST]);
  });

  test(`${way}: a block deleted during a save, and then writing in another`, async (t) => {
    const page = await during(t), { key, type, open } = page;
    await key('Delete');
    await open('p1');
    await type('!');
    await page.answer();
    await type('!');
    await key('Escape');
    await page.settle();
    page.undo();
    await agree(page, ['Draft', LAST]);
  });
}
