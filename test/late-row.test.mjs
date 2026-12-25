// A blank row in a list's or a form's fields, and the cursor in it, when the block is applied. An app that is asked
// about each step (`accept`) can answer when the author is in that row already: it stays as long as they are in it.
// Without `accept` the answer comes inside the apply, and a row that was emptied before it goes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const doc = view.document;
const question = (/** @type {string} */ id, /** @type {string} */ prompt) => ({ id, type: 'text', prompt });
const LIST = { type: 'list', items: ['Oil', 'Wick'], noun: 'item', box: 'list-item' };
const BLOCKS = [LIST, { type: 'form', title: 'Ask us', submitLabel: 'Send',
  questions: [question('q1', 'Oil'), question('q2', 'Wick')], noun: 'question', box: 'form-label' }];
const CTRL = { ctrlKey: true };

/** The block's fields beside its page. @param {any} t @param {any} of */
async function beside(t, { noun, box, ...block }) {
  const me = await slow(t, [{ id: 'p1', type: 'paragraph', text: 'Words' }, { id: 'b', ...block }]), { editor } = me;
  const inspector = doc.body.appendChild(doc.createElement('aside'));
  mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector, getDraft: () => undefined }));
  editor.focusBlock('b');
  await quiet();
  const rows = () => /** @type {HTMLInputElement[]} */ ([...inspector.querySelectorAll(`input[name^=${box}]`)]);
  const button = (/** @type {string} */ label) => /** @type {HTMLElement} */ ([
    ...inspector.querySelectorAll('[data-slot=button]')].find((at) => at.textContent === label));
  return { ...me, rows, said: () => rows().map(({ value }) => value),
    note: () => inspector.querySelector(`[data-slot=agility-${block.type}-note]`)?.textContent,
    stored: () => {
      const { items, questions } = editor.section.blocks[1];
      return items ?? questions.map((/** @type {any} */ each) => each.prompt);
    },
    /** Letters as a browser takes them: only where the cursor is. @param {string} words */
    async put(words) {
      for (const letter of words) {
        const at = me.box();
        if (at.localName === 'input' && !at.readOnly) {
          at.value += letter;
          at.dispatchEvent(new view.Event('input', { bubbles: true }));
        }
        await quiet();
      }
    },
    /** All its words are taken out, with the cursor in it. @param {number} at */
    async empty(at) {
      const box = rows()[at];
      box.focus();
      box.value = '';
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    /** With the mouse: the button takes the cursor, unless it says no to that. @param {string} label */
    async click(label) {
      const at = button(label);
      const on = (/** @type {string} */ type) =>
        at.dispatchEvent(new view.MouseEvent(type, { bubbles: true, cancelable: true }));
      on('pointerdown');
      if (on('mousedown')) at.focus();
      on('click');
      await quiet();
    },
    async leave() { me.box().blur(); await later(); },
    /** The app's answer to what is on its way. @param {'yes' | 'no'} word */
    async says(word) {
      assert.equal(me.waiting(), 1, 'the app is asked once');
      me.fail(word === 'no' ? '500' : '');
      await me.answer();
      await later();
      me.fail('');
    },
    blank: `Blank ${noun} 1 is empty, so it will be dropped when the ${block.type} is applied.`,
    gone: `Dropped 1 blank ${noun} when the ${block.type} was applied.` };
}

/** Just after Enter in the last row. @param {any} t @param {any} block */
async function open(t, block) {
  const me = await beside(t, block);
  me.rows()[1].focus();
  await me.put('s');
  await me.key('Enter');
  assert.deepEqual([me.said(), me.rows().indexOf(me.box())], [['Oil', 'Wicks', ''], 2], 'the cursor is in the new row');
  return me;
}

