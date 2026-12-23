import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { mountConflict, unsavedText } from './standalone-conflict.js';
import { HOLDS_WHAT } from './standalone-save-state.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** The save status, Retry save and an editor holding the M1 page with one unsaved heading. */
function mount(/** @type {{ load?: () => Promise<undefined>, write?: (text: string) => Promise<void> }} */ opts = {}) {
  const { window } = new JSDOM(
    '<p id="draft-error"></p><ui-button id="retry-save"><button data-slot="button">Retry save</button></ui-button>'
    + '<main></main>');
  const doc = window.document;
  /** @type {string[]} */ const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: opts.write ?? (async (/** @type {string} */ text) => { copied.push(text); }) },
  });
  const saved = { section: createM1Page(), rev: '1' };
  const el = Object.assign(doc.createElement('div'), {
    section: structuredClone(saved.section),
    /** @type {string[]} */ focused: [],
    focusBlock(/** @type {string} */ id) { this.focused.push(id); return true; },
  });
  el.section.blocks[0].heading = 'Welcome, edited here';
  doc.querySelector('main').append(el);
  let loads = 0;
  const newer = { section: { ...createM1Page(), blocks: createM1Page().blocks.slice(1) }, rev: '2' };
  const conflict = mountConflict(/** @type {never} */ (el), doc.getElementById('retry-save'), {
    load: async () => { loads += 1; return opts.load ? opts.load() : newer; },
    saved: () => saved,
  });
  const part = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (doc.querySelector(selector));
  const press = (/** @type {string} */ id) => part(`#${id}`).dispatchEvent(new window.Event('action'));
  const answer = (/** @type {string | undefined} */ returnValue) => part('ui-dialog').dispatchEvent(
    new window.CustomEvent('openchange', { detail: { value: false, returnValue } }));
  return { doc, el, conflict, copied, part, press, answer, loads: () => loads, newer };
}

test('a conflict shows Load the newer version and Copy my edit, and holds Publish request with its reason', () => {
  const { el, conflict, part } = mount();
  const wrap = part('[data-slot=agility-conflict]');
  assert.equal(wrap.hidden, true);
  assert.equal(part('#retry-save').nextElementSibling, wrap, 'right under the save status and Retry save');
  conflict.sync(true, false);
  assert.equal(wrap.hidden, false);
  assert.deepEqual([...wrap.querySelectorAll('button')].map((b) => b.textContent),
    ['Load the newer version', 'Copy my edit']);
  assert.equal(el.getAttribute('draft-unsaved'), 'conflict');
  assert.equal(part('[role=status]').textContent, '');
  assert.doesNotMatch(wrap.textContent, /overwrite|replace theirs/i, 'no way to overwrite the other version');
  conflict.sync(true, true);
  assert.equal(part('#load-newer').hasAttribute('disabled'), true, 'held while a load runs');
  conflict.sync(false, false);
  assert.equal(wrap.hidden, true);
});

test('Copy my edit copies the unsaved block’s words, says Copied., and keeps focus on the button', async () => {
  const { doc, conflict, copied, part, press } = mount();
  conflict.sync(true, false);
  const button = part('#copy-edit button');
  button.focus();
  press('copy-edit');
  await setImmediate();
  assert.deepEqual(copied, ['Welcome, edited here']);
  assert.equal(part('[data-slot=agility-conflict] [role=status]').textContent, 'Copied.');
  assert.equal(doc.activeElement, button);
  conflict.sync(false, false);
  conflict.sync(true, false);
  assert.equal(part('[data-slot=agility-conflict] [role=status]').textContent, '', 'a new conflict starts clean');
});

test('Copy my edit says so when the clipboard refuses or the page has no words', async () => {
  const refused = mount({ write: async () => { throw new Error('denied'); } });
  refused.conflict.sync(true, false);
  refused.press('copy-edit');
  await setImmediate();
  assert.match(refused.part('[data-slot=agility-conflict] [role=status]').textContent, /^Couldn’t copy\. Select/);

  const empty = mount();
  empty.el.section = { ...empty.el.section, blocks: [] };
  empty.conflict.sync(true, false);
  empty.press('copy-edit');
  await setImmediate();
  assert.deepEqual(empty.copied, []);
  assert.equal(empty.part('[data-slot=agility-conflict] [role=status]').textContent,
    'Nothing to copy: the page has no words.');
});

test('the note says what is not in the copy: words not applied yet, and pictures, each as what it is', async () => {
  const words = 'words in a form or field you haven’t applied', picture = 'the picture from your computer';
  const coming = 'the picture that is still on its way', none = {}, both = { words: true, picture: true };
  for (const [held, src, want] of /** @type {[object, string, string][]} */ ([[none, '', 'Copied.'],
    [{ words: true }, '', `Copied. Not in the copy: ${words}.`],
    [{ picture: true }, '', `Copied. Not in the copy: ${coming}.`],
    [both, '', `Copied. Not in the copy: ${words}, and ${coming}.`],
    [none, 'data:image/png;base64,AAAA', `Copied. Not in the copy: ${picture}.`],
    [{ words: true }, 'data:image/png;base64,AAAA', `Copied. Not in the copy: ${words}, and ${picture}.`]])) {
    const { el, conflict, copied, part, press } = mount();
    Object.assign(el, { [HOLDS_WHAT]: () => held });
    if (src) Object.assign(el.section.blocks.find((block) => block.type === 'figure'), { src });
    conflict.sync(true, false);
    press('copy-edit');
    await setImmediate();
    assert.equal(part('[data-slot=agility-conflict] [role=status]').textContent, want);
    assert.match(copied[0], /Welcome, edited here/);
  }
});

