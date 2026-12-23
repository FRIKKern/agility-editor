// An app's undo() and redo(), and the bar's Undo with the caret still in the text, while a text is open on the canvas
// (docs/TEXT-OWNER.md, "Undo and Redo"): its changed words are finished as one step first, so none are dropped.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { service } from '../test-support/field-flow-service.mjs';
import { quiet, view } from '../test-support/held-saves.mjs';

const { document } = view;

/** @param {any} t */
async function app(t) {
  const main = document.createElement('main');
  document.body.replaceChildren(main);
  const mounted = await mountAgilityEditor(main, { barkpark: service().options });
  t.after(() => { mounted.destroy(); document.body.replaceChildren(); });
  const { editor } = mounted, at = () => /** @type {any} */ (document.activeElement);
  const key = async (/** @type {string} */ name) => {
    at().dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    await quiet();
  };
  const type = async (/** @type {string} */ words) => {
    const box = at();
    box.setRangeText(words, box.value.length, box.value.length, 'end');
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  const open = async (/** @type {string} */ id) => { editor.focusBlock(id); await quiet(); await key('Enter'); };
  const box = () => /** @type {any} */ (document.querySelector('[data-slot=agility-text]'));
  const words = () => editor.section.blocks.map((/** @type {any} */ { text }) => text);
  const press = () => /** @type {any} */ (
    editor.querySelector('[data-slot=agility-bar] [aria-label=Undo] [data-slot=button]')).click();
  return { app: mounted, editor, at, key, type, open, box, words, press };
}
const START = ['Draft', 'Another paragraph'];

for (const how of ['undo() from the app', 'the bar']) {
  test(`${how}, writing a new paragraph: it is that one that is undone, and Redo has it`, async (t) => {
    const p = await app(t);
    await p.open('p1');
    await p.key('Enter');
    await p.type('two');
    await p.key('Enter');
    await p.type('three');
    if (how === 'the bar') p.press(); else equal(p.app.undo(), true);
    await quiet();
    deepEqual([p.words(), p.box()], [[...START, 'two'], null]);
    p.app.redo();
    await quiet();
    deepEqual(p.words(), [...START, 'two', 'three']);
    equal(p.app.unsaved, true);
  });
}

test('changed words in a paragraph are one step: Undo takes them, Redo brings them', async (t) => {
  const p = await app(t);
  await p.open('p1');
  await p.type(' and more');
  equal(p.app.undo(), true);
  await quiet();
  deepEqual(p.words(), START);
  equal(p.app.redo(), true);
  await quiet();
  deepEqual(p.words(), ['Draft', 'Another paragraph and more']);
});

test('redo() with changed words keeps them: they are the newest step, so there is nothing to redo', async (t) => {
  const p = await app(t);
  await p.open('h1');
  await p.type(' one');
  await p.key('Escape');
  p.app.undo();
  await quiet();
  await p.open('p1');
  await p.type(' two');
  equal(p.app.redo(), false);
  await quiet();
  deepEqual(p.words(), ['Draft', 'Another paragraph two']);
});

test('a text without new words is only closed, and the step before is undone', async (t) => {
  const p = await app(t);
  await p.open('h1');
  await p.type(' one');
  await p.key('Escape');
  await p.open('p1');
  p.app.undo();
  await quiet();
  deepEqual([p.words(), p.box()], [START, null]);
});

test('a caption that is emptied is a change of its own: Undo brings it back, and nothing before it', async (t) => {
  const p = await app(t), section = p.editor.section;
  section.blocks.push({ type: 'figure', id: 'img', src: '/a.png', alt: 'A', caption: 'By the quay' });
  p.editor.section = section;
  await quiet();
  const caption = () => p.editor.section.blocks.at(-1).caption ?? '';
  await p.open('p1');
  await p.type(' EVENING');
  await p.key('Escape');
  await p.open('img');
  equal(p.at().value, 'By the quay');
  p.at().value = '';
  p.at().dispatchEvent(new view.Event('input', { bubbles: true }));
  equal(p.app.undo(), true);
  await quiet();
  deepEqual([p.words()[1], caption(), p.box()], ['Another paragraph EVENING', 'By the quay', null]);
  p.app.redo();
  await quiet();
  deepEqual([p.words()[1], caption()], ['Another paragraph EVENING', '']);
});

test('a paragraph that is emptied can’t be stored so: Undo brings its words back, and nothing before it', async (t) => {
  const p = await app(t);
  await p.open('h1');
  await p.type(' one');
  await p.key('Escape');
  await p.open('p1');
  p.at().value = '';
  p.at().dispatchEvent(new view.Event('input', { bubbles: true }));
  equal(p.app.undo(), true);
  await quiet();
  deepEqual([p.words(), p.box()], [['Draft one', 'Another paragraph'], null]);
  equal(p.app.undo(), true);
  await quiet();
  deepEqual(p.words(), START);
});

test('words that can’t be put in the page stay in their text with the reason, and nothing is undone', async (t) => {
  const p = await app(t);
  await p.open('h1');
  await p.type(' one');
  await p.key('Escape');
  await p.open('p1');
  await p.type(' two');
  p.editor.readOnly = true;
  equal(p.app.undo(), false);
  await quiet();
  deepEqual([p.words(), p.box()?.value], [['Draft one', 'Another paragraph'], 'Another paragraph two']);
  ok(p.box().title.includes('not saved: the editor is read-only'), p.box().title);
  equal(p.app.unsaved, true);
  p.editor.readOnly = false;
  equal(p.app.undo(), false, 'the author sends them again, or gives them up');
  await p.key('Escape');
  deepEqual(p.words(), ['Draft one', 'Another paragraph two']);
  equal(p.app.undo(), true);
  await quiet();
  deepEqual(p.words(), ['Draft one', 'Another paragraph']);
});

test('a letter that is being composed is not cut off: nothing is undone meanwhile', async (t) => {
  const p = await app(t);
  await p.open('p1');
  p.at().dispatchEvent(new view.Event('compositionstart', { bubbles: true }));
  await p.type('か');
  equal(p.app.undo(), false);
  equal(p.box()?.value, 'Another paragraphか');
  p.at().dispatchEvent(new view.Event('compositionend', { bubbles: true }));
  await quiet();
  equal(p.app.undo(), true);
  await quiet();
  deepEqual(p.words(), START);
});

test('a host that answers later: the words are taken first, and then undone', async (t) => {
  const p = await app(t), el = /** @type {any} */ (document.createElement('bp-agility'));
  /** @type {(() => void)[]} */ const answers = [];
  let rev = 1;
  el.accept = () => new Promise((done) => { answers.push(() => done({ rev: String(++rev) })); });
  document.querySelector('main')?.append(el);
  el.section = p.editor.section;
  await quiet();
  el.focusBlock('p1');
  await quiet();
  await p.key('Enter');
  await p.type(' more');
  equal(el.undo(), true, 'it will be');
  await quiet();
  answers.shift()?.();
  await quiet();
  deepEqual(el.section.blocks.map((/** @type {any} */ { text }) => text), ['Draft', 'Another paragraph more']);
  answers.shift()?.();
  await quiet();
  deepEqual(el.section.blocks.map((/** @type {any} */ { text }) => text), START);
});
