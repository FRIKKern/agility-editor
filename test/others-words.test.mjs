// Somebody else changes the very text the author has open: the author writes on where they are, hears it, and neither's
// words are lost or mixed without a word about it. On Agility's own page and in an app.
import assert from 'node:assert/strict';
import test from 'node:test';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { everyLetter } from '../test-support/every-letter.mjs';
import { atRandom, momentsWith } from '../test-support/every-letter-moments.mjs';
import { agility } from '../test-support/every-letter-page.mjs';
import { KINDS, pageOfTexts, TEXTS } from '../test-support/every-kind-of-text.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const doc = view.document;
/** @type {Record<string, string>} */
const FIELD = { title: 'heading', caption: 'caption', 'button words': 'label', heading: 'heading' };
const TEXT = '[data-slot=agility-text]';
const said = (/** @type {any} */ editor) =>
  [...editor.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' ');
const shown = (/** @type {any} */ editor, /** @type {string} */ id) =>
  editor.querySelector(`[data-block-id="${id}"]`).firstElementChild.textContent;
const blockOf = (/** @type {any} */ editor, /** @type {string} */ id) =>
  editor.section.blocks.find((/** @type {any} */ at) => at.id === id);
/** @param {any} editor @param {string} id @param {object} set */
async function others(editor, id, set) {
  assert.ok(editor.apply({ op: 'patch-block', id, set }, 'Changed'), 'the change is taken');
  await quiet();
}

