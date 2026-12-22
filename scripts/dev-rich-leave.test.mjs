// Leaving Agility's own page while a paragraph is open in the shared editor, in a real browser: the author is asked
// while the paragraph holds something no save has taken, and never once that is saved, cancelled or taken back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { openLeaveTab } from '../test-support/leave-tab.mjs';
import { paperEditorFile } from '../test-support/paper-editor.mjs';
import { findChrome } from './lib/chrome.mjs';
import { MOD } from './lib/keyboard-journey.mjs';

const options = { skip: !findChrome(), timeout: 120000 };
const TEXT = `document.querySelector('[data-block-id=p1] .ProseMirror')`;
const ADDRESS = `document.querySelector('bp-agility [role=dialog] input')`;
/** What the open editor holds, as it would be saved. */
const HELD = `JSON.stringify(${TEXT}.closest('bp-paper-canvas').recoverySnapshot().blocks)`;
const HREF = 'https://example.org/lamps', WORDS = 'Light the lamp', SHIFT = 8;

/** The page with a short paragraph, and a writer's hands on it. @param {import('node:test').TestContext} t */
async function writing(t) {
  process.env.AGILITY_PAPER_EDITOR = await paperEditorFile();
  const tab = await openLeaveTab(t), { evaluate, wait, type, leave, ready } = tab;
  const { press } = keyboard(tab); // Knows End and the arrow keys.
  const p1 = () => evaluate(`JSON.stringify(editor.section.blocks.find((block) => block.id === 'p1'))`);
  const idle = () => wait(`!editor.readOnly && !document.getElementById('draft-error').textContent`);
  /** Opens the paragraph with its last word selected. */
  const open = async () => {
    await wait(`!!customElements.get('bp-paper-canvas')`);
    await evaluate(`editor.focusBlock('p1')`);
    await press('Enter');
    await wait(`document.activeElement === ${TEXT}`);
    await sleep(300); // Until then the editor's library may move the caret back.
    await press('End');
    for (let i = 0; i < 4; i++) await press('ArrowLeft', SHIFT);
    await sleep(80);
    assert.equal(await evaluate('getSelection().toString()'), 'lamp', 'the last word is selected');
  };
  /** Leaves without a question, and comes back. @param {string} when */
  const left = async (when) => {
    assert.equal(await leave('reload'), false, when);
    await ready();
  };
  await evaluate(`editor.apply({ op: 'patch-block', id: 'p1', set: { text: ${JSON.stringify(WORDS)} } })`);
  await idle();
  const address = async (/** @type {string} */ words) => {
    await press('k', MOD);
    await wait(`!!${ADDRESS} && document.activeElement === ${ADDRESS}`);
    await tab.send('Input.insertText', { text: words });
  };
  const paste = () => evaluate(`(() => { const data = new DataTransfer();
    data.setData('text/html', '<p>old <em>brass</em> lamp</p>'); data.setData('text/plain', 'old brass lamp');
    ${TEXT}.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  return { ...tab, p1, idle, open, left, address, paste, type, press };
}

/** @typedef {Awaited<ReturnType<typeof writing>>} Tab */
/** @type {[string, (tab: Tab) => Promise<unknown>, RegExp][]} */ const changes = [
  ['typing', ({ type }) => type('wick'), /Light the wick/],
  ['italic', ({ press }) => press('i', MOD), /italic/],
  ['a link', async ({ address, press }) => { await address(HREF); await press('Enter'); }, /example\.org\/lamps/],
  ['a paste', ({ paste }) => paste(), /brass/],
];
for (const [name, change, written] of changes) test(`leaving with ${name} not saved yet`, options, async (t) => {
  const tab = await writing(t), { evaluate, wait, press, leave, p1, idle, open, left } = tab;
  const before = await p1();
  await open();
  await left('an open paragraph with nothing changed');

  await open();
  await change(tab);
  await sleep(100);
  const words = await evaluate(HELD);
  for (const how of /** @type {const} */ (['reload', 'close', 'away'])) {
    assert.equal(await leave(how), true, `${how} with ${name} unsaved`);
  }
  assert.equal(await evaluate(HELD), words, 'the author stayed, and it is all still there');
  assert.equal(await p1(), before, 'no save has taken it');
  // One undo step for each change, or a few for letters that a slow machine typed slowly.
  for (let i = 0; i < 4 && await evaluate(`${TEXT}.textContent !== ${JSON.stringify(WORDS)}
    || !!${TEXT}.querySelector('a, em')`); i++) {
    await press('z', MOD);
    await sleep(80);
  }
  await left('taken back to the start');

  await open();
  await change(tab);
  await sleep(100);
  await press('Escape');
  await wait(`!${TEXT}`);
  await idle();
  const after = await p1();
  assert.match(after, written);
  await left('saved');
  assert.equal(await p1(), after, 'and it is there after the reload');
});

test('leaving with an address half typed in the link field', options, async (t) => {
  const { evaluate, wait, press, leave, p1, open, left, address } = await writing(t), before = await p1();
  await open();
  await press('k', MOD);
  await wait(`!!${ADDRESS}`);
  await left('an open link field with nothing typed');

  await open();
  await address('example.org/la');
  assert.equal(await leave('reload'), true, 'with an address being typed');
  assert.equal(await evaluate(`${ADDRESS}.value`), 'example.org/la', 'the address is still there');
  await press('Escape');
  await wait(`!${ADDRESS}`);
  await left('the link was cancelled');
  assert.equal(await p1(), before);
});
