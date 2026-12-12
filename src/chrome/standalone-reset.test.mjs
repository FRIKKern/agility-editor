import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { pressReset, standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { barUndo, createChromeBar } from './bar.js';
import { bootStandalone } from './standalone-shell.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {import('node:test').TestContext} t */
async function boot(t, start = false) {
  const setup = fixture(t);
  Object.assign(setup.initial, { start });
  await bootStandalone(setup.editor);
  const blocks = structuredClone(setup.initial.section.blocks);
  const more = blocks.map((block) => ({ ...block, id: `${block.id}-copy` }));
  setup.editor.section = { ...setup.initial.section, blocks: [...blocks, ...more] };
  return { ...setup, text: (/** @type {string} */ id) => setup.elements.get(id).textContent };
}

const requests = (/** @type {any} */ fetch) => fetch.mock.calls.map(({ arguments: [path, options] }) =>
  `${options?.method ?? 'GET'} ${path}`);

test('Reset on the starting page needs no confirmation and changes nothing', async (t) => {
  const { elements, fetch, text } = await boot(t, true);
  elements.get('reset').dispatchEvent(new Event('click'));
  await setImmediate();
  assert.notEqual(elements.get('reset-dialog').open, true);
  assert.equal(text('reset-status'), 'Nothing to reset: the page already has its 8 blocks.');
  assert.deepEqual(requests(fetch), ['GET /api/draft']);
});

test('Reset on a changed page asks first, and Cancel or Escape keeps the page', async (t) => {
  const { editor, elements, fetch, text } = await boot(t);
  const page = editor.section;
  elements.get('reset').dispatchEvent(new Event('click'));
  assert.equal(elements.get('reset-dialog').open, true);
  assert.equal(text('reset-detail'), 'Your edits will be removed. Undo reset brings them back.', 'no start seen yet');
  for (const reason of ['escape-key', 'close-press']) {
    const detail = { value: false, reason, returnValue: '' };
    elements.get('reset-dialog').dispatchEvent(new CustomEvent('openchange', { detail }));
  }
  await setImmediate();
  assert.equal(editor.section, page);
  assert.deepEqual(requests(fetch), ['GET /api/draft']);
});

test('a confirmed reset says what happened, and Undo reset restores the page it replaced', async (t) => {
  const { editor, elements, fetch, text } = await boot(t);
  const page = editor.section;
  pressReset(elements);
  await setImmediate();
  assert.equal(editor.section.blocks.length, 4);
  assert.equal(text('reset-status'), 'The page is back to its 4 blocks. Undo reset brings back your 8 blocks.'
    + ' ⌘Z (or Ctrl+Z) works too.');
  assert.equal(elements.get('undo-reset').hidden, false);

  elements.get('undo-reset').focus();
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  await setImmediate();
  const [path, options] = fetch.mock.calls.at(-1).arguments;
  assert.equal(`${options.method} ${path}`, 'PUT /api/draft');
  assert.deepEqual(JSON.parse(options.body).section, page);
  assert.equal(JSON.parse(options.body).rev, '3', 'the restore is fenced on the reset draft');
  assert.deepEqual(editor.section, page);
  assert.equal(text('reset-status'), 'Reset undone: the page has its 8 blocks again.');
  assert.equal(elements.get('undo-reset').hidden, true);
  assert.equal(elements.get('reset').ownerDocument.activeElement, editor, 'focus leaves the hidden button');
});

test('Undo reset hands focus back to More, as Reset does, not to the whole editor', async (t) => {
  const { editor, elements } = await boot(t);
  const doc = /** @type {any} */ (editor.ownerDocument);
  const more = Object.assign(new EventTarget(), { focus() { doc.activeElement = more; } });
  const menu = { querySelector: (/** @type {string} */ s) => s === 'ui-popover-trigger button' && more };
  Object.assign(elements.get('reset'), { closest: (/** @type {string} */ s) => s === 'ui-popover' && menu });
  pressReset(elements);
  await setImmediate();
  elements.get('undo-reset').focus();
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  await setImmediate();
  assert.equal(elements.get('undo-reset').hidden, true);
  assert.equal(doc.activeElement, more);
});

test('a failed reset says so plainly and keeps the page', async (t) => {
  const { editor, elements, fetch, text } = await boot(t);
  const page = editor.section;
  fetch.mock.mockImplementation(async () => Response.json({ error: 'Disk is full.' }, { status: 500 }));
  pressReset(elements);
  await setImmediate();
  assert.equal(editor.section, page);
  assert.equal(text('draft-error'), 'Could not reset the page. The page is unchanged. Disk is full.');
  assert.equal(text('reset-status'), '');
  assert.equal(elements.get('undo-reset').hidden, true);
});

test('the next edit ends the Undo reset offer, and a failed undo keeps it', async (t) => {
  const { editor, elements, fetch, text } = await boot(t);
  pressReset(elements);
  await setImmediate();
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError('offline'); }, fetch.mock.callCount());
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  await setImmediate();
  assert.equal(text('draft-error'),
    'Could not undo the reset. The page is unchanged. '
    + 'Couldn’t reach the editor’s server. Try again in a moment.');
  assert.equal(elements.get('undo-reset').hidden, false);
  assert.equal(editor.section.blocks.length, 4);

  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(elements.get('undo-reset').hidden, true);
  assert.equal(text('reset-status'), '');
});

