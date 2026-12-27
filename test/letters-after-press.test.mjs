// A press that was meant for a field can hit a block in the page, when the panel's form moves meanwhile. The block is
// chosen then and no text is open: the letters that come are said not to be written, as after Enter
// (src/element/say-letters.js). Without a browser: where a press lands is tried in Chrome, on GitHub.
import { deepEqual, doesNotMatch, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { asks, own, quiet, view } from '../test-support/held-saves.mjs';

const PICTURE = 'img', LINK = 'a1';
const said = (/** @type {string} */ letter) =>
  `“${letter}” was not written: no text is open. Choose a text and press Enter to write.`;

/** The start page, drawn, with a mouse. @param {any} t @param {(section: any) => void} [change] */
async function open(t, change) {
  const { getComputedStyle } = view, section = startPage();
  change?.(section);
  const me = await own(t, [], { section }), { editor } = me;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  draw(view, canvas);
  const hand = mouse(view, quiet);
  return { ...me, canvas,
    note: () => editor.querySelector('[data-slot=agility-key-note]').textContent,
    lifted: () => editor.querySelectorAll('[aria-grabbed=true]').length,
    texts: () => editor.querySelectorAll('[data-slot=agility-text]').length,
    /** A press on the block, beside its words. @param {string} id */
    async press(id) {
      const node = canvas.querySelector(`[data-block-id="${id}"]`);
      await hand.click(node.querySelector('img, a') ?? node.firstElementChild, placeOf(canvas, id, 0));
    },
    async paste(/** @type {string} */ words, picture = false) {
      const files = picture ? [new view.File([], 'shape.png', { type: 'image/png' })] : [];
      const types = picture ? ['text/plain', 'Files'] : ['text/plain'];
      me.box().dispatchEvent(Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { files, types, getData: () => words } }));
      await quiet();
    } };
}

for (const id of [PICTURE, LINK]) {
  test(`a press on ${id}, and then letters: they are said not to be written`, async (t) => {
    const me = await open(t), before = me.editor.section;
    await me.press(id);
    deepEqual([me.caret(), me.texts()], [[id], 0], 'the block is chosen, and no text is open');
    equal(me.note(), '');
    for (const all of ['Z', 'Zq']) {
      await me.key(all.slice(-1));
      equal(me.note(), said(all));
    }
    deepEqual(me.editor.section, before);
  });

  test(`a press on ${id}, and then words that are pasted: they are named`, async (t) => {
    const me = await open(t), before = me.editor.section;
    await me.press(id);
    await me.paste('Two words');
    equal(me.note(), said('Two words'));
    await me.press(id);
    await me.paste('With a picture', true);
    equal(me.note(), said('With a picture'));
    deepEqual(me.editor.section, before);
  });

  test(`a letter, a new press on ${id}, and Space picks the block up`, async (t) => {
    const me = await open(t);
    await me.press(id);
    await me.key('Z');
    equal(me.note(), said('Z'));
    await me.press(id);
    await me.key(' ');
    equal(me.lifted(), 1);
    match(me.note(), /^Lifted /);
    // A letter then puts it down where it was, as after Enter, and is named.
    await me.key('Z');
    deepEqual([me.lifted(), me.note()], [0, said('Z')]);
  });

  test(`a press on ${id}, an arrow, and then a letter: nothing is said`, async (t) => {
    const me = await open(t);
    await me.press(id);
    await me.key('ArrowUp');
    await me.key('Z');
    doesNotMatch(me.note(), /was not written/);
  });
}

test('on a locked page the reason stays, and no letter is told to press Enter', async (t) => {
  const me = await open(t);
  me.editor.readOnly = true;
  await quiet();
  await me.press('p1');
  equal(me.note(), 'This page can’t be edited now.');
  await me.key('Z');
  await me.paste('Two words');
  equal(me.note(), 'This page can’t be edited now.');
  await me.press(PICTURE);
  await me.key('Z');
  doesNotMatch(me.note(), /press Enter/);
});

