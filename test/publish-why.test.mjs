// A press on Publish request while it waits: the page's own markup, bar and header, in each state of the bar.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { EMPTY_SLOT } from '../src/canvas/empty-page.js';
import { chromeState, publishBlock } from '../src/element/history-view.js';
import { createProofState } from '../src/element/proof.js';
import { checkRunning, createChromeBar, NOT_CHECKED, NOTHING_TO_CHECK, WAITS } from '../src/chrome/bar.js';
import { LEADS } from '../src/chrome/publish-why.js';
import { putSaid, sayIn } from '../src/chrome/said-place.js';
import { mountHeader, mountMore } from '../src/chrome/standalone-header.js';

const PAGE = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const NAME = 'Publish request';
const turn = () => new Promise((done) => setTimeout(done));

function open() {
  const { window } = new JSDOM(PAGE), doc = window.document;
  Object.assign(window, { matchMedia: () => new window.EventTarget() });
  let published = 0;
  const { bar, sync } = createChromeBar(doc, { frame: 'wide', onFrame() {}, onUndo() {},
    onPublishRequest() { published += 1; } });
  const editor = doc.createElement('div');
  // Load belongs to a conflict, Show to a blocked result, Start again to an empty page.
  editor.innerHTML = '<ui-button id="load-newer"><button data-slot="button">Load</button></ui-button>'
    + `<div data-slot="${EMPTY_SLOT}"><ui-button><button data-slot="button">Start again</button></ui-button></div>`;
  editor.prepend(bar);
  doc.querySelector('main')?.prepend(editor);
  mountMore(doc);
  mountHeader({ doc, editor, nav: doc.querySelector('.top nav') });
  const group = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-publish]'));
  const button = /** @type {HTMLElement} */ (group.querySelector('[data-slot=button]'));
  const line = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-publish-why]'));
  const state = (/** @type {string} */ proofBlock, readOnly = false, waits = '') =>
    sync({ frame: 'wide', canUndo: false, undoTitle: '', readOnly, proofBlock, waits });
  state(NOT_CHECKED);
  /** Something else that is said in the bar. @param {'answer' | 'error'} kind */
  const other = (kind) => {
    const node = doc.createElement('p');
    putSaid(editor, [node], kind);
    return node;
  };
  return { doc, window, group, button, line, state, other, published: () => published };
}
const at = (/** @type {Document} */ doc) => {
  const node = doc.activeElement;
  return node === doc.body ? '' : node?.closest('ui-button')?.id || node?.id || node?.textContent;
};
/** @param {ReturnType<typeof open>} page @param {string} says @param {string} leads */
async function pressed({ doc, button, line, published }, says, leads) {
  const from = button.title;
  button.click();
  assert.deepEqual([line.textContent, at(doc)], [says, leads], from);
  assert.equal(published(), 0, 'nothing is published');
  assert.equal(button.textContent, NAME);
  assert.equal(button.closest('ui-button')?.getAttribute('aria-label'), NAME, 'its name is the same');
  assert.ok(button.hasAttribute('data-disabled'));
  assert.equal(doc.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent + '.',
    says.endsWith('again.') || says.endsWith('below.') ? `${says}.` : says, 'the reason describes it');
  await turn();
  assert.equal(line.textContent, says, 'it stays until the reason changes');
}

test('each reason is said as it stands, and leads to the one next thing', async () => {
  const page = open(), { doc, state, group, button } = page;
  assert.ok(button.closest('ui-button')?.hasAttribute('focusable-when-disabled'), 'a Tab stop while it waits');
  await pressed(page, 'Run Check page first.', 'check');
  checkRunning(group, false, true);
  await pressed(page, 'Check page couldn’t run. Try again.', 'check');
  state('Fix the issues in Proof first');
  doc.getElementById('proof-status')?.setAttribute('tabindex', '0');
  await pressed(page, 'Fix the issues in Proof first.', 'proof-status');
  /** @type {HTMLElement} */ (doc.getElementById('proof-issues')).innerHTML =
    '<li>One <ui-button><button data-slot="button">Show A</button></ui-button></li>'
    + '<li>Two <ui-button><button data-slot="button">Show B</button></ui-button></li>';
  await pressed(page, 'Fix the issues in Proof first.', 'Show A');
  state('Retry save first');
  await pressed(page, 'Retry save first.', 'retry-save');
  state('Load the newer version first');
  await pressed(page, 'Load the newer version first.', 'load-newer');
  state(NOTHING_TO_CHECK);
  await pressed(page, 'No blocks yet. Use Start again below.', 'Start again');
});

test('a reason that passes by itself is said, and focus stays where it was', async () => {
  const page = open(), { doc, state, group, button } = page;
  button.tabIndex = 0;
  button.focus();
  checkRunning(group, true);
  await pressed(page, 'Waiting for Check page.', NAME);
  state('', true);
  await pressed(page, 'The editor is read-only.', NAME);
  assert.equal(doc.activeElement, button);
});

