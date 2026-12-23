// The publish panel beside a text that lost its place on the page. No save can take that text, so the panel neither asks
// for one nor starts over when the author sees to it. New words in an open text do start it over.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { document, Event, mountPanel, SEND, STEP, STOP } from '../test-support/publish-panel.mjs';

const window = /** @type {any} */ (document.defaultView);
/** @param {any} t */
async function mount(t) {
  const page = await mountPanel(t), { app, check } = page, { editor } = app;
  const get = (/** @type {string} */ find) => editor.querySelector(find);
  const write = (/** @type {string} */ words) => {
    assert.ok(editor.focusBlock('p1'));
    get('[data-block-id=p1]').dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const box = get('[data-slot=agility-text]');
    box.value = words;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  write('Words of mine');
  // The host puts the same page in again while the text is open.
  const { rev } = editor;
  editor.section = editor.section;
  editor.rev = rev;
  await pause(20);
  check();
  await pause(5);
  assert.deepEqual([app.toSave, app.unsaved], [false, true]);
  const press = (/** @type {string} */ name) => {
    get('[data-slot=agility-recovered] [data-slot=button]').click();
    [...editor.querySelectorAll('ui-dialog button')].find(({ textContent }) => textContent === name).click();
  };
  return { ...page, write, inDialog: press };
}

for (const name of ['Copy text', 'Remove']) test(`${name} leaves “Publish now” standing`, async (t) => {
  const { app, press, buttons, inDialog } = await mount(t);
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { async writeText() {} } });
  await press(STEP);
  assert.deepEqual(buttons(), [SEND, STOP]);
  inDialog(name);
  await pause(20);
  assert.equal(app.unsaved, false);
  assert.deepEqual(buttons(), [SEND, STOP]);
});

test('after the publish it says that all is published, and asks for no save', async (t) => {
  const { app, press, status } = await mount(t);
  await press(STEP);
  await press(SEND);
  assert.match(status.textContent, /^Published\./);
  assert.doesNotMatch(status.textContent, /[Ss]ave/);
  assert.equal(app.unsaved, true);
});

test('new words in an open text start the panel over', async (t) => {
  const { press, buttons, write, status } = await mount(t);
  await press(STEP);
  write('More words');
  await pause(20);
  assert.ok(!buttons().includes(SEND));
  assert.match(status.textContent, /Save/);
});
