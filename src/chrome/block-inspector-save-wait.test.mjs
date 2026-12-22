// Typing into an inspector field while the page is being replaced (a reset, or loading the newer version): every key is
// kept, and the Tab out of the field applies it if the page stays. During the save of an edit nothing waits
// (../../test/late-while-saving.test.mjs).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function saving() {
  const { window } = new JSDOM('<bp-agility></bp-agility><aside class="inspector"></aside><div class="details"></div>');
  const { document: doc } = window;
  /** @type {unknown[]} */ const calls = [];
  const host = /** @type {any} */ (doc.querySelector('bp-agility'));
  const editor = Object.defineProperties(host, Object.getOwnPropertyDescriptors({
    section: createM1Page(), selected: ['h1'], fields: [],
    get readOnly() { return host.hasAttribute('readonly') || host.hasAttribute('draft-saving'); },
    set readOnly(value) { host.toggleAttribute('readonly', value); },
    /** @param {any} op */
    apply(op) {
      calls.push(['apply', op]);
      if (this.readOnly) return false;
      this.section = applyBlockPatch(this.section, op).section;
      return true;
    },
    /** @param {string} id */
    focusBlock(id) { calls.push(['focus', id]); return true; },
    deleteBlock() { calls.push(['delete']); return true; },
  }));
  let busy = false;
  /** @type {(busy: boolean) => void} */ let follow = () => {};
  const details = /** @type {Element} */ (doc.querySelector('.details'));
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    mountBlockInspector(/** @type {any} */ ({
      doc, editor, details, inspector: doc.querySelector('.inspector'), nav: details, getDraft: () => ({ rev: '1' }),
      isBusy: () => busy, onBusy: (/** @type {typeof follow} */ cb) => { follow = cb; return () => {}; },
      setFields: () => {},
    }));
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  // As the standalone shell does while it replaces the page: the mark, busy and draft-unsaved together, then the busy
  // panels are told.
  const save = async (/** @type {boolean} */ on, failed = false) => {
    busy = on;
    if (on) editor.setAttribute('draft-saving', 'load');
    else editor.removeAttribute('draft-saving');
    editor.toggleAttribute('draft-unsaved', failed);
    follow(on);
    await setImmediate();
  };
  return { window, doc, editor, calls, save };
}

test('keys typed while the page is held are kept, and the Tab out applies them when it is let go', async (t) => {
  const { window, doc, editor, calls, save } = saving();
  t.after(() => window.close());
  editor.dispatchEvent(new window.Event('bp-agility:select'));
  const anchor = /** @type {HTMLInputElement} */ (doc.querySelector('.inspector [name=anchor]'));
  const apply = /** @type {HTMLElement} */ (
    doc.querySelector('.inspector ui-button[aria-label=Apply] [data-slot=button]'));
  await save(true);
  assert.equal(anchor.readOnly, false, 'the next field takes keys meanwhile');
  anchor.focus();
  anchor.value = 'hours';
  anchor.dispatchEvent(new window.Event('input'));
  // Tab onto Apply while the save still runs: nothing reaches the read-only editor, and nothing is lost.
  apply.tabIndex = 0;
  apply.focus();
  assert.deepEqual(calls, []);
  assert.equal(anchor.value, 'hours');
  await save(false);
  assert.deepEqual(calls, [['apply', { op: 'patch-block', id: 'h1', set: { anchor: 'hours' } }]]);
  assert.equal(editor.section.blocks[0].anchor, 'hours');
  assert.equal(doc.activeElement, apply, 'focus stays where the Tab put it');
});

test('a field the author is still in when the save ends waits for its own Tab out', async (t) => {
  const { window, doc, editor, calls, save } = saving();
  t.after(() => window.close());
  editor.dispatchEvent(new window.Event('bp-agility:select'));
  const heading = /** @type {HTMLInputElement} */ (doc.querySelector('.inspector [name=heading]'));
  const anchor = /** @type {HTMLInputElement} */ (doc.querySelector('.inspector [name=anchor]'));
  await save(true);
  heading.focus();
  heading.value = 'Opening';
  heading.dispatchEvent(new window.Event('input'));
  anchor.focus();
  await save(false);
  assert.deepEqual(calls, [], 'the author is in Link target: its own Tab or Enter applies');
  anchor.blur();
  assert.deepEqual(calls, [['apply', { op: 'patch-block', id: 'h1', set: { heading: 'Opening' } }]]);
});

test('a save that fails while Apply waits applies nothing on top, keeps the words and says why beside Apply',
  async (t) => {
    const { window, doc, editor, calls, save } = saving();
    t.after(() => window.close());
    editor.dispatchEvent(new window.Event('bp-agility:select'));
    const anchor = /** @type {HTMLInputElement} */ (doc.querySelector('.inspector [name=anchor]'));
    const apply = /** @type {HTMLElement} */ (
      doc.querySelector('.inspector ui-button[aria-label=Apply] [data-slot=button]'));
    const note = () => doc.querySelector('.inspector [data-slot=agility-block-actions] [role=alert]');
    await save(true);
    anchor.focus();
    anchor.value = 'hours';
    anchor.dispatchEvent(new window.Event('input'));
    apply.tabIndex = 0;
    apply.focus();
    apply.click();
    await save(false, true);
    assert.deepEqual(calls, [], 'nothing is applied on the draft the server does not have');
    assert.equal(anchor.value, 'hours', 'the words stay in the field');
    assert.equal(editor.section.blocks[0].anchor, createM1Page().blocks[0].anchor);
    assert.match(note()?.textContent ?? '', /^Not applied: the edit before it didn’t save\. Your words are still/);
    assert.equal(note()?.hasAttribute('hidden'), false);
    assert.equal(doc.activeElement, apply, 'focus stays on Apply');
    // A retry that saves clears the note; Apply then applies the kept words.
    await save(true);
    assert.equal(note()?.hasAttribute('hidden'), true);
    await save(false);
    apply.click();
    assert.deepEqual(calls, [['apply', { op: 'patch-block', id: 'h1', set: { anchor: 'hours' } }], ['focus', 'h1']]);
  });
