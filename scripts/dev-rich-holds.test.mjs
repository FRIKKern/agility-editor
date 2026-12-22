// What must not take an open formatted paragraph from its author (docs/TEXT-OWNER.md, rules 2 and 3), in a real Chrome:
// a redraw in the middle of a composed letter, a save's answer, and an agent's edit while the link field is open. The
// shared cases (scripts/text-owner.mjs --box rich) hold the rest.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { EDITOR, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { paperEditorFile } from '../test-support/paper-editor.mjs';
import { caret, CTRL, TEXT, writing } from '../test-support/rich-writing.mjs';
import { author, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const options = { skip: !findChrome(), timeout: 90000 };
const WORDS = 'The lamp stands here.';

/** The paragraph open with a letter being composed at its end. @param {import('node:test').TestContext} t */
async function composing(t) {
  const page = await writing(t, 1440, 'light', WORDS), { evaluate, send, press, open } = page;
  await page.loaded();
  await open(3);
  await press('End');
  const compose = async (/** @type {string} */ text) => {
    await send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await sleep(80);
  };
  await compose('に');
  assert.equal(await evaluate(`${TEXT}.textContent`), `${WORDS}に`);
  await evaluate(`void (window.box = ${TEXT})`);
  return { ...page, compose };
}

test('a redraw waits until the composed letter is finished', options, async (t) => {
  const { evaluate, send, press, compose, block } = await composing(t);
  await evaluate(`${EDITOR}.refreshValues()`);
  await sleep(100);
  assert.equal(await evaluate(`window.box.isConnected && document.activeElement === window.box`), true, 'still open');
  await compose('にほん');
  await send('Input.insertText', { text: '日本' });
  await sleep(300);
  if (await evaluate(`!!${TEXT}`)) await press('Escape');
  await until(async () => (await block()).text === `${WORDS}日本`, 'the whole word').catch(async () =>
    assert.fail(JSON.stringify(await block())));
});

test('leaving in the middle of a composed letter keeps what was composed', options, async (t) => {
  const { evaluate, pressOn, block } = await composing(t);
  await pressOn(`document.querySelector('[data-block-id=h1] :is(h1, h2)')`);
  await until(() => evaluate(`!${TEXT}`), 'the text closed');
  await until(async () => (await block()).text === `${WORDS}に`, 'the letter').catch(async () =>
    assert.fail(JSON.stringify(await block())));
  assert.deepEqual(await evaluate(`${EDITOR}.selected`), ['h1']);
});

test('a save\'s answer leaves the box, its choice and its words alone', options, async (t) => {
  const page = await writing(t, 1440, 'light', WORDS), { evaluate, send, press, type, move, open, block } = page;
  await page.loaded();
  await send('Network.enable');
  await send('Network.emulateNetworkConditions',
    { offline: false, latency: 1500, downloadThroughput: -1, uploadThroughput: -1 });
  await open(3);
  await press('End');
  await type(' One.');
  await press('Escape');
  await open(3);
  await press('End');
  await type(' Two');
  await move('ArrowLeft', 3, SHIFT);
  assert.ok(await evaluate(`${EDITOR}.readOnly`), 'a save is on its way');
  await evaluate(`void (window.box = ${TEXT})`);
  const before = await evaluate(caret);
  assert.equal(before[1], 'Two');
  await until(() => evaluate(`!${EDITOR}.readOnly`), 'the answer');
  await sleep(300);
  assert.deepEqual(await evaluate(caret), before);
  assert.equal(await evaluate(`window.box === ${TEXT} && document.activeElement === window.box`), true);
  await type('Three');
  await press('Escape');
  await until(async () => (await block()).text === `${WORDS} One. Three`, 'every word');
});

test('an agent\'s edit waits while an address is being typed in the link field', options, async (t) => {
  process.env.AGILITY_PAPER_EDITOR = await paperEditorFile();
  process.env.TEXT_OWNER_BOX = 'rich';
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', { agent: { name: 'helper', token: 'test-only' } });
  t.after(() => a.close());
  const field = `document.querySelector('bp-agility [role=dialog] input')`;
  await a.open('p1');
  for (let i = 0; i < 5; i++) await a.press('ArrowLeft', SHIFT);
  await a.press('k', CTRL);
  await until(() => a.evaluate(`document.activeElement === ${field}`), 'the link field');
  await a.type('https://example.org');
  await a.server.agent('p2', 'From the agent.');
  await sleep(1200);
  await a.type('/lamp');
  assert.equal(await a.evaluate(`${field}?.value`), 'https://example.org/lamp', 'the field is still open');
  assert.equal((await a.words())[2], TWO, 'the page waits');
  await a.press('Enter');
  await sleep(200);
  await a.type(' Now');
  await a.press('Escape');
  await sleep(600);
  const p1 = await a.evaluate(`JSON.stringify(${EDITOR}.section.blocks.find((block) => block.id === 'p1'))`);
  assert.match(p1, /example\.org\/lamp/);
  assert.match(p1, / Now/);
  assert.equal(await a.warns(), true, 'the words are not stored, and leaving asks');
});
