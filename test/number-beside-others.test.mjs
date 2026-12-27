// A number typed under Layout and not applied, while something else goes on in an app: a field that Undo takes out again,
// and letters for a text that waits for the app's answer (`accept`). The app is told of each (docs/TEXT-OWNER.md, rule 5).
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { addBack, document, lost, settle } from '../test-support/field-back-page.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountAgilityEditor } from '../src/element/sdk.js';

const { InputEvent, KeyboardEvent, Event } = /** @type {any} */ (document.defaultView);
const quiet = async () => { await settle(); await pause(5); };
const span = () => /** @type {any} */ (document.querySelector('[data-slot=agility-place-inspector] [name=colSpan]'));

/** An app. @param {any} t @param {any} [section] the page the author lost the field on, if no other is given */
async function open(t, section = lost()) {
  document.body.replaceChildren(document.createElement('main'));
  const app = /** @type {any} */ (await mountAgilityEditor(/** @type {Element} */ (document.querySelector('main')),
    { section, fields: [], values: {} })), { editor } = app;
  t.after(() => app.destroy());
  /** @type {boolean[]} */ const told = [];
  editor.addEventListener('bp-agility:unsaved', () => told.push(app.unsaved));
  const choose = async (/** @type {string} */ id) => { editor.focusBlock(id); await quiet(); };
  const key = async (/** @type {string} */ name) => {
    const at = /** @type {any} */ (document.activeElement);
    const ev = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    if (at.dispatchEvent(ev) && [...name].length === 1 && at.localName === 'textarea') {
      at.setRangeText(name, at.selectionStart, at.selectionEnd, 'end');
      at.dispatchEvent(new InputEvent('input', { bubbles: true, data: name, inputType: 'insertText' }));
    }
    await quiet();
  };
  return { app, editor, choose, key,
    saved: async () => (await app.save()).fields.map((/** @type {any} */ { name }) => name),
    told: () => told.splice(0),
    async write(/** @type {string} */ words) { for (const letter of words) await key(letter); },
    async number(/** @type {string} */ value) {
      await choose('p1');
      const layout = /** @type {any} */ (document.querySelector('ui-button[aria-label="Layout"] [data-slot=button]'));
      if (layout.getAttribute('aria-expanded') !== 'true') layout.click();
      await quiet();
      span().focus();
      span().value = value;
      span().dispatchEvent(new Event('input', { bubbles: true }));
      await quiet();
    } };
}

test('Undo waits for a number that can’t be used; given up, Undo takes out the field that was added back', async (t) => {
  const me = await open(t), { app } = me;
  await addBack(app.editor, 'h1', 'intro');
  assert.deepEqual(await me.saved(), ['intro']);
  await me.number('0');
  me.told();
  assert.deepEqual([app.dirty, app.unsaved], [false, true]);
  assert.equal(app.undo(), false);
  assert.deepEqual([span().value, await me.saved(), app.unsaved], ['0', ['intro'], true]);
  await me.key('Escape');
  assert.deepEqual([app.dirty, app.unsaved, me.told()], [false, false, [false]]);
  for (const [side, list] of /** @type {const} */ ([['undo', []], ['redo', ['intro']]])) {
    assert.equal(app[side](), true);
    await quiet();
    assert.deepEqual([app.dirty, me.told()], [true, [true]], `${side} is told of`);
    assert.deepEqual([await me.saved(), app.unsaved, me.told()], [list, false, [false]], `${side} is saved`);
  }
});

test('Undo with a good number typed goes over the number, and the field that was added back stays', async (t) => {
  const me = await open(t), { app } = me;
  await addBack(app.editor, 'h1', 'intro');
  await me.saved();
  const was = span().value;
  await me.number('9');
  me.told();
  assert.equal(app.undo(), true);
  await quiet();
  assert.deepEqual([span().value, await me.saved(), app.unsaved], [was, ['intro'], false]);
  assert.equal(app.undo(), true);
  await quiet();
  assert.deepEqual([await me.saved(), app.unsaved], [[], false]);
});

test('letters for another text that waits for the app’s answer, with a number typed: none goes', async (t) => {
  const section = /** @type {any} */ (startPage()), words = () => me.app.editor.section.blocks.map(
    (/** @type {any} */ block) => block.text ?? block.heading);
  const me = await open(t, section), { app, editor } = me, was = words();
  /** @type {(() => void)[]} */ const waiting = [];
  let rev = 1;
  editor.accept = async () => {
    await new Promise((done) => { waiting.push(() => done(undefined)); });
    return { rev: String(++rev) };
  };
  const answers = async () => { for (let i = 0; i < 6; i++) { waiting.shift()?.(); await quiet(); await pause(40); } };
  await me.choose('p1');
  await me.key('Enter');
  await me.write('!');
  await me.key('Escape');
  assert.equal(waiting.length, 1);
  await me.number('0');
  await me.choose('h1');
  me.told();
  await me.key('Enter');
  await me.write('xy');
  assert.equal(app.unsaved, true, 'while the letters wait');
  await answers();
  assert.deepEqual([/** @type {any} */ (document.activeElement).value, app.typing, app.unsaved],
    [`${was[0]}xy`, true, true]);
  await me.key('Escape');
  await answers();
  assert.deepEqual(words(), [`${was[0]}xy`, `${was[1]}!`, ...was.slice(2)]);
  me.told();
  await app.save();
  assert.deepEqual([app.unsaved, me.told()], [false, [false]]);
});
