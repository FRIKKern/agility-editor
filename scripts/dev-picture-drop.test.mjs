// A picture file dragged in from the desktop, in the real editor: on a picture it takes its place, on or beside
// anything else it becomes a picture after that block, and the mark shows which before the author lets go. Nothing
// dropped is ever opened by the browser.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { block, dragger, holdSave, MARK } from '../test-support/drag-file.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { ALT, openPhotoTab, PANEL, query } from '../test-support/photo-tab.mjs';
import { WORDS } from '../src/element/picture-drop.js';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 180000, skip: !findChrome() };
const PHOTO = { type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200 };
const JPEG = /^data:image\/jpeg/;

for (const [width, scheme] of /** @type {const} */ ([[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']])) {
  test(`a dropped photo lands where the mark shows, at ${width} in ${scheme}`, OPTIONS, async (t) => {
    const tab = await openPhotoTab(t, undefined, width, scheme), { evaluate, draft, saved, settled, shot } = tab;
    const { over, drop, leave, ids, opened } = await dragger(t, tab);
    const [photo] = await drawPhotos(tab.port, [{ ...PHOTO, seed: 70 }]);
    const file = /** @type {[string, Buffer][]} */ ([['a.jpg', photo]]);
    const start = (await draft()).section, order = start.blocks.map((/** @type {any} */ { id }) => id);
    const at = order.indexOf('p1') + 1;
    const undo = async (/** @type {any} */ want) => {
      equal(await evaluate(`${EDITOR}.undo()`), true);
      await until(async () => JSON.stringify((await draft()).section) === JSON.stringify(want), 'one step back');
      await settled();
    };

    // On a picture: its own frame, and the same road as Choose image…
    deepEqual(await over(file, block('img')), ['replace', WORDS.replace]);
    await shot('drop-on-picture');
    await leave();
    await until(() => evaluate(`!${query(MARK)}`), 'the mark to go when the file is taken away');
    await over(file, block('img'));
    await drop();
    equal(await evaluate(`Boolean(${query(MARK)})`), false);
    await until(async () => JPEG.test((await saved()).src), 'the photo in its place', 30000);
    await settled();
    deepEqual([(await saved()).alt, await ids()], ['', order], 'its words are asked for, and no block is added');
    match(await tab.said(), /as a smaller copy/);
    equal(await evaluate(`document.activeElement === ${query(ALT)}`), true, 'and its description is next');
    await undo(start);

    // On text: a line under it, and a new picture there.
    deepEqual(await over(file, block('p1')), ['after', WORDS.after]);
    const [line, under] = await evaluate(`[${query(MARK)}, ${query(block('p1'))}].map((node) => {
      const box = node.getBoundingClientRect(); return [box.top, box.bottom, box.left, box.right]; })`);
    ok(Math.abs(line[0] - under[1]) < 2 && Math.abs(line[2] - Math.max(4, under[2])) < 2, 'the line is under the text');
    await shot('drop-on-text');
    await drop();
    await until(async () => (await ids()).length === order.length + 1, 'the new picture');
    const added = (await ids())[at];
    deepEqual(await ids(), order.toSpliced(at, 0, added));
    await until(async () => JPEG.test((await saved(added))?.src ?? ''), 'the photo in it', 30000);
    await settled();
    equal(await evaluate(`document.activeElement === ${query(ALT)}`), true, 'its description is next');
    await shot('dropped-on-text');
    const page = (await draft()).section;
    await tab.reload();
    deepEqual(await evaluate(`${EDITOR}.section`), page, 'the same page after a reload');
    equal(await evaluate(`${EDITOR}.undo()`), true, 'the photo');
    await settled();
    await undo(start);

    // Beside a picture, in the page's margin: after it, not in its place.
    if (width === 1440) {
      deepEqual(await over(file, block('img'), -0.1), ['after', WORDS.after]);
      await leave();
    }
    equal(await opened(), 0, 'the browser opened nothing');
  });
}

test('every other drop is answered, and changes nothing', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, draft, shot } = tab;
  const { over, drop, note, opened } = await dragger(t, tab);
  const [photo] = await drawPhotos(tab.port, [{ ...PHOTO, width: 300, height: 200, seed: 71 }]);
  const start = (await draft()).section, one = /** @type {any} */ ([['a.jpg', photo]]);
  await evaluate('window.alive = true');
  /** @param {any} what @param {string} where @param {RegExp | string} words */
  const answered = async (what, where, words) => {
    await over(what, where);
    await drop();
    await until(async () => typeof words === 'string' ? await note() === words : words.test(await note()), `${words}`);
    deepEqual([(await draft()).section, await opened(), await evaluate('window.alive')], [start, 0, true]);
  };
  await answered([['a.jpg', photo], ['b.jpg', photo]], block('img'), WORDS.several);
  await shot('drop-several');
  await answered([['notes.txt', Buffer.from('Words')]], block('p1'), /“notes\.txt” is not an image/);
  await answered([['shape.svg', Buffer.from('<svg/>')]], block('img'), /SVG files can’t be added/);
  await answered([['IMG_1.HEIC', Buffer.from('x')]], block('p1'), /HEIC photo/);
  await answered('https://example.org/a.png', block('img'), WORDS.link);
  await answered(one, '.top', WORDS.elsewhere);
  await evaluate(`${EDITOR}.focusBlock('p1')`); // a text has no picture fields
  await answered(one, PANEL, WORDS.elsewhere);
  for (const [name, value] of [['readonly', ''], ['draft-saving', 'load']]) {
    await evaluate(`${EDITOR}.setAttribute('${name}', '${value}')`);
    await answered(one, block('img'), WORDS.locked);
    await evaluate(`${EDITOR}.removeAttribute('${name}')`);
  }
});

test('on the panel’s picture fields and with a text open, both in the middle of a save', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, saved, select, settled, send, draft } = tab, { press } = keyboard(tab);
  const { over, drop, ids } = await dragger(t, tab);
  const [photo, other] = await drawPhotos(tab.port, [{ ...PHOTO, seed: 72 }, { ...PHOTO, seed: 73 }]);
  const start = (await draft()).section, src = (/** @type {string} */ id) => evaluate(
    `${EDITOR}.section.blocks.find((block) => block.id === ${JSON.stringify(id)})?.src ?? ''`);
  await select('img');
  await holdSave(evaluate);
  deepEqual(await over([['a.jpg', photo]], `${PANEL} [name=src]`), ['replace', WORDS.replace]);
  await drop();
  await until(async () => JPEG.test(await src('img')), 'the photo on the page', 30000);

  // The open text is finished first, as its own step, and the new picture follows its block.
  await evaluate(`${EDITOR}.focusBlock('h1')`);
  await press('Enter');
  await until(() => evaluate(`Boolean(document.querySelector('[data-slot=agility-text]'))`), 'the open text');
  await send('Input.insertText', { text: ' and more' });
  await over([['b.jpg', other]], block('h1'));
  await drop();
  await until(async () => (await ids()).length === 5, 'the new picture');
  const id = (await ids())[1];
  await until(async () => JPEG.test(await src(id)), 'the photo in it', 30000);
  deepEqual((await draft()).section, start, 'the save is still held');
  await evaluate('window.release()');
  await until(async () => (await ids()).length === (await draft()).section.blocks.length, 'the next save');
  await settled();
  equal((await saved('h1')).heading, 'Held and more');
  deepEqual((await draft()).section, await evaluate(`${EDITOR}.section`), 'all of it is saved');
});