test('Load asks first, says how to keep the edit’s words, and moves focus to the first block once loaded', async () => {
  const { el, conflict, part, press, answer, loads, doc } = mount();
  conflict.sync(true, false);
  const dialog = /** @type {HTMLElement & { open?: boolean }} */ (part('ui-dialog'));
  assert.equal(part('ui-dialog-title').textContent, 'Load the newer version?');
  press('load-newer');
  assert.equal(part('ui-dialog-description').textContent,
    'Your unsaved edit will be lost. Press Copy my edit first to keep its words.');
  assert.equal(dialog.open, true);
  assert.equal(loads(), 0, 'nothing loads before the confirm');

  answer(undefined);
  await setImmediate();
  assert.equal(loads(), 0, 'Cancel or Esc loads nothing');
  assert.equal(doc.activeElement, part('#load-newer button'), 'and focus goes back to Load');

  press('load-newer');
  answer('load');
  await setImmediate();
  assert.equal(loads(), 1);
  assert.deepEqual(el.focused, ['p1'], 'focus on the newer page’s first block');
});

test('Load says that a picture on its way will be lost, and doesn’t call it words', () => {
  const { el, conflict, part, press } = mount();
  let held = { picture: true, words: false };
  Object.assign(el, { section: createM1Page(), [HOLDS_WHAT]: () => held });
  conflict.sync(true, false);
  const said = () => { press('load-newer'); return part('ui-dialog-description').textContent; };
  assert.equal(said(), 'The picture on its way will be lost. This can’t be undone.');
  held = { picture: true, words: true };
  assert.equal(said(), 'Words you haven’t applied and the picture on its way will be lost. This can’t be undone.');
  el.section.blocks[0].heading = 'Mine';
  const copy = 'will be lost. Press Copy my edit first to keep the edit’s words.';
  assert.equal(said(), `Your unsaved edit, words you haven’t applied and the picture on its way ${copy}`);
  held.words = false;
  assert.equal(said(), `Your unsaved edit and the picture on its way ${copy}`);
});

test('Load asks about words that are only in an open form or field, and says that they will be lost', async () => {
  const { el, conflict, part, press, loads } = mount();
  let open = true;
  Object.assign(el, { section: createM1Page(), [HOLDS_WHAT]: () => ({ words: open }) });
  conflict.sync(true, false);
  assert.equal(part('#copy-edit').hidden, true, 'the page itself has nothing to copy');
  press('load-newer');
  const dialog = /** @type {HTMLElement & { open?: boolean }} */ (part('ui-dialog'));
  assert.equal(dialog.open, true);
  assert.match(part('ui-dialog-description').textContent, /^Words you haven’t applied will be lost\./);
  assert.equal(loads(), 0);
  el.section.blocks[0].heading = 'Mine';
  press('load-newer');
  assert.equal(part('ui-dialog-description').textContent,
    'Your unsaved edit and words you haven’t applied will be lost. Press Copy my edit first to keep the edit’s words.');
  dialog.open = open = false;
  el.section = createM1Page();
  press('load-newer');
  await setImmediate();
  assert.deepEqual([dialog.open, loads()], [false, 1], 'nothing to lose, nothing to ask');
});

test('Load says what is kept: an open text goes to Recovered text, and the words of a form are lost', async () => {
  const { el, conflict, part, press, copied, loads } = mount();
  let held = { words: true, text: true };
  Object.assign(el, { section: createM1Page(), [HOLDS_WHAT]: () => held });
  conflict.sync(true, false);
  const kept = 'The open text goes to Recovered text.';
  const says = () => {
    press('load-newer');
    return part('ui-dialog-description').textContent;
  };
  assert.equal(says(), `Words you haven’t applied will be lost. This can’t be undone. ${kept}`);
  held = { words: false, text: true };
  el.section.blocks[0].heading = 'Mine';
  assert.equal(says(), `Your unsaved edit will be lost. Press Copy my edit first to keep its words. ${kept}`);
  conflict.sync(true, false);
  press('copy-edit');
  await setImmediate();
  assert.equal(part('[data-slot=agility-conflict] [role=status]').textContent,
    'Copied. Not in the copy: the text you have open.');
  assert.ok(!copied[0].includes('Half'));
  /** @type {any} */ (part('ui-dialog')).open = false;
  el.section = createM1Page();
  press('load-newer');
  await setImmediate();
  assert.equal(/** @type {any} */ (part('ui-dialog')).open, false, 'nothing is lost, so nothing is asked');
  assert.equal(loads(), 1);
});

test('a load that fails keeps focus on Load', async () => {
  const { el, conflict, press, answer, doc, part } = mount({ load: async () => undefined });
  conflict.sync(true, false);
  press('load-newer');
  answer('load');
  await setImmediate();
  assert.deepEqual(el.focused, []);
  assert.equal(doc.activeElement, part('#load-newer button'));
});

test('unsavedText: the one changed block, else the whole page as plain text', () => {
  const saved = createM1Page();
  const one = structuredClone(saved);
  one.blocks[3].label = 'Back up';
  assert.equal(unsavedText(one, saved), 'Back up');
  const two = structuredClone(one);
  two.blocks[1].text = 'New words';
  assert.equal(unsavedText(two, saved), ['Welcome', 'New words',
    'A triangle centered on a plain background.\nA study in simple shapes.', 'Back up'].join('\n\n'));
  const moved = structuredClone(saved);
  moved.blocks.reverse();
  assert.match(unsavedText(moved, saved), /^Return to the top\n\n/, 'a move copies the page in its new order');
  assert.equal(unsavedText(null, saved), '');
});
