// What a new picture does to the old one's words, and which files are left as they are. A description goes out with
// its picture and is asked for again, never written for the author; a caption stays and is marked; one Undo brings
// back the picture and its words, also after a reload. A drawing, a small picture and a moving one are stored as they
// were, and a file that is no picture changes nothing.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { ALT, button, CAPTION, openPhotoTab, PANEL, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const NOTES = `[...document.querySelectorAll('${PANEL} [data-slot=agility-picture-note]')]
  .filter((note) => note.checkVisibility()).map((note) => note.querySelector('p').textContent)`;

/** A drawing: flat shapes, no loss allowed. @param {number} size */
function drawing(size) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13), rows = Buffer.alloc((size * 3 + 1) * size, 255);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size, 4);
  header.set([8, 2], 8);
  for (let y = 0; y < size; y++) {
    rows[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) if ((x - y) % 40 === 0) rows.set([20, 60, 160], y * (size * 3 + 1) + 1 + x * 3);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
// Two frames, one pixel each, looping.
const MOVING = Buffer.from('47494638396101000100800000000000ffffff21ff0b4e45545343415045322e300301000000'
  + '21f90400640000002c000000000100010000020244010021f90400640000002c00000000010001000002024c01003b', 'hex');

for (const [width, scheme] of /** @type {const} */ ([[1440, 'light'], [390, 'dark']])) {
  test(`a new picture asks for its own words at ${width} in ${scheme}`, {
    timeout: 240000, skip: !findChrome(),
  }, async (t) => {
    const tab = await openPhotoTab(t, undefined, width, scheme);
    const { evaluate, saved, select, choose, said, settled, shot, click, send } = tab;
    const [photo, other] = await drawPhotos(tab.port, [6, 7].map((seed) =>
      ({ width: 1600, height: 1200, seed, type: 'image/jpeg', quality: 0.9 })));
    const press = async (/** @type {string} */ name) => {
      await evaluate(`${query(button(name))}.scrollIntoView({ block: 'center' })`);
      await click(button(name));
      await settled();
    };
    const become = async (/** @type {(img: any) => boolean} */ check, /** @type {string} */ what) => {
      await until(async () => check(await saved()), what, 30000);
      await settled();
    };
    const notes = async (/** @type {RegExp[]} */ want) => {
      await until(async () => (await evaluate(NOTES)).length === want.length, `${want.length} notes`);
      (await evaluate(NOTES)).forEach((/** @type {string} */ words, /** @type {number} */ i) => match(words, want[i]));
    };
    const start = await saved();
    ok(start.alt && start.caption, 'the starting picture has words of its own');
    await select('img');
    await notes([]);

    // A file that is no picture: plain words, and the old picture and its words stay.
    await choose('holiday.jpg', Buffer.from('Not a picture at all.'));
    await until(async () => /“holiday\.jpg” could not be opened/.test(await said()), 'the plain message');
    deepEqual(await saved(), start);
    await shot('no-picture');

    await choose('market.jpg', photo);
    await become(({ src }) => src !== start.src, 'the new picture');
    const swapped = await saved();
    deepEqual({ ...swapped, src: '' }, { ...start, src: '', alt: '' }, 'only the picture and its description change');
    await notes([/no description yet/, /written for the old picture/]);
    equal(await evaluate(`document.activeElement === ${query(ALT)} && ${query(ALT)}.value === ''`), true,
      'the empty description is ready to write in');
    await evaluate(`${query(ALT)}.closest('ui-field').scrollIntoView({ block: 'center' })`);
    await shot('words-asked-for');

    // One Undo brings back both, also after a reload.
    await tab.reload();
    await select('img');
    await notes([/no description yet/]);
    equal(await evaluate(`${EDITOR}.undo()`), true);
    await become(({ src }) => src === start.src, 'the old picture');
    deepEqual(await saved(), start, 'with its words');
    await notes([]);
    equal(await evaluate(`${EDITOR}.redo()`), true);
    await become(({ src }) => src === swapped.src, 'the new picture again');
    deepEqual(await saved(), swapped);

    // The author's own words, then the same file again: nothing changes.
    await evaluate(`${query(ALT)}.focus()`);
    await send('Input.insertText', { text: 'A house by a meadow' });
    await evaluate(`${query(CAPTION)}.focus()`);
    await become(({ alt }) => alt === 'A house by a meadow', 'the description');
    await notes([]);
    const written = await saved();
    await choose('market.jpg', photo);
    await until(async () => /already here/.test(await said()), 'the same picture');
    deepEqual(await saved(), written);

    // The old words can be taken back or taken away, by the author.
    await choose('harbour.jpg', other);
    await become(({ src }) => src !== written.src, 'another picture');
    await notes([/no description yet/, /old picture/]);
    await press('Use the old description');
    await become(({ alt }) => alt === written.alt, 'the old description');
    await press('Remove caption');
    await become(({ caption }) => caption === '', 'no caption');
    await notes([]);

    // Files that are fine as they are.
    for (const [name, bytes, kind] of [['drawing.png', drawing(600), 'png'], ['moving.gif', MOVING, 'gif']]) {
      await choose(String(name), Buffer.from(bytes));
      await become(({ src }) => src === `data:image/${kind};base64,${Buffer.from(bytes).toString('base64')}`,
        `${name} byte for byte`);
    }
    if (width === 390) return;
    // Check page stops at the missing description until someone writes one.
    await evaluate(`${query('#check [data-slot=button]')}.scrollIntoView({ block: 'center' })`);
    await click('#check [data-slot=button]');
    await until(() => evaluate(`!/^(Not checked yet|Checking)/.test(${query('#proof-state')}.textContent)`),
      'Check page', 60000);
    equal(await evaluate(`${query('#proof-state')}.textContent`), 'Blocked');
    match(await evaluate(`${query('#proof-status')}.innerText`), /has no alt text/);
  });
}
