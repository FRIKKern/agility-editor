// A photo dropped where there is no picture, in the real editor: it lands under the words just written, block and photo
// are one step, and one that can't go in leaves the page as it was, byte for byte, with the reason in the bar.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { block, dragger, holdSave } from '../test-support/drag-file.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { ALT, openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 180000, skip: !findChrome() };
const PHOTO = { type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200 };
const JPEG = /^data:image\/jpeg/;

/** @param {import('node:test').TestContext} t @param {number} [width] */
async function open(t, width) {
  const tab = await openPhotoTab(t, undefined, width), drag = await dragger(t, tab), { evaluate, draft } = tab;
  const photos = await drawPhotos(tab.port, [{ ...PHOTO, seed: 90 }, { ...PHOTO, seed: 91 }]);
  const start = (await draft()).section;
  const pictures = async () => (await draft()).section.blocks.filter(({ id, src }) =>
    !start.blocks.some((/** @type {any} */ was) => was.id === id) && JPEG.test(src));
  return {
    ...tab, ...drag, photos, start, pictures,
    /** What stands in the bar, all of it. */
    bar: () => evaluate(`document.querySelector('[data-slot=agility-said-line]').innerText`),
    /** Photos aren't opened until `window.openNow()`. */
    hold: () => evaluate(`(() => { const decode = HTMLImageElement.prototype.decode, make = createImageBitmap;
      const gate = new Promise((done) => { window.openNow = () => { done(); return true; }; });
      HTMLImageElement.prototype.decode = async function () { await gate; return decode.call(this); };
      window.createImageBitmap = async (...of) => { await gate; return make(...of); }; })()`),
    async land(/** @type {string} */ where, /** @type {string} */ name, /** @type {Buffer} */ photo) {
      await drag.over([[name, photo]], where, 0.5, 0.9);
      await drag.drop();
    },
  };
}

for (const width of [1440, 390]) {
  test(`below a paragraph just written after another, where the line showed, at ${width}`, OPTIONS, async (t) => {
    const tab = await open(t, width), { evaluate, send, land, photos, ids, pictures, settled } = tab;
    const { press } = keyboard(tab);
    await evaluate(`${EDITOR}.focusBlock('p1')`);
    await press('Enter');
    await press('End');
    await press('Enter');
    await until(() => evaluate("Boolean(document.querySelector('[data-slot=agility-text]'))"), 'the new paragraph');
    await send('Input.insertText', { text: 'Written just now.' });
    await land(block('p1'), 'a.jpg', photos[0]);
    await until(async () => (await pictures()).length === 1, 'the photo', 30000);
    await settled();
    const all = await evaluate(`${EDITOR}.section.blocks.slice(0, 4).map(({ id, type, text }) => id === 'p1' ? id
      : text ?? type)`);
    deepEqual(all, ['heading', 'p1', 'Written just now.', 'figure'], `${await ids()}`);
  });
}

test('one that can’t be opened, or whose block is deleted meanwhile, leaves the page as it was', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, draft, land, photos, bar, hold, start, settled } = tab;
  await land(block('p1'), 'broken.png', Buffer.from('not a picture'));
  await until(async () => /could not be opened|not an image/.test(await bar()), 'the reason');
  deepEqual((await draft()).section, start);
  equal(await evaluate(`${EDITOR}.undo()`), false, 'nothing to take back');

  await hold();
  await land(block('p1'), 'a.jpg', photos[0]);
  await until(async () => /Getting “a\.jpg” ready/.test(await bar()), 'that it is on its way');
  deepEqual(await evaluate(`${EDITOR}.section`), start, 'no empty block');
  await evaluate(`${EDITOR}.select(['p1']), ${EDITOR}.deleteBlock()`);
  await settled();
  const without = (await draft()).section;
  await evaluate('window.openNow()');
  await until(async () => /“a\.jpg” was not added/.test(await bar()), 'that it is not added');
  deepEqual((await draft()).section, without);
});

test('during a save, two below one block, in the order they were dropped; each is one Undo', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, land, photos, hold, bar, pictures, draft, settled } = tab;
  await hold();
  await holdSave(evaluate);
  await land(block('p1'), 'one.jpg', photos[0]);
  await land(block('p1'), 'two.jpg', photos[1]);
  await until(async () => /Getting 2 pictures ready/.test(await bar()), 'both');
  await evaluate('window.openNow()');
  await until(() => evaluate(`${EDITOR}.section.blocks.filter(({ src }) => /^data:image.jpeg/.test(src)).length === 2`),
    'both on the page', 60000);
  await evaluate('window.release()');
  await settled();
  await until(async () => (await pictures()).length === 2, 'both saved');
  const page = (await draft()).section, at = page.blocks.findIndex(({ id }) => id === 'p1');
  const [one, two] = page.blocks.slice(at + 1, at + 3).map(({ src }) => src);
  ok(JPEG.test(one) && JPEG.test(two) && one !== two);
  equal(await evaluate(`${EDITOR}.undo()`), true);
  const left = await evaluate(`${EDITOR}.section.blocks.filter(({ src }) => /^data:image.jpeg/.test(src))
    .map(({ src }) => src)`);
  deepEqual(left, [one], 'the last one goes first');
});

test('Reset meanwhile takes it away, and leaving asks while it is on its way', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, land, photos, hold, bar, ids, settled } = tab;
  const asks = () => evaluate(`!dispatchEvent(new Event('beforeunload', { cancelable: true }))`);
  await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } })`);
  await settled();
  equal(await asks(), false);
  await hold();
  await land(block('p1'), 'a.jpg', photos[0]);
  await until(async () => /Getting/.test(await bar()), 'that it is on its way');
  equal(await asks(), true);
  await resetPage(evaluate, tab.click);
  await settled();
  const order = await ids();
  await evaluate('window.openNow()');
  await until(() => evaluate(`/“a.jpg” was not added/.test(document.getElementById('reset-status').textContent)`),
    'why it is not there');
  deepEqual(await ids(), order);
  equal(await asks(), false);
});

test('its description is next, and an author who has gone on to something else stays there', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, land, photos, hold, bar, click, pictures } = tab;
  await hold();
  await land(block('p1'), 'a.jpg', photos[0]);
  await evaluate(`${query(block('h1'))}.scrollIntoView({ block: 'center' })`);
  await click(block('h1'));
  await evaluate('window.openNow()');
  await until(async () => (await pictures()).length === 1, 'the photo', 30000);
  match(await bar(), /“a\.jpg” is on the page now/);
  deepEqual(await evaluate(`${EDITOR}.selected`), ['h1']);
  await land(block('p1'), 'b.jpg', photos[1]);
  await until(() => evaluate(`document.activeElement === ${query(ALT)}`), 'its description', 30000);
});