for (const block of BLOCKS) {
  test(`${block.type}: the yes comes late, and the letters after it land in the blank row`, async (t) => {
    const me = await open(t, block), blank = me.box();
    await me.says('yes');
    assert.deepEqual([me.stored(), me.said()], [['Oil', 'Wicks'], ['Oil', 'Wicks', '']]);
    assert.deepEqual([me.box() === blank, me.note()], [true, me.blank]);
    await me.put('Match');
    assert.deepEqual([me.said(), me.note()], [['Oil', 'Wicks', 'Match'], '']);
    await me.leave();
    await me.says('yes');
    assert.deepEqual(me.stored(), ['Oil', 'Wicks', 'Match'], 'and they are in the next apply');
  });

  test(`${block.type}: Enter between two rows, and a late yes leaves the cursor in the new one`, async (t) => {
    const me = await beside(t, block);
    me.rows()[0].focus();
    await me.put('s');
    await me.key('Enter');
    const blank = me.box();
    assert.equal(me.rows().indexOf(blank), 1);
    await me.says('yes');
    assert.ok(me.box() === blank, `the cursor is in ${me.box().localName}`);
    assert.deepEqual([me.said(), me.note()], [['Oils', '', 'Wick'], me.blank]);
    await me.put('Match');
    await me.leave();
    await me.says('yes');
    assert.deepEqual(me.stored(), ['Oils', 'Match', 'Wick']);
  });

  test(`${block.type}: the no comes late, and the row and its letters stay too`, async (t) => {
    const me = await open(t, block);
    await me.says('no');
    await me.put('Match');
    await me.leave();
    await me.says('yes');
    assert.deepEqual([me.stored(), me.said()], [['Oil', 'Wicks', 'Match'], ['Oil', 'Wicks', 'Match']]);
  });

  test(`${block.type}: a second late yes leaves the row too, and it goes once it is left blank`, async (t) => {
    const me = await open(t, block), blank = me.box();
    await me.says('yes');
    for (const letter of ['x', 'y']) {
      me.rows()[0].focus();
      await me.put(letter);
      blank.focus();
      // As when the host looks again, before the app has answered.
      me.editor.dispatchEvent(new view.Event('bp-agility:select'));
      await later();
      await me.says('yes');
      assert.deepEqual([me.said().at(-1), me.box() === blank, me.note()], ['', true, me.blank]);
    }
    me.rows()[0].focus();
    await me.put('z');
    await me.leave();
    await me.says('yes');
    assert.deepEqual([me.stored(), me.said(), me.note()], [['Oilxyz', 'Wicks'], ['Oilxyz', 'Wicks'], me.gone]);
  });

  test(`${block.type}: of two blank rows the late yes takes the one the author isn’t in`, async (t) => {
    const me = await open(t, block);
    await me.click(`Add ${block.noun}`);
    assert.equal(me.rows().length, 4);
    const last = me.box();
    await me.says('yes');
    assert.deepEqual([me.said(), me.box() === last, me.note()], [['Oil', 'Wicks', ''], true, me.blank]);
  });

  test(`${block.type}: Escape before the yes leaves the row, and it goes as before`, async (t) => {
    const me = await open(t, block);
    await me.key('Escape');
    assert.deepEqual(me.caret(), ['b']);
    await me.says('yes');
    assert.deepEqual([me.said(), me.note(), me.caret()], [['Oil', 'Wicks'], me.gone, ['b']]);
  });

  test(`${block.type}: Undo after the yes brings back what was stored, and only that`, async (t) => {
    const me = await open(t, block);
    await me.says('yes');
    await me.leave();
    me.undo();
    await me.says('yes');
    assert.deepEqual([me.stored(), me.said(), me.note()], [['Oil', 'Wick'], ['Oil', 'Wick'], '']);
  });
}

/** Both ways to apply that leave the cursor in the row. @type {[string, (me: any) => Promise<unknown>][]} */
const WAYS = [['Apply with the mouse', (me) => me.click('Apply')], ['Ctrl+Enter', (me) => me.press('Enter', CTRL)]];

for (const [way, apply] of WAYS) {
  test(`without accept, an item that was emptied goes with ${way}, and the note says so`, async (t) => {
    const me = await beside(t, { ...LIST, items: ['Oil', 'Wick', 'Match'] });
    me.editor.accept = null;
    await me.empty(2);
    assert.equal(me.note(), me.blank);
    await apply(me);
    await later();
    assert.equal(me.waiting(), 0, 'nobody is asked');
    assert.deepEqual([me.stored(), me.said(), me.note()], [['Oil', 'Wick'], ['Oil', 'Wick'], me.gone]);
  });
}

test('with a late yes, an item that was emptied goes with Apply too: the cursor is on the block by then', async (t) => {
  const me = await beside(t, { ...LIST, items: ['Oil', 'Wick', 'Match'] });
  await me.empty(2);
  await me.click('Apply');
  await me.says('yes');
  assert.deepEqual([me.stored(), me.said(), me.note()], [['Oil', 'Wick'], ['Oil', 'Wick'], me.gone]);
});

test('with a late yes to Ctrl+Enter, the emptied item with the cursor stays, and takes letters', async (t) => {
  const me = await beside(t, { ...LIST, items: ['Oil', 'Wick', 'Match'] });
  await me.empty(2);
  await me.press('Enter', CTRL);
  await me.says('yes');
  assert.deepEqual([me.stored(), me.said(), me.note()], [['Oil', 'Wick'], ['Oil', 'Wick', ''], me.blank]);
  await me.put('Lamp');
  await me.leave();
  await me.says('yes');
  assert.deepEqual(me.stored(), ['Oil', 'Wick', 'Lamp']);
});
