// In the real editor, every chosen file gets an answer: one the browser can't open, one taken away before it is read, a
// browser without the function or one that never answers, and a photo as large as a phone takes. Afterwards nothing is
// marked as being read, and leaving asks nothing.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { test } from 'node:test';
import { until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { FILE, openPhotoTab, PANEL, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

test('every chosen file gets an answer', { timeout: 280000, skip: !findChrome() }, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, saved, select, choose, said, settled } = tab;
  const [photo, huge] = await drawPhotos(tab.port, [
    { type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200, seed: 60 },
    { type: 'image/jpeg', quality: 0.9, width: 8160, height: 6120, seed: 61, grain: 0 }]);
  const start = await saved();
  await select('img');
  /** The author is told, and nothing is left behind. @param {RegExp} words @param {string} what */
  const answered = async (words, what) => {
    await until(async () => words.test(await said()), what, 60000);
    deepEqual(await evaluate(`(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return [document.querySelectorAll('${PANEL} [data-agility-unsaved]').length, event.defaultPrevented];
    })()`), [0, false], what);
    deepEqual(await saved(), start, what);
  };

  // A picture's first bytes, and nothing to draw after them.
  await choose('cut.jpg', Buffer.concat([photo.subarray(0, 700), Buffer.alloc(3000)]));
  await answered(/“cut\.jpg” could not be opened as an image/, 'one that can’t be opened');

  // Taken away between the choice and the reading.
  await evaluate(`(() => {
    const input = ${query(FILE)};
    window.addEventListener('change', (event) => {
      if (event.target !== input || window.gone) return;
      event.stopImmediatePropagation();
      window.gone = true;
    }, { capture: true });
  })()`);
  const path = await choose('gone.jpg', photo);
  await until(() => evaluate('window.gone === true'), 'the choice');
  await rm(path);
  await evaluate(`${query(FILE)}.dispatchEvent(new Event('change', { bubbles: true }))`);
  await answered(/“gone\.jpg” could not be opened/, 'one taken away');

  await evaluate('window.open = window.createImageBitmap; window.createImageBitmap = undefined');
  await choose('old.jpg', photo);
  await answered(/“old\.jpg” could not be opened/, 'a browser without the function');

  await evaluate(`(() => {
    window.createImageBitmap = () => new Promise(() => {});
    window.wait = window.setTimeout;
    window.setTimeout = (then, ms, ...rest) => window.wait(then, ms === 60000 ? 1500 : ms, ...rest);
  })()`);
  await choose('silent.jpg', photo);
  await answered(/took too long to open/, 'a browser that never answers');
  await evaluate('window.setTimeout = window.wait; window.createImageBitmap = window.open');

  // 50 million pixels: the largest an ordinary phone takes.
  const from = performance.now();
  await choose('huge.jpg', huge);
  await until(async () => (await saved()).src !== start.src, 'the largest photo', 60000);
  await settled();
  console.log(`50 megapixels, ${huge.length} bytes: ${Math.round(performance.now() - from)} ms, stood `
    + `${await tab.longest()} ms`);
  match((await saved()).src, /^data:image\/jpeg/);
  equal(await evaluate(`document.querySelectorAll('${PANEL} [data-agility-unsaved]').length`), 0);
  ok((await said()).includes('as a smaller copy'));
});
