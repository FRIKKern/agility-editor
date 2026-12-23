// In the real editor: a photo on its way when the page is replaced by Reset, Undo reset or Load the newer version is
// dropped with one plain sentence, and one that is ready while the author writes on the canvas waits for them. Each
// asks first, and names the photo.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { loadNewer, resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { timeout: 180000, skip: !findChrome() };
const DROPPED = '“market.jpg” was not added, since the page it was chosen for was replaced.';
const BOX = 'bp-agility [data-slot=agility-text]';
const QUESTION = 'ui-dialog-content:not([hidden]) [data-slot=dialog-description]';
const YES = 'ui-dialog-close[value=undo] button';

/** @param {import('node:test').TestContext} t */
async function open(t) {
  const tab = await openPhotoTab(t), { evaluate, select, choose, said, settled } = tab;
  const [photo] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200,
    seed: 50 }]);
  // A photo opens only when the test says so.
  await evaluate(`(() => {
    const open = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...all) => {
      while (window.held) await new Promise((done) => setTimeout(done, 20));
      return open(...all);
    };
  })()`);
  const press = async (/** @type {string} */ selector) => {
    await until(() => evaluate(`${query(selector)}?.checkVisibility() === true`), selector);
    await evaluate(`${query(selector)}.scrollIntoView({ block: 'center' })`);
    await tab.click(selector);
  };
  const edit = async (/** @type {string} */ heading) => {
    await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: ${JSON.stringify(heading)} } })`);
    await until(() => evaluate(`${EDITOR}.section.blocks[0].heading === ${JSON.stringify(heading)}`), heading);
    await settled();
  };
  /** Starts a photo and holds it. */
  const start = async () => {
    await select('img');
    await evaluate('window.held = true');
    await choose('market.jpg', photo);
    await until(async () => (await said()).includes('Getting'), 'the photo on its way');
  };
  /** Lets the photo go, and checks that the new page never gets it. @param {any} page */
  const dropped = async (page) => {
    await settled();
    await evaluate('window.held = false');
    await until(() => evaluate(`${query('#reset-status')}.textContent.endsWith(${JSON.stringify(DROPPED)})`), 'why');
    await setTimeout(1500);
    deepEqual((await tab.draft()).section, page);
    deepEqual(await evaluate(`${EDITOR}.section`), page);
  };
  return { ...tab, press, edit, start, dropped };
}

test('Reset and Undo reset ask before they take a photo on its way with them', OPTIONS, async (t) => {
  const { draft, press, edit, start, dropped, evaluate, shot } = await open(t);
  const first = (await draft()).section;
  await edit('Mine');
  const mine = (await draft()).section;
  await start();
  await resetPage(evaluate, press);
  await until(async () => JSON.stringify((await draft()).section) === JSON.stringify(first), 'the reset');
  await dropped(first);
  await evaluate(`${query('#reset-status')}.scrollIntoView({ block: 'center' })`);
  await shot('photo-dropped');

  await start();
  await press('#undo-reset [data-slot=button]');
  await until(() => evaluate(`Boolean(${query(QUESTION)})`), 'the question');
  equal(await evaluate(`${query(QUESTION)}.textContent`), 'The page from before Reset comes back. What you have written '
    + 'since will be lost. So will the picture that is still on its way. This can’t be undone.');
  await press(YES);
  await until(async () => JSON.stringify((await draft()).section) === JSON.stringify(mine), 'the reset undone');
  await dropped(mine);
});

test('Load the newer version takes a photo on its way with it', OPTIONS, async (t) => {
  const { draft, press, start, dropped, evaluate } = await open(t);
  await start();
  const theirs = (await draft()).section;
  theirs.blocks[0].heading = 'Theirs';
  equal(await evaluate(`fetch('/api/draft', { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section: ${JSON.stringify(theirs)}, fields: [] }) }).then((res) => res.status)`), 200);
  await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } })`);
  await until(() => evaluate(`${query('#load-newer [data-slot=button]')}?.checkVisibility() === true`),
    'the refused save');
  await loadNewer(evaluate, press);
  await until(() => evaluate(`${EDITOR}.section.blocks[0].heading === 'Theirs'`), 'their version');
  await dropped(theirs);
});

test('a photo that is ready waits while the author writes on the canvas', OPTIONS, async (t) => {
  const tab = await open(t), { evaluate, start, saved, send, settled } = tab, { press } = keyboard(tab);
  const before = await saved();
  await start();
  await evaluate(`${EDITOR}.focusBlock('h1')`);
  await press('Enter');
  await until(() => evaluate(`Boolean(${query(BOX)})`), 'the open text');
  await send('Input.insertText', { text: ' and more' });
  await evaluate('window.held = false');
  await setTimeout(3000);
  const words = await evaluate(`${query(BOX)}?.value`);
  ok(words?.endsWith(' and more'), `the text is still open: ${words}`);
  equal(await evaluate(`document.activeElement === ${query(BOX)}`), true, 'and has the caret');
  equal((await saved()).src, before.src);
  await evaluate('document.activeElement.blur()');
  await until(async () => (await saved()).src !== before.src, 'the photo, once the text is closed');
  await settled();
  equal((await saved('h1')).heading, words);
});