test('after Reset, the bar’s Undo and ⌘Z undo the reset, until the next edit gives them back', async (t) => {
  const setup = await boot(t);
  const { editor, elements, fetch, text, doc } = setup;
  const page = editor.section;
  const { document, KeyboardEvent } = new JSDOM('<div id="host"></div>').window;
  const own = [];
  const bar = createChromeBar(document, { frame: 'wide', onFrame() {}, onUndo: () => own.push('undo') });
  const host = Object.assign(document.getElementById('host'), { undo: () => own.push('host') });
  host.append(bar.bar);
  const at = doc.querySelector;
  doc.querySelector = (/** @type {string} */ s) => (s === 'bp-agility [data-slot=agility-bar]' ? bar.bar : at(s));
  const state = { frame: 'wide', canUndo: false, undoTitle: '', readOnly: false };
  bar.sync(state);
  const offered = () => [bar.undoHost.hasAttribute('disabled'), bar.undoSlot.title];
  assert.deepEqual(offered(), [true, 'Undo'], 'nothing to undo before the reset');
  const undone = async (/** @type {() => void} */ press) => {
    pressReset(elements);
    await setImmediate();
    assert.deepEqual(offered(), [false, 'Undo: reset']);
    press();
    await setImmediate();
    const [path, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(`${options.method} ${path}`, 'PUT /api/draft');
    assert.deepEqual(editor.section, page);
    assert.equal(text('reset-status'), 'Reset undone: the page has its 8 blocks again.');
    assert.equal(elements.get('undo-reset').hidden, true);
    assert.deepEqual(offered(), [true, 'Undo'], 'one undo each');
  };
  await undone(() => bar.undoSlot.click());
  const key = new KeyboardEvent('keydown', { key: 'z', metaKey: true, cancelable: true, bubbles: true });
  await undone(() => bar.bar.dispatchEvent(key));
  assert.equal(key.defaultPrevented, true);
  await undone(() => barUndo(host));
  assert.deepEqual(own, [], 'the editor had no step of its own');

  // A step of the editor's own comes first, and once an edit is saved the bar's Undo is the editor's again.
  pressReset(elements);
  await setImmediate();
  bar.sync({ ...state, canUndo: true, undoTitle: 'Undo Moved Heading' });
  bar.undoSlot.click();
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  bar.sync(state);
  assert.equal(elements.get('undo-reset').hidden, true);
  assert.deepEqual(offered(), [true, 'Undo']);
  barUndo(host);
  assert.deepEqual(own, ['undo', 'undo']);
});

test('after Undo reset, the bar’s Redo and ⌘⇧Z reset the page again, until the next edit', async (t) => {
  const { editor, elements, fetch, text, doc } = await boot(t);
  const page = editor.section;
  const { document, KeyboardEvent } = new JSDOM('<div id="host"></div>').window;
  const own = [];
  const bar = createChromeBar(document, { frame: 'wide', onFrame() {}, onUndo() {}, onRedo: () => own.push('redo') });
  const host = Object.assign(document.getElementById('host'), { undo() {}, redo: () => own.push('host') });
  host.append(bar.bar);
  const at = doc.querySelector;
  doc.querySelector = (/** @type {string} */ s) => (s === 'bp-agility [data-slot=agility-bar]' ? bar.bar : at(s));
  bar.sync({ frame: 'wide', canUndo: false, undoTitle: '', readOnly: false });
  const redo = bar.toolbar.querySelector('[aria-label=Redo]');
  const slot = /** @type {HTMLElement} */ (redo.querySelector('[data-slot=button]'));
  const offered = () => [redo.hasAttribute('disabled'), slot.title];
  pressReset(elements);
  await setImmediate();
  const redone = async (/** @type {() => void} */ press) => {
    barUndo(host);
    await setImmediate();
    assert.deepEqual(editor.section, page);
    assert.deepEqual(offered(), [false, 'Redo: reset']);
    press();
    await setImmediate();
    const [path, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(`${options.method} ${path}`, 'POST /api/reset');
    assert.equal(editor.section.blocks.length, 4);
    assert.equal(text('reset-status'), 'Redid: reset the page.');
    assert.equal(elements.get('undo-reset').hidden, false);
    assert.deepEqual([bar.undoSlot.title, ...offered()], ['Undo: reset', true, 'Redo'], 'one press, one redo');
  };
  await redone(() => slot.click());
  const keys = { key: 'z', metaKey: true, shiftKey: true, cancelable: true, bubbles: true };
  const key = new KeyboardEvent('keydown', keys);
  await redone(() => slot.dispatchEvent(key));
  assert.equal(key.defaultPrevented, true);
  await redone(() => barUndo(host, 'redo'));
  assert.deepEqual(own, []);
  // The next saved edit takes the reset back from Redo.
  barUndo(host);
  await setImmediate();
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.deepEqual(offered(), [true, 'Redo']);
  barUndo(host, 'redo');
  assert.deepEqual(own, ['redo']);
});

/** Boots on the starting page, then saves the author's edit of its blocks. @param {import('node:test').TestContext} t
 * @param {(blocks: any[]) => any[]} edit */
async function edited(t, edit) {
  const setup = await boot(t, true);
  setup.editor.section = { ...setup.initial.section, blocks: edit(structuredClone(setup.initial.section.blocks)) };
  setup.editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  return setup;
}

test('after only a move, Reset names the edits it removes and brings back, never a count that did not change',
  async (t) => {
    const { editor, elements, text } = await edited(t, (blocks) => blocks.reverse());
    pressReset(elements);
    assert.equal(text('reset-detail'), 'Your edits will be removed. Undo reset brings them back.');
    await setImmediate();
    assert.equal(text('reset-status'), 'The page is back to its starting blocks. Undo reset brings back your edits.'
      + ' ⌘Z (or Ctrl+Z) works too.');
    elements.get('undo-reset').dispatchEvent(new Event('action'));
    await setImmediate();
    assert.equal(text('reset-status'), 'Reset undone: your edits are back.');
    assert.equal(editor.section.blocks.length, 4);
  });

test('when the count changed, Reset still counts the blocks it removes', async (t) => {
  const { elements, text } = await edited(t, (blocks) => blocks.slice(1));
  pressReset(elements);
  assert.equal(text('reset-detail'), 'Your 3 blocks will be removed. Undo reset brings them back.');
  await setImmediate();
  assert.equal(text('reset-status'), 'The page is back to its 4 blocks. Undo reset brings back your 3 blocks.'
    + ' ⌘Z (or Ctrl+Z) works too.');
});
