// In the real editor, a photo that lands late: a caption being typed is the new picture's and typing goes on in it,
// Use a web address stops the photo before a letter is typed, and an author who has gone on to the Email preview is
// left where they are.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { button, CAPTION, openPhotoTab, PANEL, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 180000, skip: !findChrome() };
const PHOTO = { type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200 }, JPEG = /^data:image\/jpeg/;
const NOTES = `[...document.querySelectorAll('${PANEL} [data-slot=agility-picture-note]')]
  .filter((note) => note.checkVisibility()).map((note) => note.querySelector('p').textContent)`;

/** @param {import('node:test').TestContext} t */
async function open(t) {
  const tab = await openPhotoTab(t), { evaluate, select, choose, said } = tab;
  const [photo, other] = await drawPhotos(tab.port, [{ ...PHOTO, seed: 90 }, { ...PHOTO, seed: 91 }]);
  // A photo opens only when the test says so.
  await evaluate(`(() => {
    const real = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...all) => {
      while (window.held) await new Promise((done) => setTimeout(done, 20));
      return real(...all);
    };
  })()`);
  const press = async (/** @type {string} */ selector) => {
    await until(() => evaluate(`${query(selector)}?.checkVisibility() === true`), selector);
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await tab.click(selector);
  };
  /** From the real button, held until \`window.held\` is false. @param {Buffer} file */
  const start = async (file) => {
    await select('img');
    await evaluate(`window.held = true; ${query(button('Choose image…'))}.focus()`);
    await choose('market.jpg', file);
    await until(async () => (await said()).includes('Getting'), 'the photo on its way');
  };
  return { ...tab, photo, other, press, start, release: () => evaluate('window.held = false') };
}

test('a caption being typed as the photo lands is kept, and typing goes on in it', OPTIONS, async (t) => {
  const { evaluate, start, photo, release, saved, send, settled, said } = await open(t);
  const before = await saved();
  await start(photo);
  await evaluate(`${query(CAPTION)}.focus(); ${query(CAPTION)}.select()`);
  await send('Input.insertText', { text: 'Saturday ' });
  await release();
  await until(async () => (await saved()).src !== before.src, 'the photo', 30000);
  await send('Input.insertText', { text: 'market' });
  deepEqual(await evaluate(`[document.activeElement === ${query(CAPTION)}, ${query(CAPTION)}.value]`),
    [true, 'Saturday market']);
  await until(async () => (await evaluate(NOTES)).length === 1, 'only the missing description');
  match((await evaluate(NOTES))[0], /no description yet/);
  match(await said(), /^Added to the page as a smaller copy/);
  await evaluate(`${query(CAPTION)}.blur()`);
  await until(async () => (await saved()).caption === 'Saturday market', 'the whole caption');
  await settled();
  equal((await saved()).alt, '');
});

test('Use a web address stops a photo on its way at once', OPTIONS, async (t) => {
  const { evaluate, start, photo, other, release, saved, settled, press, send, said } = await open(t);
  await start(photo);
  await release();
  await until(async () => JPEG.test((await saved()).src), 'the first photo', 30000);
  await settled();
  const { src } = await saved();
  await start(other);
  await press(button('Use a web address'));
  await release();
  await setTimeout(2500);
  equal((await saved()).src, src);
  match(await said(), /not added, since you began to write an address/);
  await send('Input.insertText', { text: '/media/start-shape.png' });
  equal(await evaluate(`${query(`${PANEL} [name=src]`)}.value`), '/media/start-shape.png');
});

test('a photo that lands leaves an author who has gone to the Email preview where they are', OPTIONS, async (t) => {
  const { evaluate, start, photo, release, saved, settled, press } = await open(t), before = await saved();
  await start(photo);
  await press('[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]');
  await press('.top');
  await evaluate('document.activeElement.blur(); scrollTo(0, 0)');
  await release();
  await until(async () => (await saved()).src !== before.src, 'the photo', 30000);
  await settled();
  deepEqual(await evaluate('[document.activeElement === document.body, Math.round(scrollY)]'), [true, 0]);
  equal(await evaluate(`${EDITOR}.selected[0]`), 'img');
});
