// A save conflict meets Reset: Reset waits for Load, an Undo reset the server refuses says why and offers Load, and
// Undo reset keeps out the fields its page lacked.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { madeParts, pressReset, standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
const HELD = 'Load the newer version first';
import { barUndo, createChromeBar } from './bar.js';
import { UNCHECKED, UNCHECKED_HINT } from './standalone-proof.js';
import { bootStandalone } from './standalone-shell.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const REFUSED = async () => Response.json({ error: 'Rev conflict' }, { status: 409 });

/** Boots, saves one edit, and resets: Undo reset is then offered. @param {import('node:test').TestContext} t */
async function afterReset(t) {
  const parts = fixture(t);
  const made = madeParts(parts.doc);
  parts.elements.get('proof-state').textContent = UNCHECKED;
  await bootStandalone(parts.editor);
  const section = structuredClone(parts.initial.section);
  section.blocks[0].heading = 'Mine';
  parts.editor.section = section;
  parts.editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  pressReset(parts.elements);
  await setImmediate();
  assert.equal(parts.editor.rev, '3');
  assert.equal(parts.elements.get('undo-reset').hidden, false);
  return { ...parts, made, section };
}

test('while a save conflict stands, Reset waits for Load with its reason, and Undo reset does too', async (t) => {
  const { editor, elements, fetch, made, initial } = await afterReset(t);
  assert.equal(made.get('reset-held').hidden, true);
  fetch.mock.mockImplementationOnce(REFUSED);
  const mine = structuredClone(initial.section);
  mine.blocks[0].heading = 'Typed here';
  editor.section = mine;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(editor.getAttribute('draft-unsaved'), 'conflict');
  assert.equal(elements.get('reset').attributes.get('disabled'), true);
  assert.equal(made.get('reset-held').hidden, false, 'Reset says why under it');
  assert.equal(elements.get('undo-reset').hidden, true);
  assert.equal(made.get('undo-reset-more').attributes.get('disabled'), true,
    'its page would go over the newer version');
  assert.equal(elements.get('proof-summary').textContent, `${HELD}, then run Check page.`);
  assert.equal(elements.get('check').attributes.get('disabled'), true);
  const calls = fetch.mock.callCount();
  pressReset(elements);
  for (const button of [elements.get('undo-reset'), made.get('undo-reset-more')]) {
    button.dispatchEvent(new Event('action'));
  }
  await setImmediate();
  assert.equal(fetch.mock.callCount(), calls, 'nothing is sent');
});

test('an Undo reset refused for a newer version says so, and Load asks only for the page from before Reset',
  async (t) => {
    const { doc, editor, elements, fetch, made, initial } = await afterReset(t);
    fetch.mock.mockImplementationOnce(REFUSED);
    elements.get('undo-reset').dispatchEvent(new Event('action'));
    await setImmediate();
    const status = elements.get('draft-error');
    assert.equal(status.textContent,
      'This page changed somewhere else after the reset, so the reset can’t be undone.');
    assert.equal(doc.activeElement, status);
    assert.equal(editor.getAttribute('draft-unsaved'), 'conflict');
    assert.equal(made.get('load-newer').hidden, false);
    assert.equal(made.get('copy-edit').hidden, true, 'there is no unsaved edit to copy');
    assert.equal(elements.get('undo-reset').hidden, true);
    assert.equal(doc.defaultView.dispatchEvent(new Event('beforeunload', { cancelable: true })), true);

    const newer = { section: structuredClone(initial.section), rev: '5' };
    fetch.mock.mockImplementationOnce(async () => Response.json(newer));
    editor.focusBlock = () => true;
    made.get('load-newer').dispatchEvent(new Event('action'));
    assert.equal(made.get('dialog').open, true, 'Undo reset still has that page, and Load would take it');
    made.get('dialog').dispatchEvent(new CustomEvent('openchange', { detail: { value: false, returnValue: 'load' } }));
    await setImmediate();
    await setImmediate();
    assert.equal(editor.rev, '5');
    assert.equal(status.textContent, '');
    assert.equal(elements.get('reset').attributes.get('disabled'), false);
    assert.equal(elements.get('proof-summary').textContent, UNCHECKED_HINT, 'Proof says to run Check page again');
  });

