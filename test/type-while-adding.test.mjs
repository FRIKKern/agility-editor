// An app takes time to answer each step (`accept`). An author chooses Heading, Paragraph or Quote in + Block and types
// at once: every letter stands in the new block when the app has said yes, in order, and on a no the bar names them.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mount } from '../src/chrome/palette-mount.js';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';

const { document: doc } = view;
/** A page of boxes, where writing doesn't go on below a heading. */
const boxes = () => initialPage().sections[0];

/** The page as + Block leaves it, before the app has answered. @param {any} t @param {string} kind
 * @param {{ page?: any, select?: string, core?: boolean, accept?: any }} [how] `core`: contract 0.2 */
async function add(t, kind, { page = boxes(), select = 'p1', core = false, accept } = {}) {
  const me = await slow(t), nav = doc.createElement('nav'), { editor } = me;
  if (core) editor.contract = '0.2';
  if (page) editor.section = page;
  if (core) editor.rev = '1';
  if (accept) editor.accept = accept;
  if (select) editor.focusBlock(select);
  doc.body.prepend(nav);
  const palette = mount({ doc, editor, nav });
  const choose = (/** @type {string} */ what) => {
    palette.open();
    const button = palette.panel.querySelector(`[data-template-id=${what}] [data-slot=button]`);
    button.focus();
    button.click();
  };
  choose(kind);
  return { ...me, palette, choose, type: async (/** @type {string} */ words) => {
    for (const letter of words) await me.press(letter);
  },
  /** What an eye meets in the bar. */
  seen: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
    .filter((each) => !each.closest('[hidden]')).map((each) => each.textContent.trim()).filter(Boolean).join(' | '),
  /** The words of the new block. */
  words(what = kind) {
    const block = editor.section.blocks.find((/** @type {any} */ each) => each.id === `${what}-block-1`);
    return block?.heading ?? block?.quote ?? block?.text;
  },
  /** The author is done, and every answer has come. */
  async done() {
    await me.all();
    await me.key('Escape');
    await me.all();
  } };
}

for (const kind of ['heading', 'paragraph', 'quote']) {
  test(`${kind}: letters typed across the yes stand in the new block, and Undo takes them back, then it`, async (t) => {
    const me = await add(t, kind), before = me.editor.section;
    deepEqual([me.waiting(), me.words()], [1, undefined], 'the app is asked, and the block isn’t there yet');
    await me.type('Op');
    await me.answer();
    deepEqual(me.caret(), [`${kind}-block-1`, 'Op', 2, 2]);
    await me.type('en');
    await me.done();
    equal(me.words(), 'Open');
    me.undo();
    await me.all();
    ok(me.words() && me.words() !== 'Open');
    me.undo();
    await me.all();
    deepEqual(me.editor.section, before);
  });

  test(`${kind}: with nothing typed before the yes, its sample words are marked for the first letter`, async (t) => {
    const me = await add(t, kind);
    await me.all();
    const [id, value, from, to] = me.caret();
    deepEqual([id, from, to], [`${kind}-block-1`, 0, value.length]);
    await me.type('Open');
    await me.done();
    equal(me.words(), 'Open');
  });

  test(`${kind}: on a no the page is as it was, and the bar names the words`, async (t) => {
    const me = await add(t, kind), before = me.editor.section;
    await me.type('Open');
    me.fail('500');
    await me.all();
    deepEqual(me.editor.section, before);
    match(me.seen(), /Could not add .*No room/);
    match(me.seen(), /Not written: “Open”/);
    deepEqual([me.box() === me.palette.trigger, me.boxes()], [true, []]);
  });
}

// Repair 1
test('the app says yes and puts in another page with the same id: nothing is written in that', async (t) => {
  const me = await add(t, 'heading');
  await me.type('Open');
  me.editor.addEventListener('bp-agility:ops', () => {
    const page = me.editor.section;
    page.blocks.find((/** @type {any} */ each) => each.type === 'heading').heading = 'Elsewhere';
    me.editor.section = page;
  }, { once: true });
  await me.done();
  equal(me.words(), 'Elsewhere');
  match(me.seen(), /Not written: “Open”/);
});

