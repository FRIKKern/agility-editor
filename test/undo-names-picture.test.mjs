// Undo in the bar takes back what its name says, also while a picture is on its way: that goes first, so the name is
// the picture's until it is in the page, can't be used, or is given up. Then it is the page's own step again.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { undoneWords } from '../src/chrome/picture-said.js';
import { startPage } from '../scripts/lib/start-page.mjs';
import { view } from '../test-support/held-saves.mjs';
import { file, pictures } from '../test-support/new-picture.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const ADD = 'Undo: add picture', WROTE = 'Undo: what you wrote', EDIT = /^Undo: edit to /;
/** The page with its own look, where a picture opens when the test says so. @param {any} t */
async function page(t) {
  const own = await ownPage(t, undefined, {}, { sheet: true, header: true }), p = pictures(t, own);
  const open = p.slow(), button = () => own.bar('Undo');
  // Pictures are read in turn: one left waiting would hold up the next test's.
  t.after(() => open().catch(() => {}));
  return { ...p, s: own.s, open,
    /** What the button says it does, or 'off'. */
    says: () => button().hasAttribute('data-disabled') ? 'off' : button().title,
    async take() { button().click(); await settled(); },
    /** Reset with the text still open: the question's yes goes straight to the page. */
    async lock() {
      view.document.querySelector('#reset-dialog')?.dispatchEvent(
        new view.CustomEvent('openchange', { detail: { value: false, returnValue: 'reset' } }));
      await settled();
    } };
}
/** The same, with a step of its own: words in the title. @param {any} t */
async function edited(t) {
  const p = await page(t), [was] = p.words();
  await p.write('h1', 'XY');
  await p.s.settle();
  match(p.says(), EDIT);
  return { ...p, was };
}

test('a picture that is given up: its name, and then the edit’s', async (t) => {
  const p = await edited(t);
  await p.drop('h1', file(), 20);
  equal(p.says(), ADD);
  await p.take();
  p.said(undoneWords('shot.png'));
  equal(p.words()[0], `${p.was}XY`, 'the edit stands');
  match(p.says(), EDIT);
  await p.take();
  equal(p.words()[0], p.was);
});

test('a picture that lands: its name while it is read, its step’s name, and then the edit’s', async (t) => {
  const p = await edited(t), start = p.ids();
  await p.drop('h1', file(), 20);
  equal(p.says(), ADD);
  await p.open();
  deepEqual([p.holds(p.ids()[1]), p.says()], [true, 'Undo: insert Image']);
  await p.take();
  deepEqual([p.ids(), p.words()[0]], [start, `${p.was}XY`]);
  match(p.says(), EDIT);
});

test('a picture that can’t be used: its name while it is read, and then the edit’s', async (t) => {
  const p = await edited(t), start = p.ids();
  /** @type {((why: Error) => void) | undefined} */ let fail;
  view.Image = /** @type {any} */ (class extends view.Image {
    decode() { return /** @type {Promise<void>} */ (new Promise((_, no) => { fail = no; })); }
  });
  await p.drop('h1', file(), 20);
  equal(p.says(), ADD);
  fail?.(new Error('torn'));
  await p.later(30);
  deepEqual(p.ids(), start);
  match(p.says(), EDIT);
  await p.take();
  equal(p.words()[0], p.was);
});

test('two on their way: the name is a picture’s until both are given up', async (t) => {
  const p = await edited(t);
  await p.drop('h1', file('one.png'), 20);
  await p.drop('p1', file('two.png'), 20);
  await p.take();
  p.said(undoneWords('two.png'));
  equal(p.says(), ADD);
  await p.take();
  p.said(undoneWords('one.png'));
  match(p.says(), EDIT);
});

test('an edit on another page has its own name, not the old page’s picture', async (t) => {
  const p = await page(t);
  await p.drop('p1', file(), 20);
  p.editor.section = startPage();
  await settled();
  await p.write('h1', 'XY');
  match(p.says(), EDIT);
});

test('words open while a Reset is refused: the picture first, and then the words', async (t) => {
  const p = await page(t), [was] = p.words();
  await p.drop('h1', file(), 20);
  await p.write('h1', 'XY', '');
  await p.lock();
  equal(p.says(), 'off');
  await p.s.answer('no');
  equal(p.says(), ADD);
  await p.take();
  p.said(undoneWords('shot.png'));
  deepEqual([p.at().value, p.says()], [`${was}XY`, WROTE]);
  await p.take();
  deepEqual([p.at().value, p.says()], [was, 'off']);
});

test('the picture given up by key during that Reset: the words have the button when it is refused', async (t) => {
  const p = await page(t), [was] = p.words();
  await p.drop('h1', file(), 20);
  await p.write('h1', 'XY', '');
  await p.lock();
  p.editor.undo();
  await settled();
  p.said(undoneWords('shot.png'));
  equal(p.says(), 'off');
  await p.s.answer('no');
  equal(p.says(), WROTE, 'with no letter more');
  await p.take();
  deepEqual([p.at().value, p.says()], [was, 'off']);
});

test('after Reset, a second Reset that is refused leaves Undo reset where it is, as letters do', async (t) => {
  const p = await edited(t);
  await p.reset();
  await p.s.settle();
  await p.write('h1', 'new', '');
  equal(p.says(), 'Undo: reset');
  await p.lock();
  await p.s.answer('no');
  equal(p.says(), 'Undo: reset');
});
