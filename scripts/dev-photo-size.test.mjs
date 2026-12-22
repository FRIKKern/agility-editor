// A photo straight from the phone or the web lands on the page: made smaller in the browser, the right way up, in its
// own proportions, see-through where it was, without the camera's data, and with no loss an author can see at the
// size it is shown on a sharp screen. The photos are drawn here (test-support/photo-files.mjs).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_HIDES } from '../src/chrome/image-file.js';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { CAMERA, comparePictures, drawPhotos, fromPhone, PLACE } from '../test-support/photo-files.mjs';
import { openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const IMG = 'bp-agility [data-block-id=img] img';
const UPRIGHT = ['red', 'green', 'blue', 'yellow'];
const wide = { width: 4032, height: 3024 }, tall = { width: 3024, height: 4032 };
/** @type {{ name: string, type: string, quality?: number, seed: number, width: number, height: number,
 *   turned?: boolean, turn?: number, clear?: boolean, grain?: number }[]} */
const PHOTOS = [
  { name: 'phone-landscape.jpg', type: 'image/jpeg', quality: 0.93, seed: 1, ...wide, turn: 1 },
  { name: 'phone-portrait.jpg', type: 'image/jpeg', quality: 0.95, seed: 2, ...tall, turned: true, turn: 6 },
  { name: 'see-through.png', type: 'image/png', seed: 4, ...wide, clear: true, grain: 0 },
  { name: 'from-the-web.webp', type: 'image/webp', quality: 0.95, seed: 5, ...wide, grain: 6 },
];

test('a 12-megapixel photo of each kind lands on the page and looks as it did', {
  timeout: 300000, skip: !findChrome(),
}, async (t) => {
  const tab = await openPhotoTab(t);
  const { evaluate, saved, select, choose, said, shot, keep } = tab;
  const files = (await drawPhotos(tab.port, PHOTOS)).map((bytes, i) =>
    PHOTOS[i].turn ? fromPhone(bytes, PHOTOS[i].turn) : bytes);
  await evaluate(`window.comparePictures = ${comparePictures}; 0`);
  await tab.view(1440, 2);
  await select('img');
  const table = [];
  for (const [i, { name, type, width, height, clear }] of PHOTOS.entries()) {
    const before = (await saved()).src, start = performance.now();
    await choose(name, files[i]);
    let working = false;
    await until(async () => {
      working ||= (await said()).includes(`Getting “${name}” ready`);
      return (await saved()).src !== before;
    }, `${name} on the page`, 60000);
    const took = Math.round(performance.now() - start), stood = await tab.longest();
    ok(working, 'the panel says what it is doing meanwhile');
    await tab.settled();
    const { src } = await saved(), kind = /^data:([^;]+)/.exec(src)?.[1];
    const bytes = Buffer.from(src.split(',')[1], 'base64');
    await until(() => evaluate(`${query(IMG)}?.complete && ${query(IMG)}.currentSrc.length === ${src.length}`),
      'the picture drawn');
    const shown = await evaluate(`Math.round(${query(IMG)}.getBoundingClientRect().width * devicePixelRatio)`);
    const original = `data:${type};base64,${files[i].toString('base64')}`;
    const pair = JSON.stringify({ original, stored: src, shown });
    const seen = await evaluate(`comparePictures(${pair})`);
    await keep(`pair-${name}.jpg`, seen.sheet);
    table.push({ name, from: files[i].length, to: bytes.length, kind, stored: `${seen.width}×${seen.height}`, shown,
      alike: +seen.alike.toFixed(3), worst: +seen.worst.toFixed(3), took, stood });
    console.log(JSON.stringify(table.at(-1)));

    ok(files[i].length > 2e6, `${name} is a full-size photo: ${files[i].length}`);
    ok(bytes.length <= 120000, `${name} takes ${bytes.length} bytes`);
    ok(Math.abs(seen.width / seen.height - width / height) < 0.002, `${name} keeps its proportions`);
    deepEqual(seen.corners, UPRIGHT, `${name} is the right way up and whole`);
    equal(seen.solid === 0, Boolean(clear), `${name} is see-through where it was`);
    for (const secret of ['Exif', CAMERA, PLACE]) equal(bytes.includes(secret), false, `${name} stores no ${secret}`);
    equal(kind, clear ? 'image/webp' : 'image/jpeg');
    equal((await said()).includes(MAIL_HIDES), kind === 'image/webp', 'and says when an email may not show it');
    ok(seen.width >= 1200, `${name} has pixels enough for a sharp screen: ${seen.width}`);
    ok(seen.alike > 0.86 && seen.worst > 0.7, `${name} looks as it did: ${seen.alike}, ${seen.worst}`);
    ok(stood < 1000, `the page never stood still for a second: ${stood} ms`);
    ok((await said()).includes('as a smaller copy'), 'and says what became of it');
    await evaluate(`${query(IMG)}.scrollIntoView({ block: 'start' })`);
    await shot(`photo-${i + 1}`);
  }
  // The same picture on a phone, in the shape the page gives it.
  await tab.view(390, 3);
  await evaluate(`${EDITOR}.select([]); ${query(IMG)}.scrollIntoView({ block: 'center' })`);
  const box = await evaluate(`(({ width, height }) => ({ width, height }))(${query(IMG)}.getBoundingClientRect())`);
  ok(box.width > 250 && box.width <= 390, `it fits a phone: ${box.width}`);
  ok(await evaluate(`getComputedStyle(${query(IMG)}).objectFit === 'cover'
    || Math.abs(${box.width / box.height} - ${query(IMG)}.naturalWidth / ${query(IMG)}.naturalHeight) < 0.02`),
  'never stretched');
  await shot('photo-phone');
});