// Repair 2
test('Undo while the app decides is about the new block: on a no the step before it stays', async (t) => {
  const me = await add(t, 'heading');
  await me.type('First');
  await me.done();
  me.editor.focusBlock('p1');
  me.choose('quote');
  await me.type('Second');
  me.undo();
  me.fail('500');
  me.editor.addEventListener('bp-agility:error', () => me.fail(''), { once: true });
  await me.all();
  deepEqual([me.words(), me.words('quote')], ['First', undefined]);
  match(me.seen(), /Not written: “Second”/);
});

// Repair 3
for (const answered of [false, true]) {
  test(`focus falls away${answered ? ', and the yes comes' : ''}: the next letters are in the text`, async (t) => {
    const me = await add(t, 'heading');
    await me.type('Op');
    me.box().blur();
    await Promise.resolve();
    if (answered) await me.answer();
    await me.type('en');
    await me.done();
    equal(me.words(), 'Open');
  });
}

// Repair 4, and which keys write
for (const [what, key, how, lost] of /** @type {[string, string, any, boolean][]} */ ([
  ['a letter', 'e', {}, true],
  ['AltGr and a letter', '€', { ctrlKey: true, altKey: true, modifierAltGraph: true }, true],
  ['Ctrl+Alt and a letter', 'p', { ctrlKey: true, altKey: true }, false],
  ['Alt and a dead key', 'Dead', { altKey: true }, false],
  ['a letter the app takes', 'x', { taken: true }, false],
])) {
  test(`${what} while the editor is out of the page: ${lost ? 'the bar says that it' : 'nothing says that a letter'
  } was not written`, async (t) => {
    const me = await add(t, 'heading'), home = me.editor.parentElement;
    await me.type('Op');
    me.editor.remove();
    if (how.taken) view.addEventListener('keydown', (ev) => ev.preventDefault(), { once: true });
    await me.press(key, how);
    home.append(me.editor);
    await me.type('n');
    await later();
    if (key === 'e') match(me.seen(), /A letter was not written/, 'at once');
    await me.all();
    deepEqual([me.box().value, /not written/i.test(me.seen())], ['Opn', lost]);
    await me.done();
    equal(me.words(), 'Opn');
  });
}

// Repair 5
test('Undo while the app decides takes the words back, and the caret is in the new block', async (t) => {
  const me = await add(t, 'heading');
  await me.type('Open');
  me.undo();
  await me.all();
  deepEqual(me.caret(), ['heading-block-1', 'Write a heading', 0, 15]);
  me.redo();
  await me.all();
  equal(me.words(), 'Open');
});

test('letters after an Undo that waits are kept, and the bar says that the Undo is off', async (t) => {
  const me = await add(t, 'heading');
  await me.type('Op');
  me.undo();
  await me.type('en');
  match(me.seen(), /Cancelled 1 queued Undo request/);
  await me.done();
  equal(me.words(), 'Open');
});

// Repair 6
test('Enter in a heading that waits: what follows is a paragraph, or is named where none can follow', async (t) => {
  for (const page of [null, boxes()]) {
    const me = await add(t, 'heading', { page });
    await me.type('Open');
    await me.key('Enter');
    await me.type('More');
    await me.done();
    equal(me.words(), 'Open');
    if (page) match(me.seen(), /Not written: “More”/);
    else deepEqual(me.texts(), ['Draft', 'Another paragraph', 'Open', 'More']);
  }
});

