// A link inside the open paragraph, in a real Chrome: resting on it, pressing it and pressing it with Ctrl or Cmd only
// move the caret. Nothing opens, and the shared editor's own box over a link is never seen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { CTRL, TEXT, writing } from '../test-support/rich-writing.mjs';
import { findChrome } from './lib/chrome.mjs';

const HREF = 'https://example.org/guide', META = 4;
const RUNS = [{ text: 'Read ' }, { text: 'the guide', href: HREF }, { text: ' first.' }];
const BOX = `document.querySelector('.bp-link-preview')`;

/** The paragraph open, with the pointer at rest on its link. @param {import('node:test').TestContext} t */
async function resting(t) {
  const page = await writing(t, 1440, 'light', { content: portableParagraph(RUNS) }), { evaluate, send } = page;
  await page.loaded();
  await page.open(1);
  await evaluate('window.opened = []; window.open = (href) => { opened.push(href); return null; }; true');
  const at = await evaluate(`(() => { const r = ${TEXT}.querySelector('a').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
  await sleep(800);
  assert.equal(await evaluate(`document.elementFromPoint(${at.x}, ${at.y}).closest('a')?.getAttribute('href')`), HREF,
    'the pointer is on the link');
  return { ...page, at };
}
const options = { timeout: 60000, skip: !findChrome() };

test('a link in the open paragraph opens nothing and shows no box', options, async (t) => {
  const { evaluate, send, shot, saved, at } = await resting(t);
  const pages = async () => (await send('Target.getTargets')).targetInfos.filter(({ type }) => type === 'page').length;
  const before = await saved(), address = await evaluate('location.href'), open = await pages();
  const seen = () => evaluate(`!!${BOX}?.checkVisibility()`);
  assert.ok(open > 0);
  assert.equal(await seen(), false, 'at rest on it');
  await shot('rich-link-at-rest');
  // Its own Open, pressed by whatever can still reach it.
  await evaluate(`${BOX}?.querySelector('.bp-link-preview__open').click()`);
  const presses = /** @type {const} */ ([['left', 0], ['left', CTRL], ['left', META], ['middle', 0]]);
  for (const [button, modifiers] of presses) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, ...at, button, modifiers, clickCount: 1 });
    }
    await sleep(400);
    assert.deepEqual([await evaluate('opened'), await evaluate('location.href'), await pages(), await seen()],
      [[], address, open, false], `${button} ${modifiers}`);
  }
  assert.equal(await evaluate(`document.activeElement === ${TEXT}`), true, 'the text is still open');
  assert.deepEqual(await saved(), before);
  assert.equal(await evaluate(`${EDITOR}.section.blocks.length`), before.blocks.length);
});

// The trial file knows no switch for it. Listed as TODO and never as passed, until the pinned file has one.
test('waits for Barkpark: the editor makes no box over a link at all', { ...options, todo: true }, async (t) => {
  const { evaluate } = await resting(t);
  assert.equal(await evaluate(`!!${BOX}`), false);
});

test('unsaved is right after every keystroke', options, async (t) => {
  const { evaluate, press, move, open, loaded } = await writing(t, 1440, 'light', 'A lamp');
  await loaded();
  await open(1);
  await move('End', 1);
  const unsaved = () => evaluate(`${TEXT}.closest('bp-paper-canvas').getAttribute('data-agility-unsaved')`);
  assert.equal(await unsaved(), 'false');
  await press(' ');
  await press('s');
  assert.equal(await unsaved(), 'true', 'a space, and a letter right after it');
  await press('Backspace');
  await press('Backspace');
  await sleep(600);
  assert.equal(await evaluate(`${TEXT}.textContent`), 'A lamp');
  assert.equal(await unsaved(), 'false', 'typed and taken away again');
});
