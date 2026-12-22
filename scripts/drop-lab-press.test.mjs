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

test('LAB: pressing what is offered under a caption just written does not take it', OPTIONS, async (t) => {
  const { evaluate, start, photo, release, saved, send, press, settled } = await open(t), before = await saved();
  await start(photo);
  await evaluate(`${query(CAPTION)}.focus(); ${query(CAPTION)}.select()`);
  await send('Input.insertText', { text: 'Saturday market' });
  await release();
  await until(async () => (await saved()).src !== before.src, 'the photo', 30000);
  await settled();
  const shown = await evaluate(`${query(button('Remove caption'))}?.checkVisibility() === true`);
  console.log('LAB offered', shown, 'notes', JSON.stringify(await evaluate(NOTES)));
  if (shown) await press(button('Remove caption'));
  await setTimeout(1500);
  const left = [await evaluate(`${query(CAPTION)}.value`), (await saved()).caption];
  console.log('LAB left', JSON.stringify(left));
  deepEqual(left, ['Saturday market', 'Saturday market']);
});
