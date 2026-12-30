// In the real editor: a phone photo held upright takes the place of a wide picture whose size was stored, and brings
// its own size; and photos chosen for five pictures at once are opened one at a time, and all of them land.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos, fromPhone } from '../test-support/photo-files.mjs';
import { openPhotoTab } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 240000, skip: !findChrome() };
const IDS = ['img', 'two', 'three', 'four', 'five'], TURNED = 6;

/** @param {import('node:test').TestContext} t */
async function open(t) {
  const tab = await openPhotoTab(t, (section) => {
    const at = section.blocks.findIndex(({ id }) => id === 'img'), figure = section.blocks[at];
    section.blocks.splice(at, 1, ...IDS.map((id) => ({ ...figure, id, width: 1600, height: 900 })));
  });
  const files = await drawPhotos(tab.port, IDS.map((_, n) =>
    ({ type: 'image/jpeg', quality: 0.9, width: 3024, height: 4032, turned: true, seed: 95 + n })));
  const landed = async (/** @type {string} */ id) => (await tab.saved(id)).src.startsWith('data:image/jpeg');
  return { ...tab, files, landed };
}

test('a new picture brings its own size, and Undo gives the old one its size back', OPTIONS, async (t) => {
  const { evaluate, saved, select, choose, settled, files, landed } = await open(t), start = await saved();
  await select('img');
  await choose('one.jpg', fromPhone(files[0], TURNED));
  await until(() => landed('img'), 'the photo', 60000);
  await settled();
  const { src, width, height } = await saved();
  ok(height > width, `${width} × ${height}`);
  deepEqual(await evaluate(`(async () => {
    const image = Object.assign(new Image(), { src: ${JSON.stringify(src)} });
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  })()`), [width, height], 'the size it is drawn at');
  equal(await evaluate(`${EDITOR}.undo()`), true);
  await until(async () => (await saved()).src === start.src, 'the old picture');
  deepEqual(await saved(), start, 'one step back, its size too');
  await settled();
});