test('a press during a save is answered again when it lands, for an author who is still there, and once', async () => {
  const { doc, window, button, line, state } = open();
  const check = /** @type {HTMLElement} */ (doc.querySelector('#check button'));
  button.tabIndex = 0;
  const press = () => {
    button.focus();
    state(NOT_CHECKED, false, WAITS.save);
    button.click();
    assert.deepEqual([line.textContent, doc.activeElement], ['Wait for the save to finish.', button]);
  };
  press();
  state(NOT_CHECKED);
  await turn();
  await turn();
  assert.deepEqual([line.textContent, at(doc)], ['Run Check page first.', 'check']);
  // A later save is no matter of that press.
  button.focus();
  state(NOT_CHECKED, false, WAITS.save);
  await turn();
  state(NOT_CHECKED);
  await turn();
  await turn();
  assert.deepEqual([line.textContent, doc.activeElement], ['', button]);
  // An author who has scrolled on is told, and neither focus nor the page moves.
  for (const type of ['wheel', 'touchmove', 'keydown']) {
    press();
    window.dispatchEvent(new window.Event(type));
    state(NOT_CHECKED);
    await turn();
    await turn();
    assert.deepEqual([line.textContent, doc.activeElement], ['Run Check page first.', button], type);
  }
  // Nor is an author who has gone on fetched back. A save that failed leads to its own way out.
  press();
  check.focus();
  state('Retry save first');
  await turn();
  await turn();
  assert.deepEqual([line.textContent, at(doc)], ['', 'check']);
  press();
  state('Retry save first');
  await turn();
  await turn();
  assert.deepEqual([line.textContent, at(doc)], ['Retry save first.', 'retry-save']);
});

test('only a page its host holds is read-only: a save and a page on its way are waited for', () => {
  const none = () => '', no = () => false;
  const ctrl = /** @type {any} */ ({ undoTitle: none, moveUndo: none, moveRedo: none, activeFrame: () => 'wide',
    rawSection: null, availableFrames: () => ['wide'], canUndo: no, isReadOnly: no, proofBlock: () => NOT_CHECKED });
  const state = (/** @type {Record<string, string>} */ attributes) => chromeState(/** @type {any} */ ({
    readOnly: Object.keys(attributes).length > 0, redoTitle: none, canRedo: no,
    getAttribute: (/** @type {string} */ name) => attributes[name] ?? null }), ctrl);
  assert.deepEqual([{}, { 'draft-saving': 'save' }, { 'draft-saving': 'load' }, { readonly: '' },
    { readonly: '', 'draft-saving': 'save' }, { readonly: '', 'draft-saving': 'load' }]
    .map((attributes) => state(attributes).waits),
  [undefined, WAITS.save, WAITS.load, undefined, undefined, WAITS.load]);
  assert.equal(state({ 'draft-saving': 'save' }).proofBlock, NOT_CHECKED);
});

test('the answer goes with its reason, and a page that can be published has none', async () => {
  const { button, line, state, published } = open();
  button.click();
  state(NOT_CHECKED);
  await turn();
  assert.equal(line.textContent, 'Run Check page first.', 'the same reason, written again');
  state('');
  await turn();
  assert.deepEqual([line.textContent, button.style.cursor], ['', '']);
  button.click();
  assert.deepEqual([published(), line.textContent], [1, ''], 'the press is the bar’s own');
  state(NOT_CHECKED);
  await turn();
  assert.equal(line.textContent, '', 'and nothing is said before the next press');
});

test('it goes for good once something else is said in its place', async () => {
  const { button, line, other } = open(), moved = other('answer');
  button.click();
  assert.equal(line.parentElement?.hidden, false);
  sayIn(moved, 'Moved to the top.');
  await turn();
  sayIn(moved, '');
  await turn();
  assert.deepEqual([line.textContent, line.parentElement?.hidden], ['', true]);
  button.click();
  assert.equal(line.textContent, 'Run Check page first.', 'the next press says it again');
});

test('an error that stands keeps its place: the reason is read out, and focus moves', async () => {
  const { doc, button, line, state, other } = open(), error = other('error');
  state('Retry save first');
  sayIn(error, 'Draft not saved.');
  button.click();
  assert.deepEqual([line.textContent, error.parentElement?.hidden, at(doc)], ['', false, 'retry-save']);
  const aloud = doc.querySelector('[data-slot=agility-said-aloud]');
  for (let i = 0; i < 50 && !aloud?.textContent?.includes('Retry'); i += 1) await new Promise((d) => setTimeout(d, 10));
  assert.match(aloud?.textContent ?? '', /Retry save first\./);
  sayIn(error, '');
  await turn();
  assert.equal(line.parentElement?.hidden, true, 'and it doesn’t turn up when the error goes');
});

test('the reasons are those that the editor gives', () => {
  const proof = createProofState(() => {}, () => {}), page = { blocks: [{ id: 'a', type: 'paragraph' }] };
  const blocked = (/** @type {string[]} */ ids) => {
    proof.setProof({ status: 'fail', rev: '1', laws: ids.map((id) => ({ id, status: 'fail', measured: 1 })) });
    return proof.blocker('1', true, page);
  };
  const host = (/** @type {string | null} */ unsaved) => publishBlock(
    /** @type {any} */ ({ getAttribute: () => unsaved }), /** @type {any} */ ({ proofBlock: () => '' }));
  for (const reason of [blocked(['missing-alt']), blocked(['missing-alt', 'skipped-heading-level']), host(''),
    host('reset'), host('conflict')]) assert.ok(LEADS[reason], reason);
});
