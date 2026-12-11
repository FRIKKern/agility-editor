import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

function fixture({ accept = true } = {}) {
  const { window } = new JSDOM('<bp-agility readonly></bp-agility><aside class="inspector"></aside>'
    + '<div class="details"><section id="proof"></section></div>');
  const { document: doc } = window;
  const calls = [];
  const host = doc.querySelector('bp-agility');
  const editor = Object.defineProperties(host, Object.getOwnPropertyDescriptors({
    section: createM1Page(), selected: [],
    get readOnly() { return host.hasAttribute('readonly'); },
    set readOnly(value) { host.toggleAttribute('readonly', value); },
    apply(op, label) {
      calls.push(['apply', op, label]);
      if (accept) this.section = applyBlockPatch(this.section, op).section;
      return accept;
    },
    focusBlock(id) { calls.push(['focus', id]); return true; },
    deleteBlock(moveFocus) { calls.push(['delete', moveFocus]); return true; },
  }));
  const details = doc.querySelector('.details');
  const inspector = doc.querySelector('.inspector');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let onSaved;
  try {
    onSaved = mountBlockInspector({
      doc, editor, details, inspector, nav: details, getDraft: () => undefined,
      isBusy: () => editor.readOnly, onBusy: () => () => {}, setFields: () => {},
    });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const panel = inspector.firstElementChild;
  const control = (name) => panel.querySelector(`[name=${name}]`);
  const visible = () => [...panel.querySelectorAll('div[data-block-type]:not([hidden]) [name]')]
    .map(({ name }) => name);
  const select = (id) => {
    editor.selected = id ? [id] : [];
    editor.dispatchEvent(new window.Event('bp-agility:select'));
  };
  const edit = (name, value) => {
    control(name).value = value;
    control(name).dispatchEvent(new window.Event('input'));
  };
  const apply = () => panel.querySelector('ui-button[aria-label=Apply] [data-slot=button]')
    .dispatchEvent(new window.Event('click'));
  return { window, editor, details, inspector, panel, calls, control, visible, select, edit, apply, onSaved };
}

test('mounts first in the inspector, not the details row, with the Block content title', () => {
  const { details, inspector, panel } = fixture();
  assert.deepEqual([...inspector.children].map((node) => node.dataset.slot), ['agility-block-inspector']);
  assert.deepEqual([...details.children].map((node) => node.id), ['proof']);
  assert.ok(panel.classList.contains('panel'));
  assert.equal(panel.querySelector('h2').textContent, 'Block content');
  assert.equal(panel.getAttribute('aria-labelledby'), panel.querySelector('h2').id);
  assert.equal(panel.hasAttribute('aria-label'), false);
});

test('shows the selected block fields for each supported type', () => {
  const { window, editor, visible, control, select } = fixture();
  editor.readOnly = false;
  for (const [id, names] of [['h1', ['heading', 'level', 'anchor']], ['p1', ['text']],
    ['img', ['src', 'alt', 'caption']], ['a1', ['label', 'href']], [null, []]]) {
    select(id);
    assert.deepEqual(visible(), names, String(id));
  }
  select('h1');
  assert.equal(control('heading').value, 'Welcome');
  assert.equal(control('level').value, '1');
  editor.selected = ['h1', 'p1'];
  editor.dispatchEvent(new window.Event('bp-agility:select'));
  assert.deepEqual(visible(), []);
});

test('read-only locks the fields and unlocks when the editor does', async () => {
  const { editor, control, select, edit, apply, calls } = fixture();
  select('h1');
  assert.equal(control('heading').readOnly, true);
  edit('heading', 'Locked');
  apply();
  assert.deepEqual(calls, []);
  editor.readOnly = false;
  await setImmediate();
  assert.equal(control('heading').readOnly, false);
  editor.readOnly = true;
  await setImmediate();
  assert.equal(control('heading').readOnly, true);
});

test('Apply commits one patch-block through the editor and refocuses the block', () => {
  const { editor, control, select, edit, apply, calls, onSaved } = fixture();
  editor.readOnly = false;
  select('h1');
  edit('heading', 'Edited welcome');
  edit('level', '2');
  apply();
  assert.deepEqual(calls, [
    ['apply', { op: 'patch-block', id: 'h1', set: { heading: 'Edited welcome', level: 2 } },
      'Edited Heading “Hero”'],
    ['focus', 'h1'],
  ]);
  onSaved();
  assert.equal(control('heading').value, 'Edited welcome');
  assert.equal(control('level').value, '2');
});

test('a link that stores its text under text is patched under text, as the canvas shows it', () => {
  const { editor, control, select, edit, apply, calls } = fixture();
  editor.readOnly = false;
  editor.section.blocks[3] = { type: 'action', id: 'a1', text: 'Read more', href: '#s1' };
  select('a1');
  assert.equal(control('label').value, 'Read more');
  edit('label', 'Read the story');
  apply();
  assert.deepEqual(calls, [
    ['apply', { op: 'patch-block', id: 'a1', set: { text: 'Read the story' } }, 'Edited Action “Read the story”'],
    ['focus', 'a1'],
  ]);
  assert.equal(editor.section.blocks[3].text, 'Read the story');
});

test('an image block is edited as a figure', () => {
  const { editor, select, edit, apply, calls } = fixture();
  editor.readOnly = false;
  editor.section.blocks[2] = { ...editor.section.blocks[2], type: 'image' };
  select('img');
  edit('alt', 'A trail fork');
  apply();
  assert.deepEqual(calls[0], [
    'apply', { op: 'patch-block', id: 'img', set: { alt: 'A trail fork' } },
    'Changed the alt text of Image “Figure”',
  ]);
});

test('a refused apply keeps the edit and does not move focus', () => {
  const { editor, control, select, edit, apply, calls } = fixture({ accept: false });
  editor.readOnly = false;
  select('a1');
  edit('href', '/two words');
  apply();
  assert.deepEqual(calls, []);
  edit('href', '/map');
  apply();
  assert.deepEqual(calls, [
    ['apply', { op: 'patch-block', id: 'a1', set: { href: '/map' } },
      'Changed the link of Action “Return to the top”'],
  ]);
  assert.equal(control('href').value, '/map');
});

test('a bind or unbind resyncs the bound slot at once; Show document field focuses the panel\'s field choice', () => {
  const { window, editor, details, panel, control, select } = fixture();
  const doc = window.document;
  editor.readOnly = false;
  // The Fill from a field panel's region, as binding-mount.js mounts it.
  const region = doc.createElement('section');
  region.id = 'field-binding';
  const choice = doc.createElement('span');
  choice.dataset.slot = 'select-trigger';
  choice.tabIndex = 0;
  region.append(choice);
  details.append(region);
  select('h1');
  const show = panel.querySelector('ui-button[aria-label="Show document field"]');
  assert.equal(show.hidden, true);
  editor.section.blocks[0] = { ...editor.section.blocks[0], binding: { field: 'title' } };
  editor.dispatchEvent(new window.Event('bp-agility:ops'));
  assert.equal(control('heading').readOnly, true);
  assert.equal(control('heading').value, '[title: no value yet]');
  assert.equal(control('level').readOnly, false);
  assert.equal(show.hidden, false);
  show.querySelector('[data-slot=button]').dispatchEvent(new window.Event('click'));
  assert.equal(doc.activeElement, choice);
  // A locked choice takes no focus: the panel itself takes it.
  choice.removeAttribute('tabindex');
  control('heading').focus();
  show.querySelector('[data-slot=button]').dispatchEvent(new window.Event('click'));
  assert.equal(doc.activeElement, region);
  const { binding, ...unbound } = editor.section.blocks[0];
  editor.section.blocks[0] = unbound;
  editor.dispatchEvent(new window.Event('bp-agility:ops'));
  assert.equal(binding.field, 'title');
  assert.equal(control('heading').readOnly, false);
  assert.equal(control('heading').value, 'Welcome');
  assert.equal(show.hidden, true);
});

test('Delete block stays in Block content and explains when the selection is locked', async () => {
  const { window, editor, panel, calls, select } = fixture();
  const button = /** @type {HTMLElement} */ (panel.querySelector('ui-button[aria-label="Delete block"]'));
  const slot = button.querySelector('[data-slot=button]');
  const press = () => slot.dispatchEvent(new window.Event('click'));
  const reason = () => panel.ownerDocument.getElementById(slot.getAttribute('aria-describedby'))?.textContent;
  assert.ok(button.hidden);
  select('h1');
  assert.ok(!button.hidden);
  assert.ok(button.hasAttribute('disabled'));
  assert.ok(button.hasAttribute('focusable-when-disabled'));
  assert.equal(reason(), 'The editor is read-only.');
  press();
  assert.deepEqual(calls, []);

  editor.readOnly = false;
  await setImmediate();
  assert.ok(!button.hasAttribute('disabled'));
  assert.equal(reason(), undefined);
  press();
  assert.deepEqual(calls, [['delete', true]]);

  editor.section.blocks[0].binding = { field: 'title' };
  editor.dispatchEvent(new window.Event('bp-agility:ops'));
  assert.ok(button.hasAttribute('disabled'));
  assert.equal(reason(), 'Stop filling this block before deleting it.');
  press();
  assert.deepEqual(calls, [['delete', true]]);

  editor.section.blocks.splice(1);
  editor.dispatchEvent(new window.Event('bp-agility:ops'));
  assert.ok(button.hasAttribute('disabled'));
  assert.equal(reason(), "This is the page's only block. Add another block before deleting it.");
  press();
  assert.deepEqual(calls, [['delete', true]]);
});

test('a block picked under the pinned sheet is lifted clear once the pointer lets go', () => {
  const { window, editor, inspector, select } = fixture();
  const block = editor.appendChild(window.document.createElement('div'));
  Object.assign(block.dataset, { slot: 'agility-block', blockId: 'h1' });
  const lifts = [];
  block.scrollIntoView = (options) => lifts.push(options);
  block.getBoundingClientRect = () => ({ bottom: 800 });
  inspector.getBoundingClientRect = () => ({ top: 700 });
  const style = window.getComputedStyle;
  let pinned = true;
  window.getComputedStyle = (node) => node === inspector
    ? { position: 'sticky', bottom: pinned ? '0px' : 'auto' } : style(node);
  const pointer = (type, target = window) => target.dispatchEvent(new window.Event(type, { bubbles: true }));

  // Pressed, the click may become a drag: nothing scrolls until the release has reached the editor and left it.
  pointer('pointerdown', block);
  select('h1');
  let atEditor = -1;
  editor.addEventListener('pointerup', () => { atEditor = lifts.length; }, { once: true });
  pointer('pointerup', block);
  assert.deepEqual([atEditor, lifts], [0, [{ block: 'nearest' }]]);
  // A keyboard pick lifts at once; a block above the sheet, or in the window beside the column, never moves.
  select('h1');
  assert.equal(lifts.length, 2);
  block.getBoundingClientRect = () => ({ bottom: 690 });
  select('h1');
  block.getBoundingClientRect = () => ({ top: 700, bottom: 760 });
  pinned = false;
  select('h1');
  assert.equal(lifts.length, 2);
});

test('beside the column, a block focused outside the window, such as a new one at the end, is brought into it', () => {
  const { window, editor, inspector } = fixture();
  const canvas = editor.appendChild(window.document.createElement('div'));
  canvas.dataset.slot = 'agility-canvas';
  const block = canvas.appendChild(window.document.createElement('div'));
  Object.assign(block.dataset, { slot: 'agility-block', blockId: 'p1' });
  block.tabIndex = 0;
  const brought = [];
  block.scrollIntoView = (options) => brought.push(options);
  const style = window.getComputedStyle;
  window.getComputedStyle = (node) => node === inspector ? { position: 'sticky', bottom: 'auto' } : style(node);
  editor.selected = ['p1'];
  for (const [top, bottom] of [[884, 934], [-120, -70], [300, 350]]) {
    block.getBoundingClientRect = () => ({ top, bottom });
    block.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  }
  // jsdom's window is 768 high: below it and above it are brought in, in it stays put.
  assert.deepEqual(brought, [{ block: 'nearest' }, { block: 'nearest' }]);
});