test('the page is locked after the press: no letter, and nothing pasted, is told to press Enter', async (t) => {
  const me = await open(t);
  await me.press(PICTURE);
  me.editor.readOnly = true;
  await quiet();
  await me.key('Z');
  await me.paste('Two words');
  doesNotMatch(me.note(), /was not written/);
  me.editor.readOnly = false;
  await quiet();
  await me.key('Z');
  equal(me.note(), said('Z'), 'open again, Enter writes');
});

for (const [platform, key, how, named] of /** @type {[string, string, object, boolean][]} */ ([
  ['Win32', 'f', { altKey: true }, false], ['Linux x86_64', 'f', { altKey: true }, false],
  ['Win32', 'Dead', { altKey: true }, false], ['Win32', 'f', { ctrlKey: true, altKey: true }, false],
  ['MacIntel', 'ø', { altKey: true }, true], ['MacIntel', '@', { altKey: true }, true],
  ['MacIntel', 'f', { metaKey: true, altKey: true }, false],
  ['Win32', '@', { ctrlKey: true, altKey: true, modifierAltGraph: true }, true],
  ['Win32', '@', { modifierAltGraph: true }, true],
])) test(`${platform}, ${key} with ${Object.keys(how)}: ${named ? 'named' : 'a command, and silent'}`, async (t) => {
  Object.defineProperty(view.navigator, 'platform', { configurable: true, value: platform });
  t.after(() => { delete (/** @type {any} */ (view.navigator).platform); });
  const me = await open(t);
  await me.press(PICTURE);
  await me.key(key, how);
  equal(me.note(), named ? said(key) : '');
  await me.key('Z');
  equal(me.note(), said(named ? `${key}Z` : 'Z'), 'the letter after it is named');
});

test('Alt with an arrow or a letter, in a window without a navigator: nothing throws or is said', async (t) => {
  const me = await open(t), had = Object.getOwnPropertyDescriptor(view, 'navigator') ?? {};
  /** @type {string[]} */ const thrown = [];
  // The window hears of what a listener throws. Whoever sends the key doesn't.
  const hear = (/** @type {any} */ ev) => { thrown.push(ev.message); };
  await me.press(PICTURE);
  view.addEventListener('error', hear);
  Object.defineProperty(view, 'navigator', { configurable: true, value: undefined });
  t.after(() => {
    view.removeEventListener('error', hear);
    Object.defineProperty(view, 'navigator', had);
  });
  await me.key('ArrowUp', { altKey: true });
  await me.key('f', { altKey: true });
  deepEqual(thrown, []);
  doesNotMatch(me.note(), /was not written/);
  await me.settle();
});

for (const way of ['a click', 'a double click with a pen']) {
  test(`an app has yet to answer, ${way} in a text, and a dead key: it is told to be written again`, async (t) => {
    const { getComputedStyle } = view, me = await asks(t), { editor } = me;
    t.after(() => { view.getComputedStyle = getComputedStyle; });
    const canvas = editor.querySelector('[data-slot=agility-canvas]');
    const note = () => editor.querySelector('[data-slot=agility-key-note]').textContent;
    const again = 'A letter was not written, because the page waited for an answer. Write it again.';
    draw(view, canvas);
    // A step is on its way, and no text is open.
    editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Other words' } }, 'Changed');
    await quiet();
    deepEqual([me.waiting(), canvas.querySelectorAll('textarea').length], [1, 0]);
    const words = canvas.querySelector('[data-block-id=h1]').firstElementChild, at = placeOf(canvas, 'h1', 2);
    await mouse(view, quiet, way === 'a click' ? 'mouse' : 'pen').click(words, at);
    if (way !== 'a click') words.dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await quiet();
    await me.key('Dead');
    equal(note(), again, 'at once');
    await me.settle();
    await new Promise((done) => { setTimeout(done, 40); });
    deepEqual([me.caret()[0], note()], ['h1', again], 'and when the text is open');
  });
}

test('an empty text still opens with its first letter', async (t) => {
  const me = await open(t, (section) => { section.blocks[1].text = ''; });
  await me.press(PICTURE);
  me.editor.focusBlock('p1');
  await quiet();
  equal(me.texts(), 0);
  await me.key('Z');
  await me.type('Z');
  deepEqual(me.caret(), ['p1', 'Z', 1, 1]);
  doesNotMatch(me.note(), /was not written/);
});