test('a pasted picture goes below the chosen or the open text, or in the chosen picture', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, saved, draft, select, settled, send } = tab;
  const { paste, ids } = await dragger(t, tab), { press } = keyboard(tab);
  const [png] = await drawPhotos(tab.port, [{ type: 'image/png', width: 300, height: 200, seed: 74 }]);
  const start = (await draft()).section, order = await ids(), at = order.indexOf('p1') + 1;
  /** The new picture is stored below the paragraph, and its description is next. */
  const landed = async () => {
    await until(async () => (await ids()).length === order.length + 1, 'the new picture');
    const added = (await ids())[at];
    deepEqual(await ids(), order.toSpliced(at, 0, added));
    await until(async () => /^data:image\//.test((await saved(added))?.src ?? ''), 'the picture in it', 30000);
    await settled();
    equal(await evaluate(`document.activeElement === ${query(ALT)}`), true, 'its description is next');
  };
  const undo = async () => {
    equal(await evaluate(`${EDITOR}.undo()`), true);
    await settled();
  };
  await evaluate(`${EDITOR}.focusBlock('p1')`);
  await paste(png);
  await landed();
  // As after a drop: the picture itself, and then its block.
  await undo();
  await undo();
  await until(async () => JSON.stringify((await draft()).section) === JSON.stringify(start), 'the page as it was');

  await evaluate(`${EDITOR}.focusBlock('p1')`);
  await press('Enter');
  await until(() => evaluate(`Boolean(document.querySelector('[data-slot=agility-text]'))`), 'the open text');
  await send('Input.insertText', { text: ' and more' });
  await paste(png);
  await landed();
  match((await saved('p1')).text, / and more$/);
  await undo();
  await undo();
  match((await saved('p1')).text, / and more$/, 'the words are a step of their own');
  await undo();
  await until(async () => JSON.stringify((await draft()).section) === JSON.stringify(start), 'the page before them');

  await select('img');
  await evaluate(`${EDITOR}.focusBlock('img')`);
  await paste(png);
  await until(async () => /^data:image\/(?:png|jpeg)/.test((await saved()).src), 'the pasted picture', 30000);
  deepEqual([(await saved()).alt, await ids()], ['', order]);
});
