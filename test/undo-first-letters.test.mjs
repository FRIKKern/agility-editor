// Agility's own page: Undo in the bar is on when there is something to undo, and only then. The first letters are no
// step yet, and count from the first one. After Reset, Undo reset has the same button, and each takes back its own.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountWritingPage } from '../src/chrome/writing-page.js';
import { ownPage, settled } from '../test-support/own-page.mjs';

const WROTE = 'Undo: what you wrote';
/** @param {any} t */
async function page(t) {
  const p = await ownPage(t);
  mountWritingPage(p.document, p.editor);
  await settled();
  const box = () => /** @type {any} */ (p.document.querySelector('[data-slot=agility-text]'));
  const input = async (/** @type {string} */ type) => {
    box().dispatchEvent(new p.document.defaultView.Event(type, { bubbles: true }));
    await settled();
  };
  return { ...p, box, input,
    /** What the button says it does, or 'off'. @param {'Undo' | 'Redo'} side */
    says: (side) => p.bar(side).hasAttribute('data-disabled') ? 'off' : p.bar(side).title,
    /** The bar's button with the caret left in the text, as a press on it does. @param {'Undo' | 'Redo'} side */
    async take(side) { p.bar(side).click(); await settled(); } };
}

test('the first letters: Undo takes them back and is off again, and Redo brings them', async (t) => {
  const p = await page(t), [was] = p.words();
  await p.write('h1', '', '');
  equal(p.says('Undo'), 'off', 'only opened');
  await p.type('xyz');
  equal(p.says('Undo'), WROTE);
  equal(p.bar('Undo').getAttribute('aria-description'), WROTE, 'and a screen reader hears it');
  await p.take('Undo');
  deepEqual([p.words()[0], p.box()?.value, p.says('Undo')], [was, was, 'off'], 'nothing more to undo');
  await p.s.settle();
  equal(p.says('Undo'), 'off');
  await p.take('Redo');
  equal(p.words()[0], `${was}xyz`);
});

test('letters taken away by hand leave nothing to undo', async (t) => {
  const p = await page(t);
  await p.write('h1', 'x', '');
  equal(p.says('Undo'), WROTE);
  p.box().setRangeText('', p.box().value.length - 1, p.box().value.length, 'end');
  await p.input('input');
  equal(p.says('Undo'), 'off');
  await p.type('y');
  equal(p.says('Undo'), WROTE);
  await p.key('Escape');
  ok(p.says('Undo') !== WROTE && p.says('Undo') !== 'off', 'closed, the letters are a step');
});

test('in a new paragraph, and in a title that is emptied', async (t) => {
  const p = await page(t);
  await p.write('p1', '', '');
  await p.key('Enter');
  await p.type('new');
  equal(p.says('Undo'), WROTE);
  await p.take('Undo');
  equal(p.says('Undo'), 'off');
  await p.key('Escape');
  await p.write('h1', '', '');
  p.box().value = '';
  await p.input('input');
  equal(p.says('Undo'), WROTE);
  await p.take('Undo');
  equal(p.says('Undo'), 'off');
});

test('a letter that is being composed is not cut, and can be undone when it is there', async (t) => {
  const p = await page(t), [was] = p.words();
  await p.write('h1', '', '');
  await p.input('compositionstart');
  p.box().setRangeText('´', was.length, was.length, 'end');
  await p.input('input');
  await p.take('Undo');
  equal(p.box().value, `${was}´`);
  await p.input('compositionend');
  await p.take('Undo');
  deepEqual([p.box().value, p.says('Undo')], [was, 'off']);
});

test('after Reset, letters written while a step is being undone keep their Undo when the answer comes', async (t) => {
  const p = await page(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  equal(p.says('Undo'), 'Undo: reset');
  await p.write('h1', ' new');
  await p.take('Undo');
  await p.write('p1', 'abc', '');
  await p.s.settle();
  ok(p.box().value.endsWith('abc'));
  equal(p.says('Undo'), WROTE, 'with no letter more');
  await p.type('d');
  equal(p.says('Undo'), WROTE);
  await p.key('Escape');
  ok(p.words()[1].endsWith('abcd'));
  ok(p.says('Undo') !== 'off');
});

test('after Reset, letters leave Undo reset where it is', async (t) => {
  const p = await page(t);
  await p.write('h1', ' mine');
  await p.s.settle();
  await p.reset();
  await p.s.settle();
  await p.write('p1', 'abc', '');
  equal(p.says('Undo'), 'Undo: reset');
  await p.take('Undo');
  ok(p.question(), 'it asks before the letters go');
  await p.say('');
  ok(p.box()?.value.endsWith('abc') || p.words()[1].endsWith('abc'), 'and Cancel keeps them');
});
