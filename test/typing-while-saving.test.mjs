// Typing on while the page is being saved, on Agility's own page and in an app that mounts the editor: no letter waits
// for the answer or is lost, the caret stays where the author writes, Undo and Redo take one thing at a time, and
// leaving the page warns whenever something isn't stored.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { FAILURES, WAYS } from '../test-support/held-saves.mjs';

const TEN = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam', 'Salt', 'Soap', 'Ink', 'Rope', 'Wax'];
const LAST = 'Another paragraph';
/** @typedef {Awaited<ReturnType<typeof WAYS['an app']>>} Page */

/** Leaving warns when the stored page lacks something of what stands on the page. @param {Page} page */
function warned({ editor, stored, box, words, warns }, when = '') {
  const typed = box().localName === 'textarea' && box().value && !words().includes(box().value);
  if (typed || !isDeepStrictEqual(editor.section, stored())) assert.equal(warns(), true, when);
}
/** The page, what is stored and a new visit agree. @param {Page} page @param {string[]} want */
async function agree({ editor, stored, words, warns, unsaved, reopened }, want) {
  assert.deepEqual(words(), want, 'the page');
  assert.deepEqual(stored(), editor.section, 'what is stored');
  assert.deepEqual([warns(), unsaved()], [false, false], 'nothing is left to save');
  assert.deepEqual(await reopened(), want, 'a new visit');
}

for (const [way, mount] of Object.entries(WAYS)) {
  /** One paragraph is on its way to the server, and the caret is in a new one. @param {any} t */
  const during = async (t) => {
    const page = await mount(t);
    await page.open('h1');
    await page.key('Enter');
    await page.type('One');
    await page.key('Enter');
    assert.equal(page.waiting(), 1);
    return page;
  };

  for (const every of way === 'an app' ? [100] : [1]) test(`${way}: ten paragraphs, an answer after ${every} keys`,
    async (t) => {
      const page = await mount(t), { key, type, open, words, caret, answer, settle, undo, redo } = page;
      let keys = 0;
      /** The caret is after the last letter typed, before the answer and after it. @param {string} text */
      const pressed = async (text) => {
        assert.deepEqual(caret().slice(1), [text, text.length, text.length]);
        warned(page, text);
        if (++keys % every === 0) await answer();
        assert.deepEqual(caret().slice(1), [text, text.length, text.length], 'after an answer');
      };
      await open('h1');
      const steps = [structuredClone(page.editor.section)];
      for (const paragraph of TEN) {
        await key('Enter');
        if (paragraph !== TEN[0]) steps.push(structuredClone(page.editor.section));
        await pressed('');
        for (let i = 1; i <= paragraph.length; i++) {
          await type(paragraph[i - 1]);
          await pressed(paragraph.slice(0, i));
        }
      }
      await key('Escape');
      steps.push(structuredClone(page.editor.section));
      assert.deepEqual(words(), ['Draft', ...TEN, LAST], 'on the page before the last answer');
      await settle();
      for (let left = TEN.length - 1; left >= 0; left--) {
        undo();
        await settle();
        assert.deepEqual(page.editor.section, steps[left], `Undo to ${left}`);
        assert.deepEqual(caret(), [steps[left].blocks[left].id], 'at the paragraph above the one that went');
      }
      for (let more = 1; more <= TEN.length; more++) {
        redo();
        await settle();
        assert.deepEqual(page.editor.section, steps[more], `Redo to ${more}`);
        assert.deepEqual(caret(), [steps[more].blocks[more].id], 'at the paragraph that came back');
      }
      await agree(page, ['Draft', ...TEN, LAST]);
    });

  test(`${way}: Undo and Redo pressed during a save take one thing each`, async (t) => {
    const page = await during(t), { key, type, open, words, settle, undo, redo, box } = page;
    await type('Two three');
    box().setSelectionRange(3, 3);
    await key('Enter');
    await key('Escape');
    await open('p1');
    await type('!');
    await key('Escape');
    const all = ['Draft', 'One', 'Two', 'three', LAST + '!'];
    assert.deepEqual(words(), all);
    for (let i = 0; i < 2; i++) undo();
    await settle();
    assert.deepEqual(words(), ['Draft', 'One', LAST]);
    for (let i = 0; i < 2; i++) redo();
    await settle();
    assert.deepEqual(words(), all);
    for (const want of [['Draft', 'One', 'Two', 'three', LAST], ['Draft', 'One', LAST], ['Draft', LAST]]) {
      undo();
      await settle();
      assert.deepEqual(words(), want);
    }
    await agree(page, ['Draft', LAST]);
  });

  const caretHows = /** @type {const} */ (['', 'conflict']);
  for (const how of way === 'an app' ? caretHows.slice(1) : caretHows) test(
    `${way}: the caret in the middle of the words, and a save that ${how ? `fails (${how})` : 'works'}`, async (t) => {
    const { type, key, caret, box, answer, fail, words } = await during(t);
    await type('Two three');
    const [id, text] = caret();
    for (const [from, to] of [[3, 3], [1, 6], [0, 0]]) {
      box().setSelectionRange(from, to);
      const before = box();
      fail(how);
      await answer();
      assert.equal(box(), before, 'the same text is open');
      assert.deepEqual(caret(), [id, text, from, to]);
    }
    box().setSelectionRange(3, 3);
    await type(' and');
    assert.deepEqual(caret(), [id, 'Two and three', 7, 7]);
    await key('Escape');
    assert.deepEqual(words(), ['Draft', 'One', 'Two and three', LAST]);
  });

  // On Agility's own page all but the 500; in an app one that is sent again, and one that isn't.
  const hows = way === 'an app' ? FAILURES.filter((how) => how === 'lost' || how === 'conflict')
    : FAILURES.filter((how) => how !== '500');
  for (const how of hows) test(`${way}: saves that fail while the author types on (${how})`, async (t) => {
    const page = await during(t), { key, type, words, stored, answer, settle, fail, unsaved, warns, caret } = page;
    await type('Tw');
    fail(how);
    await answer();
    assert.deepEqual([unsaved(), warns(), caret().slice(1)], [true, true, ['Tw', 2, 2]]);
    for (const [i, text] of ['o', 'Three', 'Four'].entries()) {
      if (i) await key('Enter');
      for (const letter of text) { await type(letter); await answer(); warned(page, text); }
    }
    await key('Escape');
    await settle();
    const want = ['Draft', 'One', 'Two', 'Three', 'Four', LAST];
    assert.deepEqual([words(), unsaved(), warns()], [want, true, true]);
    assert.equal(stored().blocks.length, 2, 'nothing of it is stored');
    if (how === 'conflict') return; // Another version is stored. Nothing is written over it.
    fail('');
    // The next edit is saved, and all that wasn't before.
    page.editor.focusBlock('p1');
    await key('Enter');
    await type('!');
    await key('Escape');
    await settle();
    await agree(page, [...want.slice(0, -1), LAST + '!']);
  });

  for (const straight of [false, true]) test(`${way}: ${straight ? 'straight to' : 'Escape and'} a paragraph elsewhere`,
    async (t) => {
      const page = await during(t), { type, key, open, settle, caret } = page;
      await type('Two');
      if (!straight) await key('Escape');
      await open('p1');
      assert.deepEqual(caret(), ['p1', LAST, LAST.length, LAST.length]);
      await type('!');
      await page.answer();
      assert.deepEqual(caret(), ['p1', LAST + '!', LAST.length + 1, LAST.length + 1]);
      await key('Escape');
      await settle();
      await agree(page, ['Draft', 'One', 'Two', LAST + '!']);
    });
}
