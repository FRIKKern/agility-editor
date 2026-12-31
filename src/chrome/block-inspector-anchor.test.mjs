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
  [[], true, 'No heading has a link target yet. Choose a heading and give it one to list it here.']);
});

test('the list skips headings without visible words and fields with no value or fallback', () => {
  const { editor, select, picker, $, calls } = fixture();
  editor.section.blocks.find(({ id }) => id === 'a1').href = '#missing';
  editor.section.blocks.push(
    { id: 'empty', type: 'heading', heading: '', anchor: 'empty' },
    { id: 'space', type: 'heading', heading: ' \u200b', anchor: 'space' },
    { id: 'missing', type: 'heading', heading: 'Stored', anchor: 'missing', binding: { field: 'title' } },
  );
  select('a1');
  assert.deepEqual(picker.items, [{ value: 'more', label: 'More (#more)' }]);
  assert.equal(picker.hasAttribute('disabled'), false);
  assert.deepEqual([picker.value, $('[name=href]').value, calls], [null, '#missing', []]);
});

test('the list names headings by the live field, its fallback or the words the page draws', () => {
  const { editor, select, picker } = fixture();
  Object.assign(editor, { values: { title: 'Field title' } });
  Object.assign(editor.section.blocks[0], { anchor: { slug: 'top' },
    binding: { field: 'title', fallback: 'Unused' } });
  editor.section.blocks.push(
    { id: 'end', type: 'heading', heading: 'Stored', anchor: 'end', binding: { field: 'last', fallback: 'End' } },
    { id: 'map', type: 'heading', label: 'Trail map', anchor: 'map' },
  );
  select('a1');
  assert.deepEqual(picker.items, [
    { value: 'top', label: 'Field title (#top)' },
    { value: 'more', label: 'More (#more)' },
    { value: 'end', label: 'End (#end)' },
    { value: 'map', label: 'Trail map (#map)' },
  ]);
});

test('when a linked field empties the picker clears, keeps Link URL and writes nothing', async () => {
  const { editor, window, calls, $, select, picker } = fixture();
  Object.assign(editor.section.blocks[0], { anchor: 'top', binding: { field: 'title' } });
  editor.section.blocks.find(({ id }) => id === 'a1').href = '#top';
  const values = { title: 'Welcome' };
  Object.assign(editor, { values });
  select('a1');
  assert.equal(picker.value, 'top');
  const sync = () => editor.dispatchEvent(new window.Event('bp-agility:ops'));
  values.title = '';
  sync();
  assert.deepEqual([picker.value, picker.items], [null, [{ value: 'more', label: 'More (#more)' }]]);
  await Promise.resolve();
  assert.deepEqual([$('[name=href]').value, calls], ['#top', []]);
  editor.section.blocks.at(-1).heading = '';
  sync();
  const note = picker.closest('ui-field').querySelector('ui-field-description');
  assert.deepEqual([picker.value, picker.items, picker.hasAttribute('disabled'), note.textContent],
    [null, [], true, 'To appear here, a heading needs a link target and words readers can see.']);
  await Promise.resolve();
  assert.deepEqual([$('[name=href]').value, calls], ['#top', []]);
  values.title = 'Back';
  sync();
  assert.deepEqual([picker.value, picker.items, picker.hasAttribute('disabled')],
    ['top', [{ value: 'top', label: 'Back (#top)' }], false]);
  assert.deepEqual([$('[name=href]').value, calls], ['#top', []]);
});

test('hidden headings still reserve names in the list, the suggestion and the error', () => {
  const { editor, window, $, select, edit, picker } = fixture();
  editor.section.blocks.push(
    { id: 'same', type: 'heading', anchor: 'more', heading: '' },
    { id: 'taken', type: 'heading', anchor: 'welcome', heading: 'Stored', binding: { field: 'title' } },
    { id: 'other', type: 'heading', anchor: 'other', heading: 'Other' },
  );
  select('h1');
  assert.equal($('ui-button[aria-label^="Use #"]').textContent, 'Use #welcome-2');
  edit('anchor', 'welcome');
  const input = $('[name=anchor]');
  input.dispatchEvent(new window.FocusEvent('blur'));
  assert.equal(input.closest('ui-field').querySelector('ui-field-error').textContent,
    'Heading “Stored” already uses #welcome. Pick another link target.');
  edit('anchor', '');
  editor.section.blocks.push({ id: 'also', type: 'heading', anchor: 'welcome', heading: 'Also' });
  select('a1');
  assert.deepEqual(picker.items, [{ value: 'other', label: 'Other (#other)' }]);
});

test('the empty picker does not ask for a field the document no longer has', () => {
  const { editor, select, picker } = fixture();
  Object.assign(editor, { fields: [] });
  editor.section.blocks.at(-1).binding = { field: 'gone' };
  select('a1');
  const note = picker.closest('ui-field').querySelector('ui-field-description');
  assert.deepEqual([picker.items, picker.hasAttribute('disabled'), note.textContent],
    [[], true, 'To appear here, a heading needs a link target and words readers can see.']);
});
