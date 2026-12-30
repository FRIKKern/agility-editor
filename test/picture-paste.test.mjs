// A picture pasted on Agility's own page, without a browser: it lands where a drop on the same block would put it, and
// a text that is open is put in the page first, with the picture below its words. scripts/dev-picture-paste.test.mjs
// does it with the clipboard of a real browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { belowWords } from '../src/element/below-words.js';
import { WORDS } from '../src/element/picture-drop.js';
import { createNewPage } from '../src/model/new-page.js';
import { asks, own, quiet, view } from '../test-support/held-saves.mjs';
import { file, pictures } from '../test-support/new-picture.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
const TEXT = '[data-slot=agility-text]';
const page = async (/** @type {import('node:test').TestContext} */ t, section = startPage()) =>
  pictures(t, await own(t, PANELS, /** @type {any} */ ({ section })));

test('a picture with words on the empty title puts just those words there, once', async (t) => {
  const me = await page(t, createNewPage()), start = me.ids();
  await me.key('Escape');
  deepEqual(me.caret(), ['h1']);
  equal(await me.paste([], ''), false);
  equal(await me.paste([file()], 'Hello'), true);
  deepEqual(me.caret(), ['h1', 'Hello', 5, 5]);
  await me.key('Escape');
  deepEqual([me.block('h1').heading, me.ids(), me.given], ['Hello', start, []]);
  me.undo();
  await quiet();
  deepEqual([me.block('h1').heading, me.ids()], ['', start]);
  await me.settle();
});

for (const where of ['empty title', 'open text']) {
  test('a picture with blank text on the ' + where + ' goes in once, and one Undo takes it away', async (t) => {
    const title = where === 'empty title', me = await page(t, title ? createNewPage() : startPage());
    const start = me.ids(), at = title ? 1 : 2;
    if (title) await me.key('Escape');
    else if (where === 'open text') await me.open('p1');
    else { me.editor.focusBlock('p1'); await quiet(); }
    const before = me.caret();
    equal(await me.paste([], ''), false);
    if (!title) {
      equal(await me.paste([], 'Words'), false);
      equal(await me.paste([file()], 'Words'), false, 'same as words alone, left to the browser');
    }
    deepEqual(me.caret(), before);
    equal(await me.paste([file()], title ? ' \n\t' : ''), true);
    const added = me.ids()[at];
    deepEqual([me.ids(), me.holds(added), me.given], [start.toSpliced(at, 0, added), true, []]);
    me.undo();
    await quiet();
    deepEqual(me.ids(), start);
    await me.settle();
  });
}

for (const [columns, words] of /** @type {[boolean, string][]} */ ([[false, ''], [true, 'At dusk']])) {
  test(`drop on image or ${words ? 'typed' : 'blank'} draft below it, ${columns ? 'columns' : 'stacked'}`, async (t) => {
    const section = startPage(), { p1, img } = section.layout.frames.wide.places;
    if (columns) {
      p1.area = [4, 1, 9, 12];
      img.area = [4, 13, 9, 24];
    }
    const me = await page(t, section), first = me.block('img');
    me.replaces();
    for (const replace of [true, false]) {
      const start = me.ids(), at = start.indexOf('img') + 1;
      await me.open('img');
      await me.key('Enter');
      const draft = me.box(), image = draft.closest('[data-block-id]').querySelector('img');
      equal(draft.dataset.draft, '');
      ok(image);
      if (words) await me.type(words);
      await me.drop(replace ? image : draft);
      const [next, after] = me.ids().slice(at);
      deepEqual(me.given, ['img']);
      equal(me.holds(replace ? 'img' : words ? after : next), true);
      if (!replace) deepEqual(me.block('img'), first);
      if (words) equal(me.block(next).text, words);
      me.undo();
      await quiet();
      deepEqual(me.ids(), words ? start.toSpliced(at, 0, next) : start);
      deepEqual(me.block('img'), first);
      if (words) equal(me.block(next).text, words);
    }
    await me.settle();
  });
}

test('with a paragraph chosen it comes below it, and a chosen picture is replaced', async (t) => {
  const me = await page(t), start = me.ids();
  me.editor.focusBlock('p1');
  await quiet();
  equal(await me.paste(), true);
  const [, , added] = me.ids();
  deepEqual([me.ids(), me.holds(added), me.given], [start.toSpliced(2, 0, added), true, []]);
  me.editor.focusBlock('img');
  await quiet();
  await me.paste();
  deepEqual([me.ids().length, me.given], [start.length + 1, ['img']]);
  await me.settle();
});