test('Undo reset names the bound fields its page lacked, so the server keeps them out', async (t) => {
  const { editor, elements, fetch, initial } = fixture(t);
  await bootStandalone(editor);
  const section = structuredClone(initial.section);
  section.blocks[1].binding = { field: 'intro' };
  editor.section = section;
  editor.fields = [];
  pressReset(elements);
  await setImmediate();
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  await setImmediate();
  const [path, options] = fetch.mock.calls.at(-1).arguments;
  assert.equal(path, '/api/draft');
  assert.deepEqual(JSON.parse(options.body).missing, ['intro']);
});

/** The editor's bar, which Undo reset lends its Redo to, then Undo reset: the bar offers Redo reset.
 * @param {Awaited<ReturnType<typeof afterReset>>} parts @param {string[]} own the bar's own Redo presses */
async function undoneWithBar({ doc, elements }, own = []) {
  const { document } = new JSDOM('<div id="host"></div>').window;
  const bar = createChromeBar(document, { frame: 'wide', onFrame() {}, onUndo() {}, onRedo: () => own.push('redo') });
  const host = Object.assign(document.getElementById('host'), { undo() {}, redo() {} });
  host.append(bar.bar);
  const at = doc.querySelector;
  doc.querySelector = (/** @type {string} */ s) => (s === 'bp-agility [data-slot=agility-bar]' ? bar.bar : at(s));
  bar.sync({ frame: 'wide', canUndo: false, undoTitle: '', readOnly: false });
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  await setImmediate();
  const slot = /** @type {HTMLElement} */ (bar.toolbar.querySelector('[aria-label=Redo] [data-slot=button]'));
  assert.equal(slot.title, 'Redo: reset');
  return { host, slot };
}

test('a save conflict takes Redo reset back from the bar, so Redo resets nothing over the newer version', async (t) => {
  const parts = await afterReset(t);
  const { editor, fetch, initial } = parts;
  const own = [];
  const { host, slot } = await undoneWithBar(parts, own);
  fetch.mock.mockImplementationOnce(REFUSED);
  const mine = structuredClone(initial.section);
  mine.blocks[0].heading = 'Typed here';
  editor.section = mine;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(editor.getAttribute('draft-unsaved'), 'conflict');
  assert.equal(slot.title, 'Redo');
  const calls = fetch.mock.callCount();
  barUndo(host, 'redo');
  await setImmediate();
  assert.equal(fetch.mock.callCount(), calls, 'no reset is sent');
  assert.deepEqual(own, ['redo'], 'Redo is the editor’s own again');
});

test('Redo of Reset sends the rev this tab saw, and a reset refused for a newer version is a conflict', async (t) => {
  const parts = await afterReset(t);
  const { doc, editor, elements, fetch, made, section } = parts;
  const { host, slot } = await undoneWithBar(parts);
  assert.equal(editor.rev, '2');
  fetch.mock.mockImplementationOnce(REFUSED);
  barUndo(host, 'redo');
  await setImmediate();
  const [[path, options], [read, how]] = fetch.mock.calls.slice(-2).map((call) => call.arguments);
  assert.equal(`${options.method} ${path}`, 'POST /api/reset');
  assert.deepEqual(JSON.parse(options.body), { rev: '2' }, 'fenced on the restored draft, as a save is');
  assert.deepEqual([read, how.method], ['/api/draft', undefined], 'the page is read: it may have been this tab');
  const status = elements.get('draft-error');
  assert.equal(status.textContent, 'This page changed somewhere else, so it wasn’t reset.');
  assert.equal(doc.activeElement, status);
  assert.equal(editor.getAttribute('draft-unsaved'), 'conflict');
  assert.deepEqual(editor.section, section, 'the page stays as this tab last saved it');
  assert.equal(made.get('copy-edit').hidden, true, 'there is no unsaved edit to copy');
  assert.equal(elements.get('reset').attributes.get('disabled'), true);
  assert.equal(made.get('reset-held').hidden, false, 'Reset waits for Load');
  assert.equal(slot.title, 'Redo', 'Redo reset is gone');
});
