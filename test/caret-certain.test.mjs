// After Undo and Redo the caret goes into a text only when it is certain which text and which place. Else the focus is
// on the block. And no letter goes while an app takes its time to answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';

const { document } = view;
const UNDO = { metaKey: true }, REDO = { metaKey: true, shiftKey: true };
/** The start page, changed by `change`. @param {(section: any) => void} [change] */
const page = (change) => {
  const section = startPage();
  change?.(section);
  return { section };
};
const blockOf = (/** @type {any} */ el, /** @type {string} */ id) =>
  el.section.blocks.find((/** @type {any} */ block) => block.id === id);

for (const [where, way] of Object.entries(WAYS)) {
  test(`${where}: Undo of a new paragraph that ends as the one above goes to the end of that one`, async (t) => {
    const me = await way(t);
    await me.open('p1');
    await me.type('.');
    await me.key('Enter');
    await me.type('It is nice.');
    me.undo();
    await quiet();
    assert.deepEqual(me.caret(), ['p1', 'Another paragraph.', 18, 18]);
    await me.type(' More.');
    await me.key('Escape');
    assert.deepEqual(me.words(), ['Draft', 'Another paragraph. More.']);
  });

  test(`${where}: the same with two new paragraphs, and Redo and Undo after it`, async (t) => {
    const me = await way(t);
    await me.open('p1');
    await me.key('Enter');
    await me.type('First one.');
    await me.key('Enter');
    await me.type('Second one.');
    me.undo();
    await quiet();
    assert.deepEqual(me.caret().slice(1), ['First one.', 10, 10]);
    await me.key('z', REDO);
    assert.deepEqual(me.caret().slice(1), ['Second one.', 11, 11]);
    await me.key('z', UNDO);
    assert.deepEqual(me.caret().slice(1), ['First one.', 10, 10]);
  });

  for (const [keys, props] of /** @type {const} */ ([['Ctrl+Y', { ctrlKey: true }], ['Cmd+Shift+Z', REDO],
    ['Ctrl+Shift+Z', { ctrlKey: true, shiftKey: true }]])) {
    test(`${where}: ${keys} right after Undo brings the step again`, async (t) => {
      const me = await way(t);
      await me.open('p1');
      me.box().setSelectionRange(7, 7);
      await me.key('Enter');
      await me.key('z', { ctrlKey: true });
      assert.deepEqual(me.words(), ['Draft', 'Another paragraph']);
      await me.key(keys === 'Ctrl+Y' ? 'y' : 'z', props);
      assert.deepEqual(me.words(), ['Draft', 'Another', 'paragraph']);
    });
  }
}

/** What is changed, with the caret at the third letter of the paragraph, and then undone there.
 * @type {Record<string, (el: any) => void>} */
const ELSEWHERE = {
  'a picture’s alt text': (el) => el.apply({ op: 'patch-block', id: 'img', set: { alt: 'New' } }, 'Alt'),
  'a heading’s level': (el) => el.apply({ op: 'patch-block', id: 'h1', set: { level: 2 } }, 'Level'),
  'a button’s address': (el) => el.apply({ op: 'patch-block', id: 'a1', set: { href: '/x' } }, 'Address'),
  'a deleted picture': (el) => el.apply({ op: 'remove-block', id: 'img' }, 'Deleted'),
  'a deleted button': (el) => el.apply({ op: 'remove-block', id: 'a1' }, 'Deleted'),
};
for (const [what, change] of Object.entries(ELSEWHERE)) {
  test(`Undo of ${what} leaves the author in their own text`, async (t) => {
    const me = await own(t, [], page()), before = me.editor.section, { text } = blockOf(me.editor, 'p1');
    me.editor.focusBlock(what.includes('picture') ? 'img' : what.includes('button') ? 'a1' : 'h1');
    await quiet();
    change(me.editor);
    await quiet();
    await me.open('p1');
    me.box().setSelectionRange(3, 3);
    await me.key('z', UNDO);
    assert.deepEqual(me.editor.section, before);
    assert.deepEqual(me.caret(), ['p1', text, 3, 3]);
  });
}

