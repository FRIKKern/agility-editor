// Enter in a picture's caption or a button's words goes on in a new paragraph below, as from a heading. Where no
// paragraph can follow, the block stays chosen, and the letters that come then are said not to be written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const UNDO = { metaKey: true }, REDO = { metaKey: true, shiftKey: true };
/** The start page, changed by `change`. @param {(section: any) => void} [change] */
const page = (change) => {
  const section = startPage();
  change?.(section);
  return { section };
};
/** Every block's words, in order. @param {any} section @returns {string[]} */
const words = (section) => section.blocks.map((/** @type {any} */ at) =>
  at.heading ?? at.caption ?? at.label ?? at.text);
const START = words(startPage());
const note = (/** @type {any} */ me) =>
  me.editor.querySelector('[data-slot=agility-key-note]').textContent;

for (const [name, id, i] of /** @type {[string, string, number][]} */ ([['a caption', 'img', 2],
  ['a button', 'a1', 3]])) {
  const after = (/** @type {string[]} */ ...more) => [...START.slice(0, i + 1), ...more, ...START.slice(i + 1)];

  test(`${name}: Enter goes on below, one Undo for each, and Undo leaves the author there`, async (t) => {
    const me = await own(t, [], page()), before = me.editor.section;
    await me.open(id);
    assert.match(me.box().getAttribute('aria-description'), /^Enter saves and goes on below\. Esc saves\.$/);
    await me.type(' new');
    await me.key('Enter');
    assert.deepEqual(me.caret(), [id, '', 0, 0]);
    assert.equal(me.box().getAttribute('aria-label'), 'New paragraph text');
    await me.type('One.');
    await me.key('Enter');
    await me.type('Two.');
    await me.key('Escape');
    const all = after('One.', 'Two.');
    all[i] += ' new';
    assert.deepEqual(words(me.editor.section), all);
    await me.settle();
    assert.deepEqual(me.stored(), me.editor.section);
    await me.key('z', UNDO);
    await me.open(me.editor.section.blocks[i + 1].id);
    await me.key('z', UNDO);
    assert.deepEqual(words(me.editor.section), all.toSpliced(i + 1, 2));
    assert.deepEqual(me.caret(), [id, '', 0, 0], 'in a new paragraph below');
    await me.key('z', REDO);
    assert.deepEqual(words(me.editor.section), all.toSpliced(i + 2, 1));
    await me.key('z', UNDO);
    await me.type('Else.');
    await me.key('Escape');
    assert.deepEqual(words(me.editor.section), all.toSpliced(i + 1, 2, 'Else.'));
    me.undo();
    me.undo();
    await quiet();
    assert.deepEqual(me.editor.section, before);
  });

  test(`${name}: nothing is stored when nothing is written, and Backspace goes back`, async (t) => {
    const me = await own(t, [], page()), before = me.editor.section;
    for (const leave of ['Escape', 'blur']) {
      await me.open(id);
      await me.key('Enter');
      if (leave === 'blur') me.box().blur(); else await me.key(leave);
      await quiet();
      assert.ok(!me.editor.querySelector('textarea'));
      assert.deepEqual(me.editor.section, before);
      assert.equal(me.waiting(), 0);
    }
    await me.open(id);
    await me.key('Enter');
    await me.key('Backspace');
    assert.deepEqual(me.caret(), [id, START[i], START[i].length, START[i].length]);
    await me.type('!');
    await me.key('Escape');
    assert.deepEqual(words(me.editor.section), START.with(i, `${START[i]}!`));
  });

  test(`${name}: an empty paragraph below is used`, async (t) => {
    const me = await own(t, [], page((section) => {
      section.blocks.splice(i + 1, 0, { type: 'paragraph', id: 'p2', text: '' });
    }));
    await me.open(id);
    await me.key('Enter');
    assert.deepEqual(me.caret(), ['p2', '', 0, 0]);
  });

  test(`${name}: Escape and Cmd+Enter only save`, async (t) => {
    for (const [key, props] of /** @type {const} */ ([['Escape', {}], ['Enter', UNDO]])) {
      const me = await own(t, [], page());
      await me.open(id);
      await me.type('!');
      await me.key(key, props);
      assert.deepEqual(me.caret(), [id]);
      assert.deepEqual(words(me.editor.section), START.with(i, `${START[i]}!`));
      const said = note(me);
      await me.key('Q');
      assert.equal(note(me), said, 'and nothing more is said');
    }
  });
}

test('a picture without a caption: Enter goes on below, and the picture still has none', async (t) => {
  const me = await own(t, [], page((section) => { delete section.blocks[2].caption; }));
  await me.open('img');
  await me.key('Enter');
  assert.deepEqual(me.caret(), ['img', '', 0, 0]);
  await me.type('Below.');
  await me.key('Escape');
  assert.deepEqual([me.editor.section.blocks[2].caption, me.editor.section.blocks[3].text], [undefined, 'Below.']);
});

