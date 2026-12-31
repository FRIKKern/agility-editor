// Somebody else's change comes while the open text can't hear it at once: a letter is being composed, a step waits for
// a late app, the words were refused, or the block a new paragraph stands below is gone. No words go in silence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mouse } from '../test-support/drawn-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document, TEXT = '[data-slot=agility-text]';
const said = (/** @type {any} */ editor) =>
  [...editor.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' ');
const later = () => new Promise((done) => { setTimeout(done, 5); });
const texts = (/** @type {any} */ editor) => editor.section.blocks.map((/** @type {any} */ { text }) => text);
const change = (/** @type {any} */ editor, /** @type {string} */ id, /** @type {string} */ text) =>
  assert.ok(editor.apply({ op: 'patch-block', id, set: { text } }, 'Changed'));

/** A letter is begun in p1, and somebody else changes p1 before it is done. @param {any} me */
async function composing(me) {
  await me.open('p1');
  const box = me.box(), end = box.value.length;
  const event = (/** @type {string} */ type) => box.dispatchEvent(new view.Event(type, { bubbles: true }));
  event('compositionstart');
  box.setRangeText('´', end, end, 'end');
  event('input');
  change(me.editor, 'p1', 'Theirs');
  await quiet();
  return { box, finish(letter = 'é') {
    box.setRangeText(letter, end, end + 1, 'end');
    event('input');
    event('compositionend');
  } };
}
for (const [where, way] of Object.entries(WAYS)) {
  for (const how of ['the letter, then the focus', 'the focus, then the letter', 'Escape', 'Enter']) {
    test(`${where}: a letter is composed as somebody changes the text, and it is left: ${how}`, async (t) => {
      const me = await way(t), { editor } = me, { box, finish } = await composing(me);
      if (how.startsWith('the focus')) box.blur();
      finish();
      if (how.startsWith('the letter')) box.blur();
      if (/^E/.test(how)) {
        box.dispatchEvent(new view.KeyboardEvent('keydown', { key: how, bubbles: true, cancelable: true }));
      }
      await later();
      await quiet();
      assert.equal(texts(editor)[1], 'Theirs');
      assert.equal(editor.querySelector(TEXT).value, 'Another paragraphé');
      assert.match(said(editor), /not saved: somebody else changed this text/);
      assert.ok(said(editor).includes(/^E/.test(how) ? 'Esc once more puts' : 'Go back into it and press Esc to put'));
      box.focus();
      await me.key('Escape');
      assert.equal(texts(editor)[1], 'Another paragraphé');
      me.undo();
      await quiet();
      assert.equal(texts(editor)[1], 'Theirs');
    });
  }
}

test('a composed letter that is given up leaves nothing of the author’s: the new words stand', async (t) => {
  const me = await own(t), { box, finish } = await composing(me);
  finish('');
  box.blur();
  await later();
  await quiet();
  assert.equal(texts(me.editor)[1], 'Theirs');
  assert.ok(!me.editor.querySelector(TEXT));
  assert.equal(me.editor.querySelector('[data-block-id=p1]').firstElementChild.textContent, 'Theirs');
});

test('a refused text stays open while the author’s caret is in it, and what is said of it stays true', async (t) => {
  const me = await own(t), { editor } = me;
  await me.open('p1');
  await me.type(' a');
  const box = me.box();
  editor.readOnly = true;
  await me.key('Escape');
  assert.match(said(editor), /not saved: the editor is read-only\. The words stay in the box/);
  editor.readOnly = false;
  editor.refreshValues();
  await quiet();
  assert.ok(doc.activeElement === box && box.isConnected);
  await me.type('b');
  await me.key('Escape');
  assert.equal(texts(editor)[1], 'Another paragraph ab');
  assert.doesNotMatch(said(editor), /not saved/, 'it is stored now');
});

/** An app that answers when it is told to. @param {any} editor */
function late(editor) {
  /** @type {((answer: object) => void)[]} */ const waiting = [];
  let rev = 100;
  editor.accept = () => new Promise((done) => { waiting.push(done); });
  return async () => { waiting.shift()?.({ rev: String(++rev) }); await quiet(); };
}
test('Undo waits for a late app: a redraw meanwhile closes nothing, and the letter typed then is kept', async (t) => {
  const me = await own(t), { editor } = me;
  editor.draftStore = undefined;
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.open('p1');
  const box = me.box(), answer = late(editor);
  me.undo();
  editor.refreshValues();
  await quiet();
  assert.ok(doc.activeElement === box && box.isConnected, 'the text is still the author’s');
  await me.type('Z');
  await answer();
  assert.equal(texts(editor)[1], 'Another paragraph');
  assert.equal(me.box().value, 'Another paragraphZ');
  assert.doesNotMatch(said(editor), /omebody else/, 'it was the author’s own Undo');
});

test('Enter while a late app answers another step: the words go by themselves after it, and what is typed on is told of',
  async (t) => {
    const me = await own(t), { editor } = me;
    editor.draftStore = undefined;
    await me.open('p1');
    await me.type('!');
    const answer = late(editor);
    change(editor, 'h1', 'Other');
    await me.key('Escape');
    assert.match(said(editor), /not saved: a save is still in progress/);
    await answer();
    await answer();
    assert.deepEqual(texts(editor), ['Other', 'Another paragraph!']);
    assert.doesNotMatch(said(editor), /not saved/);
    await me.key('q');
    assert.match(said(editor), /“q” was not written/);
  });

