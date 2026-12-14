import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const TAKEN = 'Heading “More” already uses #more. Pick another link target.';

function fixture() {
  const html = '<bp-agility></bp-agility><aside class="inspector"></aside><div class="details"></div>';
  const { window } = new JSDOM(html, { pretendToBeVisual: true });
  const { document: doc } = window;
  const calls = [];
  const host = doc.querySelector('bp-agility');
  const section = createM1Page();
  section.blocks.push({ id: 'h2', type: 'heading', level: 2, heading: 'More', anchor: 'more' });
  const editor = Object.defineProperties(host, Object.getOwnPropertyDescriptors({
    section, selected: [], readOnly: false,
    apply(op) {
      calls.push(op);
      this.section = applyBlockPatch(this.section, op).section;
      host.dispatchEvent(new window.Event('bp-agility:ops'));
      return true;
    },
    focusBlock() { return true; },
  }));
  const inspector = doc.querySelector('.inspector');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    const details = doc.querySelector('.details');
    mountBlockInspector({
      doc, editor, details, inspector, nav: details, getDraft: () => undefined,
      isBusy: () => editor.readOnly, onBusy: () => () => {}, setFields: () => {},
    });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const panel = inspector.firstElementChild;
  const $ = (selector) => panel.querySelector(selector);
  const select = (id) => {
    editor.selected = [id];
    editor.dispatchEvent(new window.Event('bp-agility:select'));
  };
  const edit = (name, value) => {
    $(`[name=${name}]`).value = value;
    $(`[name=${name}]`).dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const press = (node) => node.querySelector('[data-slot=button]').dispatchEvent(new window.Event('click'));
  const picker = $('ui-select[aria-label="Link to a heading"]');
  return { window, editor, panel, calls, $, select, edit, press, picker };
}

test('a heading offers a link target from its words, and applying it saves the name', () => {
  const { editor, calls, $, select, press } = fixture();
  select('h1');
  const field = $('[name=anchor]').closest('ui-field');
  assert.equal(field.querySelector('ui-field-label').textContent, 'Link target');
  const offer = field.querySelector('ui-button[aria-label^="Use #"]');
  assert.deepEqual([offer.hidden, offer.textContent, offer.getAttribute('aria-label')],
    [false, 'Use #welcome', 'Use #welcome as the link target']);
  press(offer);
  assert.equal($('[name=anchor]').value, 'welcome');
  assert.equal(offer.hidden, true, 'a filled field needs no suggestion');
  press($('ui-button[aria-label=Apply]'));
  assert.deepEqual(calls, [{ op: 'patch-block', id: 'h1', set: { anchor: 'welcome' } }]);
  assert.equal(editor.section.blocks[0].anchor, 'welcome');
});

test('a suggestion can wrap within a long word without changing the saved link target', () => {
  const { editor, $, select, press } = fixture();
  const slug = 'balconygarden'.repeat(4);
  editor.section = applyBlockPatch(editor.section, { op: 'patch-block', id: 'h1', set: { heading: slug } }).section;
  select('h1');
  const offer = $('ui-button[aria-label^="Use #"]');
  const { style } = offer.querySelector('[data-slot=button]');
  assert.equal(style.whiteSpace, 'normal');
  assert.equal(style.overflowWrap, 'anywhere');
  assert.equal(style.maxWidth, '100%');
  assert.equal(style.height, 'auto');
  assert.equal(offer.getAttribute('aria-label'), `Use #${slug} as the link target`);
  press(offer);
  press($('ui-button[aria-label=Apply]'));
  assert.equal(editor.section.blocks[0].anchor, slug);
});

test('a link target another heading uses is a plain error once the author leaves the field, and cannot apply', () => {
  const { window, calls, $, select, edit, press } = fixture();
  select('h1');
  edit('anchor', 'more');
  const field = $('[name=anchor]').closest('ui-field');
  // Like Link URL, the error waits while the author types.
  assert.deepEqual([field.querySelector('ui-field-error').hidden, field.hasAttribute('invalid')], [true, false]);
  $('[name=anchor]').dispatchEvent(new window.FocusEvent('blur'));
  assert.deepEqual([field.querySelector('ui-field-error').textContent, field.querySelector('ui-field-error').hidden,
    field.hasAttribute('invalid')], [TAKEN, false, true]);
  assert.equal($('[data-slot=agility-block-errors]').textContent, 'Fix the marked field before applying.');
  press($('ui-button[aria-label=Apply]'));
  assert.deepEqual(calls, []);
  edit('anchor', 'two words');
  assert.match(field.querySelector('ui-field-error').textContent, /^Use letters, numbers, - and _ only/);
  edit('anchor', 'welcome');
  assert.equal(field.hasAttribute('invalid'), false);
});

test('emptying the Link target removes it', () => {
  const { editor, calls, $, select, edit, press } = fixture();
  select('h2');
  assert.equal($('[name=anchor]').value, 'more');
  assert.equal($('ui-button[aria-label^="Use #"]').hidden, true);
  edit('anchor', '');
  press($('ui-button[aria-label=Apply]'));
  assert.deepEqual(calls, [{ op: 'patch-block', id: 'h2', set: { anchor: undefined } }]);
  assert.equal(Object.hasOwn(editor.section.blocks.at(-1), 'anchor'), false);
});

test('an Action lists the headings with a link target, and picking one writes and applies its #name', async () => {
  const { editor, calls, $, select, edit, picker } = fixture();
  const patch = { op: 'patch-block', id: 'h1', set: { anchor: 'welcome' } };
  editor.section = applyBlockPatch(editor.section, patch).section;
  select('a1');
  const note = picker.closest('ui-field').querySelector('ui-field-description');
  assert.deepEqual(picker.items,
    [{ value: 'welcome', label: 'Welcome (#welcome)' }, { value: 'more', label: 'More (#more)' }]);
  assert.deepEqual([picker.hasAttribute('disabled'), note.textContent],
    [false, 'Sets Link URL to the heading’s #name.']);
  picker.value = 'more';
  picker.dispatchEvent(new editor.ownerDocument.defaultView.Event('valuechange'));
  await setImmediate();
  assert.equal($('[name=href]').value, '#more');
  assert.deepEqual(calls, [{ op: 'patch-block', id: 'a1', set: { href: '#more' } }]);
  edit('href', '#welcome');
  assert.equal(picker.value, 'welcome', 'typing a heading’s #name shows it as picked');
  edit('href', '/elsewhere');
  assert.equal(picker.value, null);
});

test('with no heading to link to, the list is disabled and says how to get one', () => {
  const { editor, select, picker } = fixture();
  editor.section = { ...editor.section, blocks: editor.section.blocks.filter(({ id }) => id !== 'h2') };
  select('a1');
  assert.deepEqual([picker.items, picker.hasAttribute('disabled'),
    picker.closest('ui-field').querySelector('ui-field-description').textContent],
  [[], true, 'No heading has a link target yet. Give one a link target in its Block content to list it here.']);
});
