// The answer to a press in the bar's place for words: it ends when it has come, so that what stands is seen again, it
// is read each time the author asks, and an editor that is taken down says nothing more.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { picturePage, replacedWords } from './picture-page.js';
import { putSaid, sayIn, saidPlace, stopSaid } from './said-place.js';
import { HISTORY_NOT_KEPT } from './standalone-history.js';
import { mountReset } from './standalone-reset.js';
import { createSaveState, ON_ITS_WAY } from './standalone-save-state.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {any} t */
function open(t) {
  const { window } = new JSDOM(`<main><p id="draft-error" role="status"></p>
    <ui-button id="retry-save"><button type="button" data-slot="button">Retry save</button></ui-button>
    <p id="reset-status" role="status"></p>
    <ui-button id="undo-reset"><button type="button" data-slot="button">Undo reset</button></ui-button>
    <ui-button id="reset"><button type="button" data-slot="button">Reset</button></ui-button>
    <ui-dialog id="reset-dialog"></ui-dialog><p id="reset-detail"></p>
    <bp-agility><div data-slot="agility-bar"><a>Undo</a></div></bp-agility></main>`);
  t.after(() => window.close());
  const { document: doc } = window, byId = id => doc.getElementById(id), editor = doc.querySelector('bp-agility');
  const state = createSaveState(editor, byId('retry-save'), byId('draft-error'));
  const page = { section: createM1Page(), fields: [] };
  const reset = mountReset(doc, { isBusy: () => false, isStart: () => true, current: () => page,
    reset: async () => undefined, restore: async () => undefined, focusEditor() {} });
  const aloud = doc.querySelector('[data-slot=agility-said-aloud]'), heard = [];
  new window.MutationObserver(records => records.forEach(({ addedNodes }) =>
    addedNodes.forEach(node => heard.push(node.textContent)))).observe(aloud, { childList: true });
  const seen = async () => {
    await pause(5);
    return ['draft-error', 'reset-status'].map(id => !byId(id).parentElement.hidden);
  };
  return { window, doc, byId, editor, state, reset, aloud, heard, seen };
}
/** The editor's own line for what the author just did. */
function keyNote(doc, editor) {
  const note = doc.createElement('p');
  ok(putSaid(editor, [note], 'answer'));
  return note;
}

for (const toFix of [{ text: 'The second paragraph is too long.', blocks: [] }, undefined]) {
  test(`after Retry save, an Undo that is not kept is seen, ${toFix ? 'with what to fix' : 'alone'}`, async t => {
    const { window, byId, state, reset, seen } = open(t);
    state.start('save');
    state.failed(new Error('No room.'), 'save');
    deepEqual(await seen(), [true, false]);
    byId('retry-save').dispatchEvent(new window.Event('action'));
    state.start('save');
    equal(byId('draft-error').textContent, 'Saving…');
    deepEqual(await seen(), [true, false], 'the answer is on its way');
    state.succeeded(toFix);
    reset.edited(HISTORY_NOT_KEPT.blocked);
    deepEqual(await seen(), [!!toFix, true]);
  });
}

for (const [kind, what] of [['reset', 'reset the page'], ['restore', 'undo the reset']]) {
  test(`could not ${what}: it is said, and the next thing the author does is answered`, async t => {
    const { doc, byId, editor, state, heard } = open(t), note = keyNote(doc, editor);
    const undo = byId('undo-reset'), words = `Could not ${what}. The page is unchanged. The disk is full.`;
    // Undo reset is offered from before, so it is there to be tried again.
    undo.hidden = false;
    state.start(/** @type {any} */ (kind));
    state.failed(new Error('The disk is full.'), /** @type {any} */ (kind));
    await pause(80);
    const shown = () => [...doc.querySelectorAll('[data-slot=agility-said-line] > :not([hidden]) > p')]
      .map(({ textContent }) => textContent).filter(Boolean);
    deepEqual([shown(), heard], [[words], [ON_ITS_WAY[kind], words]]);
    equal(undo.closest('[hidden]'), null, 'beside the button that tries again');
    sayIn(note, 'Lifted block 2 of 4.');
    deepEqual(shown(), ['Lifted block 2 of 4.']);
    sayIn(note, '');
    deepEqual(shown(), [words], 'and it comes back');
  });
}

test('a Reset that fails late is seen, also after a message of the editor’s own', async t => {
  const { byId, state, seen } = open(t);
  state.start('reset');
  state.showEditorError('Editor is readonly');
  deepEqual(await seen(), [true, false]);
  state.failed(new Error('The disk is full.'), 'reset');
  deepEqual(await seen(), [false, true]);
  equal(byId('reset-status').textContent, 'Could not reset the page. The page is unchanged. The disk is full.');
});

test('a failed Undo reset is about the page as it was: the next edit takes its words, not its button', async t => {
  const { byId, state, reset } = open(t), undo = byId('undo-reset'), line = byId('reset-status');
  undo.hidden = false;
  state.start('restore');
  state.failed(new Error('The disk is full.'), 'restore');
  ok(line.textContent.startsWith('Could not undo the reset.'));
  state.start('save');
  equal(line.textContent, '');
  state.failed(new Error('No room.'), 'save');
  equal(byId('draft-error').textContent, 'Draft not saved. Your edits are still here. No room.');
  equal(line.textContent, '');
  deepEqual([undo.hidden, undo.closest('[hidden]')], [false, null], 'the button is still offered');
  // What Reset itself has said since stays until the edit is saved.
  state.forget();
  state.start('restore');
  state.failed(new Error('The disk is full.'), 'restore');
  reset.note('Undo starts over.');
  state.start('save');
  equal(line.textContent, 'Undo starts over.');
});