for (const kind of KINDS) {
  const id = TEXTS[kind], field = FIELD[kind] ?? 'text';

  test(`${kind}: the author has written: their words stay, and take the place only when they finish twice`, async (t) => {
    const me = await own(t, [], pageOfTexts()), { editor } = me;
    await me.open(id);
    const box = me.box();
    box.setSelectionRange(0, 0);
    await me.type('Mine ');
    const { value } = box;
    await others(editor, id, { [field]: 'Theirs' });
    assert.ok(doc.activeElement === box && box.isConnected);
    assert.deepEqual([box.value, box.selectionStart, box.selectionEnd], [value, 5, 5]);
    assert.match(said(editor), /Somebody else changed this text\. Your own words are still here\./);
    await me.type('x');
    await me.key('Escape');
    assert.equal(blockOf(editor, id)[field], 'Theirs', 'nobody’s words are written over yet');
    assert.match(said(editor), /not saved: somebody else changed this text, and yours would take the place of theirs/);
    assert.ok(doc.activeElement === box && box.value.startsWith('Mine x'));
    await me.key('Escape');
    assert.ok(blockOf(editor, id)[field].startsWith('Mine x'));
    assert.equal(editor.querySelectorAll(TEXT).length, 0);
    me.undo();
    await quiet();
    assert.equal(blockOf(editor, id)[field], 'Theirs', 'and Undo has theirs');
  });

  test(`${kind}: the author has written nothing: the new words are there, and the author writes on in them`, async (t) => {
    const me = await own(t, [], pageOfTexts()), { editor } = me;
    await me.open(id);
    const box = me.box(), was = box.value;
    box.setSelectionRange(1, 1);
    await others(editor, id, { [field]: `${was} and more` });
    assert.ok(doc.activeElement === box && box.isConnected);
    assert.deepEqual([box.value, box.selectionStart, box.selectionEnd], [`${was} and more`, 1, 1]);
    assert.match(said(editor), /Somebody else changed this text\. Their words are here now\./);
    await me.key('Escape');
    assert.equal(editor.querySelectorAll(TEXT).length, 0);
    assert.equal(shown(editor, id).trim(), `${was} and more`, 'closed without a step, it shows the new words');
    await me.open(id);
    await me.type('!');
    await me.key('Escape');
    assert.equal(blockOf(editor, id)[field], `${was} and more!`);
  });
}

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: left with a press elsewhere, the text stays open until the author has been back in it`, async (t) => {
    const me = await way(t), { editor } = me;
    await me.open('h1');
    const box = me.box();
    await me.type(' mine');
    await others(editor, 'h1', { text: 'Theirs' });
    await me.open('p1');
    await me.type('!');
    // Another text is finished meanwhile, and the page is drawn again: that is no answer from the author.
    await me.key('Escape');
    await others(editor, 'p1', { text: 'More' });
    assert.equal(blockOf(editor, 'h1').text, 'Theirs');
    const [left] = [...editor.querySelectorAll(TEXT)];
    assert.equal(left.value, 'Draft mine');
    assert.match(left.title, /somebody else changed this text/);
    left.focus();
    left.blur();
    await quiet();
    assert.equal(blockOf(editor, 'h1').text, 'Draft mine');
    assert.ok(box);
  });

  test(`${where}: an emptied text gets back the words that are there now`, async (t) => {
    const me = await way(t), { editor } = me;
    await me.open('h1');
    me.box().value = '';
    me.box().dispatchEvent(new view.Event('input', { bubbles: true }));
    await others(editor, 'h1', { text: 'Theirs' });
    await me.key('Escape');
    assert.deepEqual([blockOf(editor, 'h1').text, shown(editor, 'h1')], ['Theirs', 'Theirs']);
  });
}

/** Another step from outside for test-support/every-letter.mjs. A text can be refused as it is left, and is open still,
 * so nobody goes away from the page here. The words of others move the author's, so where each stands isn't asked: the
 * tests above say where the caret and the words are. @param {any} me @param {boolean} once with one click
 * @returns {import('../test-support/every-letter.mjs').Page} */
function meeting(me, once) {
  const page = agility(me, { once }), { editor } = me;
  let n = 0;
  return { ...page, again: undefined, at: undefined, steps: [...page.steps ?? [], MEET], happens: { ...page.happens, [MEET]: async () => {
    const at = doc.activeElement?.closest('[data-block-id]')?.getAttribute('data-block-id');
    const block = editor.section.blocks.find((/** @type {any} */ { id }) => id === at);
    // What they write goes after what is there: then no letter of the author's is taken away by it.
    if (block?.type === 'paragraph') await others(editor, at, { text: `${block.text ?? ''} other ${++n}` });
  } } };
}
const MEET = 'somebody else writes in the open text';
for (const [where, way] of Object.entries(WAYS)) for (const once of [false, true]) {
  const click = once ? ', with one click' : '';
  for (const [name, steps] of Object.entries(momentsWith(MEET))) {
    test(`${where}: ${name}${click}: every letter is accounted for`, async (t) => {
      assert.ok(await everyLetter(meeting(await way(t), once), steps));
    });
  }
  test(`${where}: ${MEET}${click}: every letter is accounted for in work at random`, async (t) => {
    const page = { texts: 3, marks: true, happens: [MEET, 'the page is drawn again', 'a save is answered'] };
    for (let seed = 1; seed <= 10; seed++) {
      await t.test(`seed ${seed}`, async (t) => {
        assert.ok(await everyLetter(meeting(await way(t), once), atRandom(seed, 40, page)) >= 0);
      });
    }
  });
}

test('what the author had marked: another’s new words never go with the next letter', async (t) => {
  const me = await own(t), { editor } = me;
  await me.open('p1');
  me.box().setSelectionRange(0, 17);
  await others(editor, 'p1', { text: 'Another long paragraph' });
  await me.type('!');
  await me.key('Escape');
  assert.equal(blockOf(editor, 'p1').text, 'Another long paragraph!');
  await me.open('p1');
  me.box().setSelectionRange(8, 12);
  await others(editor, 'p1', { text: 'See: Another long paragraph!' });
  await me.type('short');
  await me.key('Escape');
  assert.equal(blockOf(editor, 'p1').text, 'See: Another short paragraph!');
});

test('a heading gets another level under the author: it stays open, and has the new level once it is left', async (t) => {
  for (const words of ['', '!']) {
    const me = await own(t, [], pageOfTexts()), { editor } = me;
    await me.open('h2');
    const box = me.box();
    await others(editor, 'h2', { level: 3 });
    assert.ok(doc.activeElement === box && box.isConnected);
    await me.type(words);
    await me.key('Escape');
    const { firstElementChild: drawn } = editor.querySelector('[data-block-id="h2"]');
    assert.deepEqual([drawn.localName, drawn.textContent], ['h3', `A part${words}`]);
    assert.ok(doc.activeElement === editor.querySelector('[data-block-id="h2"]'), 'the focus is on the block');
  }
});

test('the text can’t be written here any more: the author is told, and their words stay in it', async (t) => {
  const formatted = portableParagraph([{ text: 'Their' }, { text: 's' }]);
  formatted.blocks[0].content = [['Their'], ['s', { type: 'code' }]].map(([text, ...marks]) =>
    ({ type: 'text', text, marks }));
  for (const words of ['', ' mine']) {
    const me = await own(t), { editor } = me;
    await me.open('p1');
    await me.type(words);
    // `paragraph-content` takes only what can be written here, so the block is put in anew.
    assert.ok(editor.apply([{ op: 'remove-block', id: 'p1' }, { op: 'insert-after', afterId: 'h1',
      block: { id: 'p1', type: 'paragraph', content: formatted } }], 'Changed'));
    await quiet();
    assert.deepEqual(blockOf(editor, 'p1').content, formatted, 'theirs are on the page');
    if (words) {
      assert.equal(editor.querySelector(TEXT).value, 'Another paragraph mine');
      assert.ok(doc.activeElement === editor.querySelector(TEXT));
      assert.match(said(editor), /not saved: this text can’t be written in here any more/);
    } else {
      assert.ok(!editor.querySelector(TEXT));
      assert.match(said(editor), /Somebody else changed this text, and it can’t be written in here now\./);
      await me.key('q');
      assert.match(said(editor), /“q” was not written/, 'nor does the next letter go nowhere in silence');
    }
  }
});

test('somebody else makes the open text italic: every letter of both is there, and the author is told', async (t) => {
  const theirs = portableParagraph([{ text: 'Their', italic: false }, { text: 's', italic: true }]);
  const textIn = (/** @type {any} */ { text, content }) => text
    ?? content.blocks[0].content.map((/** @type {any} */ each) => each.text).join('');
  for (const words of ['', ' mine']) {
    const me = await own(t), { editor } = me;
    await me.open('p1');
    await me.type(words);
    assert.ok(editor.apply({ op: 'paragraph-content', id: 'p1', set: { content: theirs } }, 'Changed'));
    await quiet();
    assert.deepEqual(blockOf(editor, 'p1').content, theirs, 'theirs are on the page');
    assert.equal(editor.querySelector(TEXT).value, words ? 'Another paragraph mine' : 'Theirs');
    assert.match(said(editor), /Somebody else changed this text/);
    await me.key('Escape');
    assert.deepEqual(blockOf(editor, 'p1').content, theirs, 'nothing takes their place the first time');
    if (!words) continue;
    assert.equal(editor.querySelector(TEXT).value, 'Another paragraph mine');
    await me.key('Escape');
    assert.equal(textIn(blockOf(editor, 'p1')), 'Another paragraph mine');
    editor.undo();
    await quiet();
    assert.deepEqual(blockOf(editor, 'p1').content, theirs, 'Undo has theirs');
  }
});

test('the open text is deleted by somebody else: never without a word', async (t) => {
  for (const words of ['', ' mine']) {
    const me = await own(t), { editor } = me;
    await me.open('p1');
    await me.type(words);
    assert.ok(editor.apply({ op: 'remove-block', id: 'p1' }, 'Deleted'));
    await quiet();
    assert.match(said(editor), words ? /not saved: the block was removed\. Dropped: Another paragraph mine/
      : /Somebody else deleted this text\./);
  }
});
