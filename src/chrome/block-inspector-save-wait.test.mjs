// The fields beside the canvas while the page is being replaced (Reset, Undo reset, or loading the newer version). They
// used to stay open, and what was typed then was kept if the page stayed. When the page did come it was lost without a
// word, so now they take nothing meanwhile (docs/TEXT-OWNER.md, "Load newer version, Reset, Undo reset"). What stood in
// them already is still there if the page stays. During the save of an edit nothing is closed and nothing waits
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

/** The heading's fields, with a letter as a browser types it: only where it is taken. @param {any} t */
function fields(t) {
  const parts = saving(), { window, doc, editor } = parts;
  t.after(() => window.close());
  editor.dispatchEvent(new window.Event('bp-agility:select'));
  const field = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (
    doc.querySelector(`.inspector [name=${name}]`));
  const type = (/** @type {HTMLInputElement} */ input, /** @type {string} */ words) => {
    input.focus();
    if (input.readOnly) return;
    input.value += words;
    input.dispatchEvent(new window.Event('input'));
  };
  const apply = /** @type {HTMLElement} */ (
    doc.querySelector('.inspector ui-button[aria-label=Apply] [data-slot=button]'));
  apply.tabIndex = 0;
  return { ...parts, heading: field('heading'), anchor: field('anchor'), type, apply };
}

test('while the page is replaced no field takes a key, and each is open again when it is let go', async (t) => {
  const { editor, calls, save, heading, anchor, type, apply } = fields(t), before = heading.value;
  await save(true);
  for (const input of [heading, anchor]) {
    assert.equal(input.readOnly, true);
    type(input, 'lost');
  }
  apply.focus();
  assert.deepEqual([heading.value, anchor.value, calls], [before, '', []]);
  await save(false);
  assert.equal(anchor.readOnly, false);
  type(anchor, 'hours');
  apply.focus();
  assert.deepEqual(calls, [['apply', { op: 'patch-block', id: 'h1', set: { anchor: 'hours' } }]]);
  assert.equal(editor.section.blocks[0].anchor, 'hours');
});

for (const failed of [false, true]) {
  test(`words that stood in a field before are still there ${failed ? 'when it fails' : 'after'}, and Apply takes them`,
    async (t) => {
      const { calls, save, anchor, type, apply } = fields(t);
      type(anchor, 'hours');
      await save(true);
      apply.click();
      assert.deepEqual([anchor.value, calls], ['hours', []], 'nothing reaches the page meanwhile');
      await save(false, failed);
      assert.equal(anchor.value, 'hours');
      apply.click();
      assert.deepEqual(calls, [['apply', { op: 'patch-block', id: 'h1', set: { anchor: 'hours' } }], ['focus', 'h1']]);
    });
}
