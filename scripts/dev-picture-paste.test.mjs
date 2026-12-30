// A picture pasted while the author writes, in the real editor and with the browser's own clipboard: in an open
// caption, in a new paragraph, in a field of the panel, on a locked page, two at once, and together with words. And one
// dropped in a new paragraph. The ordinary drop and paste are in dev-picture-drop.test.mjs.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { shortOf } from '../src/chrome/said-fit.js';
import { WORDS } from '../src/element/picture-drop.js';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { block, dragger } from '../test-support/drag-file.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { ALT, openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 180000, skip: !findChrome() }, TEXT = '[data-slot=agility-text]';

/** @param {import('node:test').TestContext} t @param {number} [width] */
async function open(t, width = 1440) {
  const tab = await openPhotoTab(t, undefined, width), { evaluate, draft, saved, settled, send } = tab;
  const drag = await dragger(t, tab), { ids, note } = drag, { press } = keyboard(tab);
  const [png] = await drawPhotos(tab.port, [{ type: 'image/png', width: 300, height: 200, seed: 90 }]);
  const start = (await draft()).section, order = /** @type {string[]} */ (await ids());
  return { ...tab, ...drag, press, png, start, order,
    /** Opens the text of a block. @param {string} id */
    async write(id) {
      await evaluate(`${EDITOR}.focusBlock('${id}')`);
      await press('Enter');
      await until(() => evaluate(`Boolean(${query(TEXT)})`), 'the open text');
    },
    type: (/** @type {string} */ text) => send('Input.insertText', { text }),
    /** Waits for `more` new blocks, the last of them the picture, right below `id`. Gives their ids.
     * @param {string} id @param {number} [more] @returns {Promise<string[]>} */
    async landed(id, more = 1) {
      await until(async () => (await ids()).length === order.length + more, 'the new picture');
      const at = order.indexOf(id) + 1, added = (await ids()).slice(at, at + more);
      deepEqual(await ids(), order.toSpliced(at, 0, ...added));
      const picture = added.at(-1);
      await until(async () => /^data:image\//.test((await saved(picture))?.src ?? ''), 'the picture in it', 30000);
      await settled();
      return added;
    },
    /** What is said, whole or in fewer words, and the page is as it was. @param {string} words */
    async answered(words) {
      await until(async () => [words, shortOf(words)].includes(await note()), words);
      deepEqual((await draft()).section, start);
    },
    /** Pastes these files at once, where the author is. @param {number} many */
    pasteFiles: (many) => evaluate(`(() => {
      const data = new DataTransfer();
      for (let n = 0; n < ${many}; n++) data.items.add(new File(['x'], n + '.png', { type: 'image/png' }));
      document.activeElement.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    })()`) };
}

test('in an open caption the picture stays, and the new one comes below it', OPTIONS, async (t) => {
  const { saved, write, type, paste, png, landed, shot } = await open(t);
  const { src } = await saved();
  await write('img');
  await type(' at dusk');
  await paste(png);
  await landed('img');
  equal((await saved()).src, src);
  match((await saved()).caption, / at dusk$/);
  await shot('pasted-in-caption');
});

for (const width of [1440, 390]) {
  test(`in a new paragraph the picture comes below its words, at ${width}`, OPTIONS, async (t) => {
    const { saved, write, press, type, paste, png, landed, shot } = await open(t, width);
    await write('p1');
    await press('Enter');
    await type('A line of its own');
    await paste(png);
    const [line] = await landed('p1', 2);
    equal((await saved(line)).text, 'A line of its own');
    await shot('pasted-in-new-paragraph');
  });
}

test('in a new paragraph with nothing written it comes below the text before it', OPTIONS, async (t) => {
  const { write, press, paste, png, landed } = await open(t);
  await write('p1');
  await press('Enter');
  await paste(png);
  await landed('p1');
});

test('a picture dropped while a new paragraph is open comes below it, and is one step', OPTIONS, async (t) => {
  const { evaluate, over, drop, draft, saved, settled, write, press, type, png, landed, ids, shot } = await open(t);
  await write('p1');
  await press('Enter');
  await type('A line of its own');
  await over([['shot.png', png]], block('p1'));
  await drop();
  const [line] = await landed('p1', 2), now = await ids();
  equal((await saved(line)).text, 'A line of its own');
  await shot('dropped-below-new-paragraph');
  equal(await evaluate(`${EDITOR}.undo()`), true);
  await settled();
  deepEqual((await draft()).section.blocks.map((/** @type {any} */ { id }) => id), now.toSpliced(3, 1));
});

test('what can’t be pasted is answered, and changes nothing', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, paste, pasteFiles, png, answered, select } = tab;
  await evaluate(`${EDITOR}.focusBlock('p1')`);
  await pasteFiles(2);
  await answered(WORDS.oneOnly);
  await evaluate(`${EDITOR}.setAttribute('readonly', '')`);
  await paste(png);
  await answered(WORDS.locked);
  await evaluate(`${EDITOR}.removeAttribute('readonly')`);
  await evaluate(`${EDITOR}.select([])`);
  await paste(png);
  await answered(WORDS.choose);
  // The search box of + Block and the like: a box for words that is not one of the picture's own.
  await select('img');
  await evaluate(`document.body.append(Object.assign(document.createElement('input'), { id: 'own' }))`);
  await evaluate(`${EDITOR}.select(['img'])`);
  await evaluate(`${query('#own')}.focus()`);
  await paste(png);
  await answered(WORDS.choose);
});

for (const words of [' from the clipboard', 'image.png']) {
  const named = words === 'image.png';
  // The browser calls copied pixels image.png, so that is a picture that comes with its own name, as from Finder.
  const what = named ? 'its name, and goes' : 'words';
  test(`copied together with a picture, “${words.trim()}” is ${what}`, OPTIONS, async (t) => {
    const { evaluate, write, paste, png, ids, order, send, settled, press, saved } = await open(t);
    await write('p1');
    await paste(png); // gives the page the clipboard, and is taken back
    await until(async () => (await ids()).length > order.length, 'the new picture');
    await until(() => evaluate(`document.activeElement === ${query(ALT)}`), 'its description', 30000);
    await settled();
    const now = await ids(), { text } = await saved('p1');
    await evaluate(`(async () => {
      const blob = await (await fetch('data:image/png;base64,${png.toString('base64')}')).blob();
      const words = new Blob(['${words}'], { type: 'text/plain' });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob, 'text/plain': words })]);
    })()`);
    await write('p1');
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'v', code: 'KeyV', commands: ['Paste'] });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV' });
    if (named) {
      await until(async () => (await ids()).length > now.length, 'the picture', 30000);
      await settled();
      equal((await saved('p1')).text, text, 'without its name');
      equal(await evaluate(`${EDITOR}.undo()`), true);
      await settled();
      equal((await saved('p1')).text, text);
    } else {
      await until(() => evaluate(`${query(TEXT)}?.value.endsWith('${words}')`), 'the words in the text');
      await press('Escape');
      await settled();
      equal((await saved('p1')).text, text + words);
    }
    deepEqual(await ids(), now, named ? 'one Undo takes it' : 'no picture came with them');
  });
}