for (const [name, id] of [['a picture without a caption', 'img'], ['a button', 'a1']]) {
  test(`Undo of a new paragraph below ${name} leaves the author in a new one, and its own words alone`, async (t) => {
    const me = await own(t, [], page((section) => { delete section.blocks.find((b) => b.id === 'img').caption; }));
    const before = me.editor.section;
    me.editor.focusBlock(id);
    await quiet();
    me.editor.apply({ op: 'insert-after', afterId: id, block: { type: 'paragraph', id: 'new', text: '' } }, 'Added');
    await quiet();
    await me.open('new');
    await me.key('z', UNDO);
    assert.deepEqual(me.editor.section, before);
    assert.deepEqual(me.caret(), [id, '', 0, 0]);
    await me.type('Hello');
    me.editor.focusBlock('p1');
    await quiet();
    const { blocks } = me.editor.section, at = blocks.findIndex((/** @type {any} */ block) => block.id === id);
    assert.equal(blocks[at + 1].text, 'Hello');
    assert.deepEqual(blocks.toSpliced(at + 1, 1), before.blocks);
  });
}

/** Steps that change no words, taken back in a new paragraph the author has not written in. */
const WORDLESS = { ...ELSEWHERE, 'a move': (/** @type {any} */ el) => {
  const [row, left, end, right] = el.section.layout.frames[el.frame].places.a1.area;
  el.apply({ op: 'place', frame: el.frame, id: 'a1', area: [row + 5, left, end + 5, right] }, 'Moved');
} };
for (const [what, change] of Object.entries(WORDLESS)) for (const below of ['p1', 'h2']) {
  test(`Undo of ${what} in a new, empty paragraph below ${below} leaves the author there`, async (t) => {
    const me = await own(t, [], page((section) => {
      const { places } = section.layout.frames.wide;
      section.blocks.push({ type: 'heading', id: 'h2', level: 2, heading: 'A part' });
      places.h2 = { area: [30, 5, 31, 21] };
      if (section.layout.frames.compact.places) section.layout.frames.compact.places.h2 = { area: [40, 1, 41, 9] };
    })), before = me.editor.section, count = before.blocks.length;
    change(me.editor);
    await quiet();
    await me.open(below);
    await me.key('Enter');
    assert.equal(me.box().value, '', 'a new paragraph');
    await me.key('z', UNDO);
    assert.deepEqual(me.editor.section, before);
    assert.deepEqual(me.caret(), [below, '', 0, 0]);
    await me.type('Here.');
    await me.key('Escape');
    const { blocks } = me.editor.section, at = blocks.findIndex((/** @type {any} */ { id }) => id === below);
    assert.deepEqual([blocks.length, blocks[at + 1].text], [count + 1, 'Here.']);
  });
}

test('a new paragraph below a heading, taken back from the bar, is open again without words', async (t) => {
  const me = await own(t, [], page((section) => {
    section.blocks.splice(1, 1);
    for (const { places } of Object.values(section.layout.frames)) if (places) delete places.p1;
  })), before = me.editor.section;
  await me.open('h1');
  await me.key('Enter');
  await me.type('It is nice.');
  me.undo();
  await quiet();
  assert.deepEqual(me.editor.section, before);
  assert.deepEqual(me.caret(), ['h1', '', 0, 0]);
  await me.type('More.');
  await me.key('Escape');
  assert.deepEqual([me.editor.section.blocks[0].heading, me.editor.section.blocks[1].text], ['Welcome', 'More.']);
});

test('a caption whose own words the step changed is opened, where they changed', async (t) => {
  const me = await own(t, [], page()), { caption } = blockOf(me.editor, 'img');
  await me.open('img');
  await me.type(' more');
  await me.key('Escape');
  await me.open('p1');
  await me.key('z', UNDO);
  assert.deepEqual(me.caret(), ['img', caption, caption.length, caption.length]);
});

