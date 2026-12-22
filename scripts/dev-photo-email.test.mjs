// The page is also an email, and some mail programs show no WebP. Every kind of file the editor stored as JPEG or PNG
// before it made pictures smaller is still a JPEG or a PNG, on the page and in the email, or the panel says at once
// that some mail programs won't show it. A small file is stored as it was, with the same sentence when it needs it.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_HIDES } from '../src/chrome/image-file.js';
import { until } from '../test-support/dev-editor-tab.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { ALT, openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const MOST_ON_MAIN = 1024 * 1024 * 0.75;
const SURFACE = (/** @type {string} */ value) =>
  `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;
/** @type {{ name: string, type: string, quality?: number, width: number, height: number, clear?: boolean,
 *   grain?: number, stored: string[] }[]} `stored`: the kinds it may become */
const FILES = [
  { name: 'web.jpg', type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200, stored: ['jpeg'] },
  { name: 'picture.png', type: 'image/png', width: 700, height: 500, grain: 3, stored: ['jpeg', 'png'] },
  { name: 'cut-out.png', type: 'image/png', width: 700, height: 500, clear: true, grain: 0, stored: ['png', 'webp'] },
  { name: 'small-cut-out.png', type: 'image/png', width: 220, height: 160, clear: true, grain: 0, stored: ['png'] },
  { name: 'small.jpg', type: 'image/jpeg', quality: 0.7, width: 400, height: 300, stored: ['jpeg'] },
  { name: 'small.webp', type: 'image/webp', quality: 0.7, width: 400, height: 300, stored: ['webp'] },
];

test('a picture an email could show is still one it can show, or the panel says so', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const tab = await openPhotoTab(t);
  const { evaluate, saved, select, choose, said, settled, click, send, shot } = tab;
  const files = await drawPhotos(tab.port, FILES.map((file, i) => ({ seed: 20 + i, ...file })));
  for (const [i, { name, type, stored }] of FILES.entries()) {
    ok(files[i].length < MOST_ON_MAIN, `${name} fitted before: ${files[i].length}`);
    await select('img');
    const before = (await saved()).src;
    await choose(name, files[i]);
    await until(async () => (await saved()).src !== before, `${name} on the page`, 30000);
    await settled();
    const { src } = await saved(), kind = /^data:image\/(\w+)/.exec(src)?.[1] ?? '';
    console.log(`${name}: ${files[i].length} bytes of ${type} -> ${Math.floor(src.length * 0.75)} of ${kind}`);
    ok(src.length * 0.75 < 120100, `${name} is an ordinary picture and takes no more than one`);
    ok(stored.includes(kind), `${name} is stored as ${kind}`);
    equal((await said()).includes(MAIL_HIDES), kind === 'webp', `${name}: ${await said()}`);
    if (kind === 'webp') await shot(`mail-${i}`);
    await evaluate(`${query(ALT)}.focus()`);
    await send('Input.insertText', { text: `Picture ${i}` });
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13,
      text: '\r' });
    await until(async () => (await saved()).alt === `Picture ${i}`, 'its description');
    await settled();
    const show = async (/** @type {string} */ value) => {
      await evaluate(`${query(SURFACE(value))}.scrollIntoView({ block: 'center' })`);
      await click(SURFACE(value));
    };
    await show('email');
    await until(() => evaluate(`${mailBodyIn()}?.querySelector('[data-block-id=img] img')?.getAttribute('src')
      === ${JSON.stringify(src)}`), `${name} in the email as it is stored`);
    await show('web');
  }
});