test('an Undo waits and the app sends a new version: the bar says that both went', async (t) => {
  for (const words of ['Open', '']) {
    const me = await add(t, 'heading', { core: true });
    await me.type(words);
    me.undo();
    match(me.seen(), /Undo after saving/);
    me.editor.rev = '9';
    await later();
    match(me.seen(), /Save failed\. Cancelled 1 queued Undo request\./);
    if (words) match(me.seen(), /Not written: “Open”/);
  }
});

test('a press on the blank canvas between two letters', async (t) => {
  const me = await add(t, 'heading');
  await me.type('Op');
  me.canvas.dispatchEvent(Object.assign(new view.MouseEvent('pointerdown', { bubbles: true, cancelable: true }),
    { isPrimary: true, pointerType: 'mouse' }));
  me.canvas.focus();
  await me.type('en');
  await me.done();
  equal(me.words(), 'Open');
});

test('the focus goes to + Block: the bar says that a letter there was not written, and the text opens on a yes',
  async (t) => {
    const me = await add(t, 'heading');
    await me.type('Op');
    me.palette.trigger.focus();
    await me.type('x');
    await later();
    match(me.seen(), /A letter was not written/);
    await me.all();
    deepEqual(me.caret(), ['heading-block-1', 'Op', 2, 2]);
    match(me.seen(), /A letter was not written/);
  });

test('the yes comes while the editor is out of the page: what is typed after that is named, not kept', async (t) => {
  const me = await add(t, 'heading'), home = me.editor.parentElement;
  await me.type('Op');
  me.editor.remove();
  await me.all();
  home.append(me.editor);
  equal(me.words(), 'Op');
  doesNotMatch(me.seen(), /not written/i);
  await me.type('en');
  await later();
  equal(me.words(), 'Op');
  match(me.seen(), /A letter was not written/);
});

test('another page is put in while the app decides: it is left alone, and the bar names the words', async (t) => {
  const me = await add(t, 'heading'), page = boxes();
  page.blocks[1].text = 'New page';
  await me.type('Open');
  me.editor.section = page;
  await me.all();
  deepEqual(me.texts(), ['Draft', 'New page']);
  match(me.seen(), /Not written: “Open”/);
});

test('a field the author goes to has its own letters, and keeps the focus when the yes comes', async (t) => {
  for (const back of [true, false]) {
    const me = await add(t, 'heading'), line = me.box(), field = doc.createElement('input');
    doc.body.append(field);
    await me.type('Op');
    field.focus();
    await me.type('x');
    if (back) { line.focus(); await me.type('en'); }
    await me.all();
    equal(me.box() === field, !back);
    await me.done();
    equal(me.words(), back ? 'Open' : 'Op');
  }
});

for (const well of [true, false]) {
  test(`a letter is composed as the ${well ? 'yes' : 'no'} comes: it is finished first`, async (t) => {
    const me = await add(t, 'heading');
    await me.type('Caf');
    const box = me.box();
    me.event('compositionstart');
    box.setRangeText('´', 3, 3, 'end');
    me.event('input');
    if (!well) me.fail('500');
    await me.answer();
    ok(box.isConnected && me.box() === box);
    box.setRangeText('é', 3, 4, 'end');
    me.event('input');
    me.event('compositionend');
    await later(30);
    if (!well) { match(me.seen(), /Not written: “Café”/); return; }
    await me.done();
    equal(me.words(), 'Café');
  });
}

test('Space and Backspace before the first letter stay in the text, and the palette stays shut', async (t) => {
  const me = await add(t, 'heading');
  for (const key of [' ', 'Backspace', 'Backspace', ...'Open']) await me.press(key);
  equal(me.palette.isOpen(), false);
  await me.done();
  equal(me.words(), 'Open');
});

test('an app that answers at once: the text of the new block opens, with no line before it', async (t) => {
  const me = await add(t, 'heading', { accept: () => ({ rev: '2' }) });
  await quiet();
  deepEqual([me.caret()[0], me.boxes()], ['heading-block-1', ['Write a heading']]);
  await me.type('Open');
  await me.done();
  equal(me.words(), 'Open');
});
