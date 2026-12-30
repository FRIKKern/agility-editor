// A photo so full of detail that 120 KB would show takes up to 240 KB, however it is shaped or named. On a page that is
// getting full it takes the room that is left, and the panel says that it lost detail; with no room it is refused.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { PAGE_FULL, PAGE_TIGHT } from '../src/chrome/image-file.js';
import { MAX_DRAFT_BYTES } from '../src/model/draft-size.js';
import { until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { openPhotoTab } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

// [the room left on the page, the least and the most the photo may take, what the panel says]
for (const [room, least, most, words] of /** @type {const} */ ([[900000, 120001, 240000, ''],
  [150000, 72001, 96000, PAGE_TIGHT],
  [70000, 0, 0, PAGE_FULL]])) {
  test(`a very detailed photo with room for ${room} bytes`, { timeout: 120000, skip: !findChrome() }, async (t) => {
    const tab = await openPhotoTab(t, (section) => {
      const figure = section.blocks.find(({ id }) => id === 'img');
      const fill = MAX_DRAFT_BYTES - room - JSON.stringify(section).length - 1000;
      section.blocks.push({ ...figure, id: 'full', src: `data:image/png;base64,${'A'.repeat(fill - fill % 4)}` });
    });
    const { draft, saved, select, choose, said, settled, shot } = tab;
    const [photo] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.93, width: 3024, height: 4032,
      seed: 30, grain: 16 }]);
    const start = await draft();
    await select('img');
    await choose('leaves.jpg', photo);
    await until(async () => {
      const now = await said();
      return now.includes('as a smaller copy: ') || now.includes(PAGE_FULL);
    }, 'the photo to be ready', 30000);
    await settled();
    const { src } = await saved(), size = Buffer.from(src.split(',')[1] ?? '', 'base64').length;
    console.log(`room ${room}: ${photo.length} -> ${size}`);
    await shot(`detailed-${room}`);
    for (const sentence of [PAGE_TIGHT, PAGE_FULL]) {
      equal((await said()).includes(sentence), sentence === words, `${await said()}`);
    }
    if (!most) return deepEqual((await draft()).section, start.section, 'nothing changes');
    ok(src.startsWith('data:image/jpeg'), 'an email can show it');
    ok(size >= least && size <= most, `${size} bytes`);
    ok(JSON.stringify(await draft()).length <= MAX_DRAFT_BYTES, 'the limit is the same');
  });
}
