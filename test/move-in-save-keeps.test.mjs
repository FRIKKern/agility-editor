// A move waits for the app's answer (`accept`, contract 0.2), and a save ends first. Whatever becomes of the move, the
// author's words stay, an app's own box stays, and what is meant for one page never reaches the next.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sayWords } from '../src/element/key-note.js';
import { view } from '../test-support/held-saves.mjs';
import { old, otherPage, saving, WAYS, yes } from '../test-support/move-in-save.mjs';

const ANSWERS = ['yes', 'no'];

for (const how of ANSWERS) test(`a text that waits for its own answer keeps its words, on a ${how}`, async (t) => {
  const { app, editor, write, key, focused, asked, saved, answers, text } = await saving(t);
  await write('h1', '!');
  const box = focused();
  key('Escape');
  assert.deepEqual(asked.map(({ ops }) => ops[0].op), ['patch-block'], 'the words are sent');
  await saved();
  await answers(how);
  const open = editor.querySelector('[data-slot=agility-text]');
  assert.ok([open?.value, text('h1')].includes('Draft!'), 'they are in the box or in the page');
  assert.ok(app.unsaved);
});

/** From now on the app answers at once. Like Barkpark, it takes no step on an old revision.
 * @param {Awaited<ReturnType<typeof saving>>} page */
function strict({ db, editor, asked }) {
  editor.accept = async (/** @type {any[]} */ ops, /** @type {any} */ fence) => {
    asked.push({ ops, fence });
    const now = fence.ifRev === 'move' ? 'move' : db.page.rev;
    if (fence.ifRev !== now || (fence.ifFieldRev.title ?? now) !== now) throw new Error('Too old');
    return yes('words');
  };
}

for (const how of ANSWERS) for (const left of [false, true]) {
  test(`words written while the move waits go in after a ${how}${left ? ', also when the author has gone' : ''}`,
    async (t) => {
      const page = await saving(t), { app, editor, move, write, key, focused, asked, saved, answers, flush, text } = page;
      await move('Space');
      await write('p1', '!');
      if (left) {
        const away = view.document.createElement('input');
        view.document.body.append(away);
        away.focus();
      }
      strict(page);
      await saved();
      await answers(how);
      await flush();
      if (!left) {
        assert.equal(focused().value, 'Edited!', 'the text is open, and has them');
        key('Escape');
        await flush();
      }
      assert.equal(text('p1'), 'Edited!');
      assert.ok(app.unsaved);
    });
}

for (const undo of [false, true]) {
  test(`what stands of words that weren’t written stays on a no${undo ? ', with Undo waiting too' : ''}`, async (t) => {
    const { app, canvas, move, saved, answers, flush, bar, alert } = await saving(t);
    await move('Space');
    if (undo) app.undo();
    await saved();
    sayWords(canvas, 'Not written: “abc”.');
    await flush();
    assert.match(bar(), /Not written: “abc”/);
    await answers('no');
    assert.match(bar(), /Not written: “abc”/);
    assert.match(alert(), /^Could not move Paragraph “Draft”/);
  });
}

for (const way of WAYS) for (const how of ANSWERS) {
  test(`${way}: an app’s own box with unsaved words stays on a ${how}, and the move is told of as lost`, async (t) => {
    const page = await saving(t), { app, editor, block, bar, move, saved, answers, places, flush, text } = page;
    await move(way);
    const box = block('p1').ownerDocument.createElement('textarea');
    box.setAttribute('data-agility-unsaved', 'true');
    box.value = 'My own words';
    block('p1').append(box);
    await saved();
    const kept = box.isConnected;
    await answers(how);
    assert.ok(kept, 'it stays when the save ends');
    assert.ok(box.isConnected, 'and when the app answers');
    assert.equal(box.value, 'My own words');
    assert.ok(app.unsaved);
    assert.match(bar(), /^Could not move Paragraph “Draft”\.$/);
    assert.deepEqual(places(), { page: old, seen: old, stored: old });
    box.remove();
    strict(page);
    assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Next' } }), 'the editor goes on');
    await flush();
    assert.equal(text('p1'), 'Next', 'by the revision that was saved');
  });
}

for (const when of ['before the save ends', 'after it']) for (const how of ANSWERS) for (const what of ['page', 'document']) {
  test(`another ${what} ${when} never gets the ${how} meant for the one before`, async (t) => {
    const { editor, move, saved, answers, events, heard, bar, places } = await saving(t);
    await move('Space');
    if (when === 'after it') await saved();
    if (what === 'page') editor.section = otherPage(); else editor.docId = 'other';
    const { page } = places(), words = JSON.stringify(editor.section);
    if (when !== 'after it') await saved();
    heard.length = 0;
    const { rev } = editor;
    await answers(how);
    assert.equal(JSON.stringify(editor.section), words);
    assert.equal(editor.rev, rev);
    assert.deepEqual(events, []);
    assert.deepEqual(heard, []);
    assert.equal(bar(), '');
  });
}

for (const when of ['in the same moment as', 'just after']) {
  test(`another page put in ${when} a no hears nothing of it`, async (t) => {
    const { editor, move, saved, answers, heard, bar } = await saving(t);
    await move('Space');
    await saved();
    heard.length = 0;
    const put = () => { editor.section = otherPage(); };
    // It isn't read out yet then.
    editor.addEventListener('bp-agility:error', when === 'just after' ? () => setImmediate(put) : put);
    await answers('no');
    assert.equal(editor.section.blocks[0].text, 'Replacement');
    assert.deepEqual(heard, []);
    assert.equal(bar(), '');
  });
}
