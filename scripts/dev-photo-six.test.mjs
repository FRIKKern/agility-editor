// Six ordinary photos fit on one page under the same 1 MiB limit, and the page saves, reloads, undoes and redoes
// exactly. When there is no room left, the editor says so and the page stays as it was.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DRAFT_BYTES } from '../src/model/draft-size.js';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos, fromPhone } from '../test-support/photo-files.mjs';
import { openPhotoTab } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const IDS = ['img', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const wide = { width: 4032, height: 3024 }, tall = { width: 3024, height: 4032 }, web = { width: 2400, height: 1600 };

test('six photos fit on one page, which reloads, undoes and redoes exactly', {
  timeout: 300000, skip: !findChrome(),
}, async (t) => {
  const tab = await openPhotoTab(t, (section) => {
    const at = section.blocks.findIndex(({ id }) => id === 'img'), figure = section.blocks[at];
    section.blocks.splice(at, 1, ...IDS.map((id) => ({ ...figure, id, src: undefined, alt: undefined,
      caption: `Photo ${id}` })));
  });
  const { evaluate, draft, saved, select, choose, said, settled, shot } = tab;
  const files = await drawPhotos(tab.port, [wide, tall, wide, web, tall, web, wide, tall].map((size, i) =>
    ({ ...size, seed: 10 + i, type: 'image/jpeg', quality: 0.93 })));
  const page = async () => (await draft()).section;
  const put = async (/** @type {number} */ i) => {
    await select(IDS[i]);
    await choose(`photo-${i + 1}.jpg`, fromPhone(files[i], 1));
    await until(async () => (await saved(IDS[i])).src || /MB\. Take|too big/.test(await said()), IDS[i], 60000);
    await settled();
    return (await saved(IDS[i])).src;
  };
  const start = await page(), steps = [start];
  for (let i = 0; i < 6; i++) {
    const src = await put(i);
    ok(src, `photo ${i + 1} of 6 fits: ${await said()}`);
    steps.push(await page());
    console.log(`photo ${i + 1}: ${files[i].length} -> ${Math.floor(src.length * 0.75)} bytes; the page is `
      + `${Buffer.byteLength(JSON.stringify(await draft()))} of ${MAX_DRAFT_BYTES}`);
  }
  // Two more: at the latest the second finds no room, and nothing on the page changes for it.
  let full = '', last = steps[6];
  for (let i = 6; i < 8 && !full; i++) {
    if (await put(i)) steps.push(last = await page());
    else full = await said();
  }
  match(full, /enough room left on this page.*Take another picture off/);
  deepEqual(await page(), last, 'the page is as it was');
  await shot('page-full');
  ok(Buffer.byteLength(JSON.stringify(await draft())) <= MAX_DRAFT_BYTES, 'the limit is the same');

  await tab.reload();
  deepEqual(await page(), last);
  deepEqual(await evaluate(`${EDITOR}.section`), last, 'the editor opens the same page');
  const walk = async (/** @type {'undo' | 'redo'} */ way, /** @type {any} */ want) => {
    await settled();
    equal(await evaluate(`${EDITOR}.${way}()`), true, way);
    await settled();
    await until(async () => JSON.stringify(await page()) === JSON.stringify(want), `${way} gives the exact page`);
  };
  for (let i = steps.length - 2; i >= 0; i--) await walk('undo', steps[i]);
  for (let i = 1; i < steps.length; i++) await walk('redo', steps[i]);
});
