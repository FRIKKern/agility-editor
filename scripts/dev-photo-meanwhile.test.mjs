// In the real editor: what happens to a chosen photo when the author goes on working while it is made ready or while
// the page is being saved, and what the browser is spared or must keep: far too many pixels, a very tall picture, and a
// moving one with camera data.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { tooManyPixels } from '../src/chrome/image-file.js';
import { until } from '../test-support/dev-editor-tab.mjs';
import { CAMERA, drawPhotos, exif } from '../test-support/photo-files.mjs';
import { openPhotoTab } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 240000, skip: !findChrome() };
const large = { type: 'image/jpeg', quality: 0.93, width: 4032, height: 3024 };
const small = { type: 'image/jpeg', quality: 0.7, width: 300, height: 200 };

test('far too many pixels, a very tall picture and a moving one with camera data', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, saved, select, choose, said, settled, longest } = tab;
  const [tall, one, two, png] = await drawPhotos(tab.port, [{ ...large, width: 700, height: 24000, seed: 44 },
    { ...small, type: 'image/webp', seed: 45 }, { ...small, type: 'image/webp', seed: 46 },
    { ...small, type: 'image/png', seed: 47 }]);
  const start = await saved();
  await select('img');
  png.writeUInt32BE(25000, 16);
  png.writeUInt32BE(25000, 20);
  await choose('huge.png', png);
  await until(async () => await said() === tooManyPixels('huge.png', 25000, 25000), 'the plain message', 3000);
  deepEqual(await saved(), start);

  await choose('tall.jpg', tall);
  await until(async () => (await saved()).src !== start.src, 'the tall picture', 30000);
  await settled();
  const stood = await longest(), before = (await saved()).src;
  console.log(`tall: ${tall.length} -> ${Math.round(before.length * 0.75)}, stood ${stood} ms`);
  ok(stood < 1000, `the page never stood still for a second: ${stood} ms`);

  const piece = (/** @type {string} */ name, /** @type {Buffer} */ data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32LE(data.length);
    return Buffer.concat([Buffer.from(name), size, data, Buffer.alloc(data.length % 2)]);
  };
  // A frame: no offset, 300 × 200, a tenth of a second, then the picture's own part.
  const frame = (/** @type {Buffer} */ file) => piece('ANMF', Buffer.concat([
    Buffer.from([0, 0, 0, 0, 0, 0, 43, 1, 0, 199, 0, 0, 100, 0, 0, 0]), file.subarray(file.indexOf('VP8 '))]));
  const parts = Buffer.concat([Buffer.from('WEBP'), piece('VP8X', Buffer.from([0x0a, 0, 0, 0, 43, 1, 0, 199, 0, 0])),
    piece('ANIM', Buffer.alloc(6)), frame(one), frame(two), piece('EXIF', exif(1))]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(parts.length);
  await choose('moving.webp', Buffer.concat([Buffer.from('RIFF'), size, parts]));
  await until(async () => (await saved()).src !== before, 'the moving picture');
  const { src } = await saved(), stored = Buffer.from(src.split(',')[1], 'base64');
  ok(src.startsWith('data:image/webp'));
  equal(stored.toString('latin1').split('ANMF').length, 3, 'both frames are there');
  for (const secret of ['EXIF', 'Exif', CAMERA]) equal(stored.includes(secret), false, secret);
  equal(await evaluate(`(async () => {
    const decoder = new ImageDecoder({ type: 'image/webp', data: await (await fetch(${JSON.stringify(src)})).blob()
      .then((blob) => blob.arrayBuffer()) });
    await decoder.tracks.ready;
    return decoder.tracks.selectedTrack.frameCount;
  })()`), 2, 'and it still moves');
});
