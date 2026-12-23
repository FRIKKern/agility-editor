// Words being written while the page is saved stay in the block they are written in, whatever is pressed, and nothing
// from before a new page comes into it. On Agility's own page and in an app.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FAILURES, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const LAST = 'Another paragraph', Z = { ctrlKey: true }, ALT = { altKey: true };

for (const [way, mount] of Object.entries(WAYS)) {
  /** "One" is on its way to the server, and "Two" is being written under it. @param {any} t */
  const during = async (t) => {
    const page = await mount(t);
    await page.open('h1');
    await page.key('Enter');
    await page.type('One');
    await page.key('Enter');
    await page.type('Two');
    assert.equal(page.waiting(), 1);
    return page;
  };
  const agree = async (/** @type {any} */ page, /** @type {string[]} */ want) => {
    await page.settle();
    assert.deepEqual(page.words(), want);
    assert.deepEqual(page.stored(), page.editor.section);
    assert.deepEqual([page.unsaved(), page.warns()], [false, false]);
  };

  for (const [name, press] of /** @type {[string, (page: any) => Promise<unknown>][]} */ ([
    ['Ctrl+Z', ({ key }) => key('z', Z)], ['Alt+ArrowDown', ({ key }) => key('ArrowDown', ALT)],
    ['Alt+Shift+ArrowLeft', ({ key }) => key('ArrowLeft', { altKey: true, shiftKey: true })],
  ])) test(`${way}: ${name} in the open text during a save is the text's own`, async (t) => {
    const page = await during(t), { answer, type, key, caret, editor } = page;
    const before = JSON.stringify(editor.section), box = page.box();
    await press(page);
    assert.deepEqual([JSON.stringify(editor.section), page.box() === box], [before, true], 'nothing else happens');
    await answer();
    await type('!');
    assert.equal(caret()[1], 'Two!');
    await key('Escape');
    await agree(page, ['Draft', 'One', 'Two!', LAST]);
  });

  test(`${way}: a press on another block, and then Undo and a move there, with new words written`, async (t) => {
    const page = await during(t), { answer, key, editor, box, words } = page;
    const other = editor.querySelector('[data-block-id=p1]');
    const send = (/** @type {string} */ type) => other.dispatchEvent(new view.MouseEvent(type, { bubbles: true }));
    send('pointerdown');
    box().blur();
    send('pointerup');
    await new Promise((done) => { setTimeout(done, 5); });
    editor.focusBlock('p1');
    assert.deepEqual(words(), ['Draft', 'One', 'Two', LAST], 'in the block they were written in');
    await key('ArrowRight', ALT);
    await key('z', Z);
    assert.deepEqual(words(), ['Draft', 'One', 'Two', LAST], 'Undo takes the move');
    await answer();
    await key('z', Z);
    await agree(page, ['Draft', 'One', LAST]);
  });

  test(`${way}: keys that move the caret or select go to the text at once`, async (t) => {
    const { box, answer, caret, fail } = await during(t);
    for (const [name, props] of /** @type {[string, object][]} */ ([['Home', {}], ['ArrowLeft', {}], ['ArrowUp', {}],
      ['End', { shiftKey: true }], ['a', Z], ['a', { metaKey: true }]])) {
      const event = new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props });
      box().dispatchEvent(event);
      assert.deepEqual([event.defaultPrevented, box().readOnly], [false, false], `${name} is the browser's`);
    }
    for (const how of ['', ...FAILURES]) {
      box().select();
      fail(how);
      await answer();
      assert.deepEqual(caret().slice(1), ['Two', 0, 3], `the words and what is selected in them (${how || 'saved'})`);
    }
  });

  for (const type of ['paragraph', 'quote']) test(`${way}: the first words in a new block (${type}) while the block ` +
    'itself is being saved', async (t) => {
    const page = await mount(t), { editor, key, answer, box, caret } = page, write = page.type;
    editor.focusBlock('h1');
    editor.apply([{ op: 'insert-after', afterId: 'h1', block: { type, id: 'new', text: 'Add words' } }], 'Added',
      ...type === 'quote' ? ['new'] : []);
    await quiet();
    assert.equal(page.waiting(), 1, 'the block is on its way');
    if (type === 'paragraph') await page.open('new');
    assert.deepEqual(caret().slice(0, 2), ['new', 'Add words'], 'it is open for writing');
    box().select();
    await write('Fir');
    await answer();
    assert.deepEqual(caret(), ['new', 'Fir', 3, 3]);
    await write('st words');
    await key('Escape');
    await agree(page, ['Draft', 'First words', LAST]);
    page.undo();
    await quiet();
    assert.deepEqual(page.words(), ['Draft', 'Add words', LAST], 'the words are one step');
    page.undo();
    await agree(page, ['Draft', LAST]);
  });

  test(`${way}: a page that is made read-only by its host takes nothing, and the words stay in the open text`,
    async (t) => {
      const page = await during(t), { editor, key, type, caret, words } = page;
      await key('Escape');
      await page.settle();
      await page.open('p1');
      await type('!');
      editor.readOnly = true;
      assert.equal(editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'No' } }), false);
      await key('Escape');
      assert.deepEqual(words(), ['Draft', 'One', 'Two', LAST]);
      assert.equal(caret()[1], `${LAST}!`);
      editor.readOnly = false;
      await key('Escape');
      assert.equal(words().at(-1), `${LAST}!`);
      editor.focusBlock('h1');
      await key('Enter');
      await type('!');
      await key('Escape');
      await agree(page, ['Draft!', 'One', 'Two', `${LAST}!`]);
    });

  test(`${way}: another page in its place takes no words from the one before, and can be written in`, async (t) => {
    const page = await during(t), { editor, key, type, answer, words, open } = page;
    page.fail('conflict');
    await answer();
    page.fail('');
    page.stored().blocks[0].text = 'Newer';
    await page.renew();
    assert.deepEqual(words(), ['Newer', LAST]);
    await open('p1');
    await type('!');
    await key('Escape');
    await page.settle();
    assert.deepEqual([words(), editor.readOnly], [['Newer', `${LAST}!`], false]);
    // An app's reopen keeps the open text beside the page, and leaving asks until the author has seen to it.
    if (way === 'an app') {
      assert.match(editor.querySelector('[data-slot=agility-recovered-note]').textContent, /: Two$/);
      assert.equal(page.warns(), true);
      editor.querySelector('[data-slot=agility-recovered] [data-slot=button]').click();
      [...editor.querySelectorAll('ui-dialog button')].find(({ textContent }) => textContent === 'Remove').click();
    }
    await agree(page, ['Newer', `${LAST}!`]);
  });
}