test('the author’s own Undo takes the open text away: nobody else is blamed', async (t) => {
  const me = await own(t), { editor } = me;
  await me.open('h1');
  await me.key('Enter');
  await me.type('New');
  await me.key('Escape');
  await me.open(editor.section.blocks[1].id);
  me.undo();
  await quiet();
  assert.deepEqual(texts(editor), ['Draft', 'Another paragraph']);
  assert.doesNotMatch(said(editor), /omebody else/);
});

for (const [where, way] of Object.entries(WAYS)) for (const words of ['New', '']) {
  test(`${where}: a new paragraph${words ? '' : ' without words'} goes on when the one above it is deleted`, async (t) => {
    const me = await way(t), { editor } = me;
    await me.open('p1');
    await me.key('Enter');
    await me.type(words);
    if (words) me.box().setSelectionRange(1, 2);
    assert.ok(editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
    await quiet();
    const box = me.box();
    assert.ok(box.matches(TEXT) && 'draft' in box.dataset, 'the author is still in it');
    if (words) assert.deepEqual([box.value, box.selectionStart, box.selectionEnd], ['New', 1, 2]);
    await me.type('X');
    await me.key('Enter');
    await me.type('Y');
    await me.key('Escape');
    assert.deepEqual(texts(editor), ['Draft', ...words ? ['NX', 'Yw'] : ['X', 'Y']], 'and Enter goes on as before');
    assert.doesNotMatch(said(editor), /Dropped/);
  });
}

test('the one above a new paragraph is deleted while a letter is composed in it: the letter is kept',
  async (t) => {
    const me = await own(t), { editor } = me;
    await me.open('p1');
    await me.key('Enter');
    await me.type('N');
    const box = me.box(), event = (/** @type {string} */ type) =>
      box.dispatchEvent(new view.Event(type, { bubbles: true }));
    event('compositionstart');
    assert.ok(editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
    box.setRangeText('é', 1, 1, 'end');
    event('input');
    event('compositionend');
    box.blur();
    await later();
    await quiet();
    assert.deepEqual(texts(editor), ['Draft', 'Né']);
  });

test('the first text is deleted, and nothing stands above the new paragraph: the author is told', async (t) => {
  const me = await own(t), { editor } = me;
  await me.open('h1');
  await me.key('Enter');
  await me.type('New');
  assert.ok(editor.apply({ op: 'remove-block', id: 'h1' }, 'Deleted'));
  await quiet();
  assert.match(said(editor), /not saved: the block was removed\. Dropped: New/);
});

for (const [where, way] of Object.entries(WAYS)) for (const how of ['the bar', 'the key']) {
  test(`${where}: a refused text is open above, and Undo by ${how} takes back what the author does further down`,
    async (t) => {
      const me = await way(t), { editor } = me;
      await me.open('h1');
      await me.type(' mine');
      change(editor, 'h1', 'Theirs');
      await quiet();
      await me.open('p1');
      await quiet();
      const [above] = editor.querySelectorAll(TEXT);
      assert.equal(above.value, 'Draft mine', 'refused, it is open still');
      if (how === 'the bar') {
        await me.type('!');
        me.undo();
      } else {
        change(editor, 'p1', 'Another paragraph here');
        await quiet();
        await me.key('z', { metaKey: true });
      }
      await quiet();
      assert.deepEqual(texts(editor), ['Theirs', 'Another paragraph']);
      assert.equal(above.isConnected || [...editor.querySelectorAll(TEXT)].some(({ value }) => value === 'Draft mine'),
        true, 'the refused words are there still');
      await me.type('?');
      assert.equal(me.box().value, 'Another paragraph?', 'and the author writes on where they were');
    });
}

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: one click from a refused text to another and back: each has its own words, and the author is in it`,
    async (t) => {
      const me = await way(t), { editor } = me, hand = mouse(view, quiet);
      const words = (/** @type {string} */ id) => {
        const block = editor.querySelector(`[data-block-id="${id}"]`);
        return block.querySelector('textarea') ?? block.firstElementChild;
      };
      await hand.click(words('h1'));
      await me.type(' mine');
      change(editor, 'h1', 'Theirs');
      await quiet();
      await hand.click(words('p1'));
      await me.type('!');
      assert.ok(doc.activeElement === words('p1') && words('p1').value.includes('!'));
      assert.match(said(editor), /not saved: somebody else changed this text/);
      me.undo();
      await quiet();
      assert.ok(doc.activeElement === words('p1'));
      assert.deepEqual([words('p1').value, words('h1').value], ['Another paragraph', 'Draft mine']);
      words('h1').focus();
      await me.type('?');
      await me.key('Escape');
      assert.deepEqual(texts(editor), ['Draft mine?', 'Another paragraph']);
    });
}

test('stored line ends of another kind are no words of the author’s', async (t) => {
  const me = await own(t), { editor } = me;
  change(editor, 'p1', 'One\r\ntwo');
  await me.settle();
  await me.open('p1');
  assert.equal(me.box().value, 'One\ntwo');
  change(editor, 'p1', 'One\r\ntwo and three');
  await quiet();
  assert.equal(me.box().value, 'One\ntwo and three');
  assert.match(said(editor), /Their words are here now/);
  await me.key('Escape');
  assert.equal(texts(editor)[1], 'One\r\ntwo and three', 'nothing was written, so nothing is stored');
  assert.ok(!editor.querySelector(TEXT));
});