test('could not reset the page, with an edit that isn’t saved: the error stands as before', async t => {
  const { doc, byId, editor, state, seen } = open(t), note = keyNote(doc, editor);
  state.start('save');
  state.failed(new Error('No room.'), 'save');
  state.start('reset');
  state.failed(new Error('The disk is full.'), 'reset');
  sayIn(note, 'Lifted block 2 of 4.');
  deepEqual(await seen(), [true, false]);
  equal(byId('draft-error').textContent, 'Could not reset the page. The page is unchanged. The disk is full. '
    + 'Draft not saved. Your edits are still here. No room.');
});

test('a photo that was dropped by a Reset is told of once, and what Reset said isn’t read again', async t => {
  const { doc, byId, heard } = open(t), page = picturePage(doc, doc.body), line = byId('reset-status');
  sayIn(line, 'The page is back to its 4 blocks.');
  await pause(80);
  for (const name of ['harbour.jpg', 'market.jpg']) {
    page.say(replacedWords(name));
    await pause(80);
  }
  const [one, two] = ['harbour.jpg', 'market.jpg'].map(replacedWords);
  deepEqual(heard, ['The page is back to its 4 blocks.', one, two]);
  equal(line.textContent, `The page is back to its 4 blocks. ${one} ${two}`, 'all of it is seen together');
  sayIn(line, 'Reset undone.');
  await pause(80);
  equal(heard.at(-1), 'Reset undone.', 'and what Reset says next is read');
});

const fix = (...names) => ({ text: 'Too long.', blocks: names.map(name => ({ id: name.toLowerCase(), name })) });
test('a “Go to …” button with focus: the same one keeps it, else the first, else it goes back to the page', async t => {
  const { doc, editor, state } = open(t), at = () => doc.activeElement?.textContent;
  let page = 0;
  Object.assign(editor, { selected: ['p1'], focusBlock: () => { page += 1; return true; } });
  const save = toFix => { state.start('save'); state.succeeded(toFix); };
  save(fix('Title', 'Second'));
  // BarkUI's part makes them take focus.
  for (const node of doc.querySelectorAll('[data-slot=agility-go-to-fix] [data-slot=button]')) node.tabIndex = 0;
  doc.querySelectorAll('[data-slot=agility-go-to-fix] [data-slot=button]')[1].focus();
  equal(at(), 'Go to Second');
  save(fix('Title', 'Second', 'Third'));
  equal(at(), 'Go to Second');
  save(fix('Title', 'Third'));
  equal(at(), 'Go to Title');
  // A new one too, which BarkUI hasn't made a button yet.
  save(fix('Fourth'));
  equal(at(), 'Go to Fourth');
  equal(page, 0);
  save();
  equal(page, 1, 'nothing is left to fix: back to the chosen block');
  // Focus elsewhere is left alone.
  save(fix('Title'));
  save();
  equal(page, 1);
});

test('Reset on a page that is already the first one is answered each time', async t => {
  const { window, byId, heard } = open(t), words = 'Nothing to reset: the page already has its 4 blocks.';
  for (let i = 0; i < 2; i++) {
    byId('reset').dispatchEvent(new window.Event('click'));
    equal(byId('reset-status').textContent, words);
    await pause(80);
  }
  deepEqual(heard, [words, words]);
});

test('an editor that is taken down says nothing more, and speaks again when it is put back', async t => {
  const { window, doc, editor, aloud } = open(t), home = editor.parentElement, live = new Set();
  const frames = [];
  Object.assign(window, { requestAnimationFrame: run => frames.push(run), cancelAnimationFrame: id => {
    frames[id - 1] = undefined;
  } });
  window.ResizeObserver = class {
    constructor(run) { this.run = run; }
    observe() { live.add(this); this.run(); }
    disconnect() { live.delete(this); }
  };
  stopSaid(editor);
  const note = doc.createElement('p');
  ok(putSaid(editor, [note], 'answer'));
  sayIn(note, 'Moved to block 2 of 4.');
  deepEqual([live.size, frames.filter(Boolean).length], [1, 1]);
  editor.remove();
  stopSaid(editor);
  await pause(80);
  deepEqual([live.size, frames.filter(Boolean).length, aloud.childElementCount], [0, 0, 0]);
  sayIn(note, 'Moved to block 3 of 4.');
  await pause(80);
  equal(aloud.childElementCount, 0, 'nor what is said while it is away');
  // Nobody follows what is written in it either.
  const { parentElement: box } = note;
  note.textContent = '';
  await pause(5);
  equal(box.hidden, false);
  home.append(editor);
  saidPlace(editor);
  equal(box.hidden, true);
  sayIn(note, 'Moved to block 4 of 4.');
  await pause(80);
  equal(aloud.textContent, 'Moved to block 4 of 4.');
});
