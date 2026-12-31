// In the real editor: what happens to a chosen photo when the author goes on working while it is made ready or while
// the page is being saved, and what the browser is spared or must keep: far too many pixels, a very tall picture, and a
// moving one with camera data.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { tooManyPixels } from '../src/chrome/image-file.js';
import { readPicture } from '../src/model/picture-file.js';
import { MAX_DRAFT_BYTES } from '../src/model/draft-size.js';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { CAMERA, drawPhotos, exif } from '../test-support/photo-files.mjs';
import { ALT, CAPTION, openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 240000, skip: !findChrome() };
const large = { type: 'image/jpeg', quality: 0.93, width: 4032, height: 3024 };
const small = { type: 'image/jpeg', quality: 0.7, width: 300, height: 200 };
/** A small JPEG as the page stores it. @param {Buffer} file */
const url = (file) => `data:image/jpeg;base64,${Buffer.from(readPicture(file)?.clean ?? []).toString('base64')}`;

/** Edits the heading and holds that save until `window.release()`. @param {(js: string) => Promise<any>} evaluate */
async function holdSave(evaluate) {
  await evaluate(`(() => {
    const send = window.fetch;
    window.sent = [];
    window.fetch = async (to, init) => {
      if (to === '/api/draft' && init?.method === 'PUT') {
        window.sent.push(init.body);
        if (window.sent.length === 1) await new Promise((go) => { window.release = go; });
      }
      return send(to, init);
    };
    ${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Held' } });
  })()`);
  await until(() => evaluate(`Boolean(window.release) && ${EDITOR}.getAttribute('draft-saving') === 'save'`),
    'the held save');
}

test('the last file chosen wins, and during a save each one is taken at once', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, saved, select, choose, settled } = tab;
  const [slow, quick, other, early] = await drawPhotos(tab.port, [{ ...large, seed: 40 }, { ...small, seed: 41 },
    { ...small, seed: 42 }, { ...small, seed: 48 }]);
  const start = await saved();
  await select('img');
  await choose('slow.jpg', slow);
  await choose('quick.jpg', quick);
  await until(async () => (await saved()).src === url(quick), 'the second file');
  await setTimeout(5000);
  equal((await saved()).src, url(quick), 'the first never comes after it');

  // Hold a save and choose twice.
  await holdSave(evaluate);
  const shows = (/** @type {Buffer} */ file) => until(() => evaluate(`${EDITOR}.section.blocks
    .find(({ id }) => id === 'img').src === ${JSON.stringify(url(file))}`), 'the picture on the page');
  await choose('early.jpg', early);
  await shows(early);
  await choose('other.jpg', other);
  await shows(other);
  equal((await saved()).src, url(quick), 'the save in between is still held');
  await evaluate('window.release()');
  await until(async () => (await saved()).src === url(other), 'the last file, in the next save');
  await setTimeout(3000);
  equal((await saved()).src, url(other));
  await settled();
  const undo = async (/** @type {string} */ src) => {
    equal(await evaluate(`${EDITOR}.undo()`), true);
    await until(async () => (await saved()).src === src, 'one step back');
    await settled();
  };
  await undo(url(early));
  await undo(url(quick));
  equal(await evaluate(`${EDITOR}.undo()`), true, 'the heading');
  await settled();
  await undo(start.src);
  deepEqual(await saved(), start);
});

test('a photo added during a save, and words written meanwhile, are both in the next save', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, saved, select, choose, send, settled, draft } = tab;
  const [photo] = await drawPhotos(tab.port, [{ ...large, seed: 49 }]);
  const start = await saved();
  await select('img');
  await holdSave(evaluate);
  await choose('market.jpg', photo);
  const onPage = `${EDITOR}.section.blocks.find(({ id }) => id === 'img')`;
  await until(() => evaluate(`${onPage}.src.startsWith('data:image/jpeg')`), 'the photo on the page', 30000);
  await until(() => evaluate(`document.activeElement === ${query(ALT)}`), 'the empty description');
  await send('Input.insertText', { text: 'A market by the hills' });
  await evaluate(`${query(CAPTION)}.focus(); ${query(CAPTION)}.select()`);
  await send('Input.insertText', { text: 'Saturday' });
  await evaluate(`${query(CAPTION)}.blur()`);
  await until(() => evaluate(`${onPage}.caption === 'Saturday'`), 'the words on the page');
  const page = await evaluate(`${EDITOR}.section`);
  deepEqual(await saved(), start, 'the first save is still held');
  await evaluate('window.release()');
  await until(async () => JSON.stringify((await draft()).section) === JSON.stringify(page), 'all of it saved');
  await settled();
  const { src, alt, caption } = await saved();
  deepEqual([src.startsWith('data:image/jpeg'), alt, caption], [true, 'A market by the hills', 'Saturday']);
  equal((await saved('h1')).heading, 'Held');
  // What was sent: the held edit alone, then everything after it.
  deepEqual(await evaluate(`window.sent.map((body) => JSON.parse(body).section.blocks
    .find(({ id }) => id === 'img').src.startsWith('data:'))`), [false, true]);
  await tab.reload();
  deepEqual(await evaluate(`${EDITOR}.section`), page);
});

test('a description and caption written while the photo is made ready are its own', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, saved, select, choose, send, settled } = tab;
  const [slow] = await drawPhotos(tab.port, [{ ...large, height: 5000, seed: 43, grain: 16 }]);
  const start = await saved();
  await select('img');
  await choose('slow.jpg', slow);
  for (const [field, text] of [[ALT, 'Two houses by a hill'], [CAPTION, 'At noon']]) {
    await evaluate(`${query(field)}.focus(); ${query(field)}.select()`);
    await send('Input.insertText', { text });
  }
  await evaluate(`${query(CAPTION)}.blur()`);
  await until(async () => (await saved()).src !== start.src, 'the photo', 30000);
  await settled();
  await until(async () => (await saved()).caption === 'At noon', 'the caption');
  equal((await saved()).alt, 'Two houses by a hill');
});

test('two large photos at once share the room that is left, and the page is saved', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t, (section) => {
    const at = section.blocks.findIndex(({ id }) => id === 'img'), figure = section.blocks[at];
    section.blocks.splice(at + 1, 0, { ...figure, id: 'two' });
    const fill = MAX_DRAFT_BYTES - 480000 - JSON.stringify(section).length - 1000;
    section.blocks.push({ ...figure, id: 'full', src: `data:image/png;base64,${'A'.repeat(fill - fill % 4)}` });
  });
  const { evaluate, draft, saved, select, choose, settled } = tab;
  const detailed = { ...large, width: 3024, height: 4032, grain: 16 };
  const files = await drawPhotos(tab.port, [{ ...detailed, seed: 30 }, { ...detailed, seed: 31 }]);
  await select('img');
  await choose('one.jpg', files[0]);
  await select('two');
  await choose('two.jpg', files[1]);
  const photo = async (/** @type {string} */ id) => (await saved(id)).src.startsWith('data:image/jpeg');
  await until(async () => await photo('img') && await photo('two'), 'both photos', 60000);
  await settled();
  const page = await draft(), bytes = JSON.stringify(page).length;
  ok(bytes <= MAX_DRAFT_BYTES, `${bytes} bytes`);
  const sizes = [(await saved('img')).src.length, (await saved('two')).src.length].sort((a, b) => a - b);
  console.log(`together: ${sizes.map((size) => Math.round(size * 0.75))}`);
  ok(sizes[1] > 200000 && sizes[0] < 170000, 'one has its room, the other what was left');
  deepEqual(await evaluate(`${EDITOR}.section`), page.section, 'what the author sees is what is saved');
});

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