test('in the middle of a sentence the words are put in the page first, as a step of their own', async (t) => {
  const me = await page(t), start = me.ids(), { text } = me.block('p1');
  await me.open('p1');
  await me.type(' and');
  await me.paste();
  const added = me.ids()[2];
  deepEqual([me.block('p1').text, me.ids(), me.holds(added)], [`${text} and`, start.toSpliced(2, 0, added), true]);
  me.undo();
  await quiet();
  deepEqual([me.block('p1').text, me.ids()], [`${text} and`, start], 'one Undo takes the picture');
  me.undo();
  await quiet();
  equal(me.block('p1').text, text, 'and the next one the words');
  await me.settle();
});

test('an open caption is a text: its picture stays, and the new one comes below', async (t) => {
  const me = await page(t), start = me.ids(), { src, caption = '' } = me.block('img');
  await me.open('img');
  equal(me.box().getAttribute('aria-label'), 'Image caption');
  await me.type(' at dusk');
  await me.paste();
  const at = start.indexOf('img') + 1, added = me.ids()[at];
  deepEqual([me.block('img').src, me.block('img').caption], [src, `${caption} at dusk`.trim()]);
  deepEqual([me.ids(), me.holds(added), me.given], [start.toSpliced(at, 0, added), true, []]);
  await me.settle();
});

for (const words of ['New words', '']) {
  const where = words ? 'it comes below that one' : 'with no words it comes below the text before';
  test(`in a new paragraph ${where}`, async (t) => {
    const me = await page(t), start = me.ids();
    await me.open('p1');
    await me.key('Enter');
    equal(me.box().dataset.draft, '', 'it has no block yet');
    await me.type(words);
    await me.paste();
    const [, , next, after] = me.ids(), added = words ? after : next;
    equal(me.holds(added), true);
    if (words) equal(me.block(next).text, words);
    equal(me.ids().length, start.length + (words ? 2 : 1));
    await me.settle();
  });
}

test('words an app says no to stay in their box, and no picture is put in', async (t) => {
  const me = pictures(t, await asks(t)), start = me.ids();
  await me.open('p1');
  await me.type(' kept');
  me.fail('refused');
  const pasted = me.paste();
  await me.later(20);
  await me.answer();
  await pasted;
  deepEqual([me.ids(), me.given, me.waiting()], [start, [], 0]);
  equal(doc.querySelector(TEXT)?.value, 'Another paragraph kept');
  me.said(WORDS.busy);
  me.fail('');
});

test('what can’t be pasted is answered, and changes nothing', async (t) => {
  const me = await page(t), start = structuredClone(me.editor.section);
  const same = () => deepEqual([me.editor.section, me.given], [start, []]);
  me.editor.focusBlock('p1');
  await quiet();
  await me.paste([file(), file('two.png')]);
  me.said(WORDS.oneOnly);
  equal(await me.paste([file(), file('two.png')], ''), true);
  me.said(WORDS.oneOnly);
  same();
  me.editor.setAttribute('readonly', '');
  await me.paste();
  me.said(WORDS.locked);
  equal(await me.paste([file()], '\n'), true);
  me.said(WORDS.locked);
  same();
  me.editor.removeAttribute('readonly');
  const box = doc.body.appendChild(doc.createElement('input'));
  box.focus();
  await quiet();
  equal(await me.paste(), true);
  me.said(WORDS.choose);
  equal(await me.paste([file()], 'Words'), false);
  equal(await me.paste([file()], ''), true);
  me.said(WORDS.choose);
  same();
  await me.open('p1');
  equal(await me.paste([file()], 'words'), false, 'words with a picture are the browser’s to paste');
  ok(doc.querySelector(TEXT), 'and the text stays open');
  same();
  await me.settle();
});

test('the block a picture follows, once its text is closed', () => {
  equal(belowWords('b', ['a', 'b', 'c'], ['a', 'b', 'c']), 'b');
  equal(belowWords('b', ['a', 'b', 'c'], ['a', 'b', 'new', 'more', 'c']), 'more');
  equal(belowWords('c', ['a', 'b', 'c'], ['a', 'b', 'c', 'new']), 'new');
  equal(belowWords('b', ['a', 'b', 'c'], ['a', 'c']), 'a', 'an emptied paragraph went');
  equal(belowWords('a', ['a', 'b'], ['b']), 'b', 'and the first one');
});