/** Where no paragraph can follow. @type {Record<string, (section: any) => void>} */
const NOWHERE = {
  'no article': (section) => { section.layout.article = false; },
  'a box across the column': (section) => {
    section.blocks.push({ type: 'divider', id: 'd1' });
    section.layout.frames.wide.places.d1 = { area: [1, 2, 2, 12] };
  },
};
for (const [what, change] of Object.entries(NOWHERE)) for (const id of ['h1', 'img', 'a1']) {
  if (id === 'h1' && what !== 'no article') continue;
  test(`${what}: Enter in ${id} saves, and the letters after it are said not to be written`, async (t) => {
    const me = await own(t, [], page(change));
    await me.open(id);
    await me.type('!');
    await me.key('Enter');
    const saved = me.editor.section;
    assert.deepEqual(me.caret(), [id]);
    assert.doesNotMatch(note(me), /was not written/);
    await me.key('Shift');
    for (const [letter, all] of ['Q', 'QÅ'].map((all) => [all.at(-1), all])) {
      await me.key(letter);
      assert.equal(note(me),
        `“${all}” was not written: no text is open. Choose a text and press Enter to write.`);
    }
    // On many keyboards AltGr is on the way to @.
    for (const key of ['AltGraph', 'CapsLock']) await me.key(key);
    await me.key('@');
    assert.match(note(me), /^“QÅ@” was not written/);
    await me.key(' ');
    assert.match(note(me), /^“QÅ@” was not written/);
    const lifted = () => me.editor.querySelectorAll('[aria-grabbed=true]').length;
    assert.equal(lifted(), 0, 'and the block is not picked up');
    await me.key('Dead');
    assert.match(note(me), /^“QÅ@ …” was not written/);
    await me.key('v', { metaKey: true });
    me.box().dispatchEvent(Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
      { clipboardData: { files: [], types: ['text/plain'], getData: () => 'Two words' } }));
    assert.match(note(me), /^“QÅ@ Two words” was not written/);
    assert.deepEqual(me.editor.section, saved);
    await me.key('Enter');
    assert.equal(me.box().localName, 'textarea');
    assert.match(note(me), /was not written: no text was open\.$/, 'the author can’t have read it yet');
    await me.key('Escape');
    const said = note(me);
    await me.key('Q');
    assert.equal(note(me), said, 'after Escape as before');
    // Who works by keys saves with Enter, and picks the block up with Space.
    await me.key('Enter');
    await me.key('Enter');
    await me.key(' ');
    assert.equal(lifted(), 1, 'Space right after Enter picks it up');
    assert.match(note(me), /^Lifted /);
    await me.key('Escape');
  });
}

test('on a page that is no article, a command is no letter, and another key ends it', async (t) => {
  for (const key of ['ArrowUp', 'Tab']) {
    const me = await own(t, [], page(NOWHERE['no article']));
    await me.open('img');
    await me.key('Enter');
    await me.key('b', { metaKey: true });
    assert.doesNotMatch(note(me), /was not written/);
    await me.key(key);
    await me.key('Q');
    assert.doesNotMatch(note(me), /was not written/);
    await me.key(' ');
    assert.ok(me.editor.querySelector('[aria-grabbed=true]'), 'and Space picks a block up again');
    await me.key('Escape');
  }
});

test('an Undo that can’t tell where the author was leaves no text open, and the next letter is named', async (t) => {
  for (const how of ['key', 'bar']) {
    const me = await own(t, [], page()), before = me.editor.section;
    await me.open('img');
    await me.key('Enter');
    await me.type('One.');
    // They leave it by going to another block, so the step belongs to that one.
    me.editor.focusBlock('h1');
    await quiet();
    await me.open(me.editor.section.blocks[3].id);
    if (how === 'key') await me.key('z', UNDO); else me.undo();
    await quiet();
    assert.deepEqual(me.editor.section, before);
    assert.equal(me.editor.querySelector('textarea'), null);
    await me.key('Q');
    assert.match(note(me), /^“Q” was not written: no text is open\./);
  }
});

// Space right after Enter picks the block up. When it was the first of the author's words, the letter after it puts the
// block down where it was, and that letter and all that follow are said not to be written.
test('on a page that is no article, a word with its space first is said not to be written', async (t) => {
  const me = await own(t, [], page(NOWHERE['no article']));
  const lifted = () => me.editor.querySelectorAll('[aria-grabbed=true]').length;
  await me.open('img');
  await me.type('!');
  await me.key('Enter');
  const saved = me.editor.section;
  await me.key(' ');
  assert.equal(lifted(), 1);
  for (const all of ['w', 'wo', 'wor', 'word']) {
    await me.key(all.at(-1));
    assert.equal(lifted(), 0);
    assert.equal(note(me), `“${all}” was not written: no text is open. Choose a text and press Enter to write.`);
  }
  await me.key(' ');
  assert.match(note(me), /^“word” was not written/);
  assert.equal(lifted(), 0);
  assert.deepEqual(me.editor.section, saved);
  // Space also puts it down again, and who writes then is told the same.
  await me.key('Enter');
  await me.key('Enter');
  await me.key(' ');
  await me.key(' ');
  assert.equal(lifted(), 0);
  await me.key('w');
  assert.match(note(me), /^“w” was not written/);
  // An arrow moves it: that is no writing.
  await me.key('Enter');
  await me.key('Enter');
  await me.key(' ');
  await me.key('ArrowDown');
  await me.key('w');
  assert.doesNotMatch(note(me), /was not written/);
});