/** An app that answers each step when it is told to. @param {import('node:test').TestContext} t */
async function late(t) {
  const el = /** @type {any} */ (document.createElement('bp-agility'));
  /** @type {((yes?: boolean) => void)[]} */ const answers = [];
  let rev = 1;
  el.accept = () => new Promise((done, no) => {
    answers.push((yes = true) => yes ? done({ rev: String(++rev) }) : no(new Error('No')));
  });
  document.body.replaceChildren(el);
  t.after(() => document.body.replaceChildren());
  el.section = startPage();
  await quiet();
  const at = () => /** @type {any} */ (document.activeElement);
  const key = async (/** @type {string} */ name, props = {}) => {
    at().dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props }));
    await quiet();
  };
  const type = async (/** @type {string} */ words) => {
    for (const letter of words) {
      const box = at();
      assert.ok(box.localName === 'textarea' && !box.readOnly, `“${letter}” goes into ${box.localName}, no text`);
      box.setRangeText(letter, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    }
  };
  const answer = async (yes = true) => {
    assert.ok(answers.length, 'an answer is waited for');
    answers.shift()?.(yes);
    await quiet();
  };
  const all = async () => { while (answers.length) await answer(); };
  const open = async (/** @type {string} */ id) => { el.focusBlock(id); await quiet(); await key('Enter'); };
  const text = () => blockOf(el, 'p1').text;
  const start = text();
  /** One step to take back, and the text open again. */
  const one = async () => {
    await open('p1');
    await type(' one');
    await key('Escape');
    await answer();
    await open('p1');
  };
  return { el, at, key, type, answer, all, open, text, start, one };
}

for (const how of ['key', 'undo()']) {
  test(`a late app, by ${how}: letters written while Undo waits are kept, and so are the next`, async (t) => {
    const me = await late(t);
    await me.one();
    if (how === 'key') await me.key('z', UNDO); else me.el.undo();
    await quiet();
    await me.type('XX');
    await me.answer();
    assert.equal(me.at().value, `${me.start}XX`);
    await me.type('Y');
    await me.all();
    await me.type('Z');
    await me.key('Escape');
    await me.all();
    assert.equal(me.text(), `${me.start}XXYZ`);
  });
}

test('a late app: letters written in a new paragraph while Undo waits are kept there', async (t) => {
  const me = await late(t);
  await me.one();
  await me.key('Enter');
  await me.key('z', UNDO);
  await me.type('New');
  await me.answer();
  await me.type('er');
  await me.key('Escape');
  await me.all();
  const { blocks } = me.el.section;
  assert.deepEqual([blocks[1].text, blocks[2].text], [me.start, 'Newer']);
});

test('a late app that refuses the Undo: letters written meanwhile are kept, and the caret too', async (t) => {
  const me = await late(t);
  await me.one();
  await me.key('z', UNDO);
  await me.type('X');
  await me.answer(false);
  await me.type('Y');
  await me.key('Escape');
  await me.all();
  assert.equal(me.text(), `${me.start} oneXY`);
});

test('a late app that refuses the words: the caret stays in them, and Esc sends them again', async (t) => {
  const me = await late(t);
  await me.open('p1');
  await me.type(' one');
  me.el.undo();
  await quiet();
  await me.answer(false);
  assert.equal(me.at().value, `${me.start} one`);
  await me.type('Q');
  await me.key('Escape');
  await me.answer();
  assert.equal(me.text(), `${me.start} oneQ`);
});

test('a late app: Redo with nothing to redo leaves the caret, and a later Undo opens no text', async (t) => {
  const me = await late(t);
  await me.open('h1');
  await me.type(' one');
  await me.key('Escape');
  await me.answer();
  me.el.undo();
  await me.answer();
  await me.open('p1');
  await me.type(' two');
  me.el.redo();
  await quiet();
  await me.answer();
  assert.deepEqual([me.text(), me.at().value], [`${me.start} two`, `${me.start} two`]);
  await me.type('!');
  await me.key('Escape');
  await me.answer();
  me.el.focusBlock('h1');
  await quiet();
  me.el.undo();
  await me.answer();
  assert.equal(me.at().localName, 'div', 'no text was open, and none is opened');
});
