import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @typedef {import('../model/types.js').Block} Block */

function mount({ show = true } = {}) {
  const { window } = new JSDOM('');
  const doc = window.document;
  const calls = [], shown = [];
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let inspector;
  try {
    inspector = createBlockInspector(doc, { onPatch: (patch) => calls.push(patch),
      ...show && { onShowBinding: () => shown.push('shown') } });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  doc.body.append(inspector.panel);
  const { panel } = inspector;
  const control = (name) => /** @type {HTMLInputElement} */ (panel.querySelector(`[aria-label="${name}"]`));
  const field = (name) => control(name).closest('ui-field');
  const apply = panel.querySelector('ui-button[aria-label=Apply] [data-slot=button]');
  return {
    ...inspector, window, calls, shown, control, field,
    note: (name) => /** @type {HTMLElement} */ (field(name).querySelector('ui-field-description')),
    shows: () => [.../** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll(
      'ui-button[aria-label="Show field binding"]'))].filter((n) => !n.hidden),
    disabled: () => apply.hasAttribute('data-disabled'),
    apply: () => apply.dispatchEvent(new window.Event('click')),
    edit(name, value) {
      control(name).value = value;
      control(name).dispatchEvent(new window.Event('input'));
    },
  };
}

const heading = { type: 'heading', id: 'h1', heading: 'Trail guide', level: 2 };
const paragraph = { type: 'paragraph', id: 'p1', text: 'Find the trail.' };
const figure = { type: 'figure', id: 'img', alt: 'A fork in the trail', caption: 'The fork' };
const action = { type: 'action', id: 'a1', label: 'Trail map', href: '#map' };
const bound = (/** @type {Block} */ block, field = 'title') => ({ ...block, binding: { field } });
const note = (/** @type {string} */ field) => `Bound to the field ${field}. Unbind it to edit these words here.`;

test('a bound slot shows the surfaces\' words read-only, says why, and leaves the other slots editable', () => {
  /** @type {[Block, string, string, string[]][]} */
  const cases = [[bound(heading), 'Heading', 'title', ['Level']], [bound(paragraph, 'intro'), 'Text', 'intro', []],
    [bound(figure, 'hero'), 'Caption', 'hero', ['Alt text']], [bound(action, 'cta'), 'Link text', 'cta', ['Link URL']],
    [bound({ type: 'action', id: 'a1', text: 'Read more', href: '#map' }, 'cta'), 'Link text', 'cta', ['Link URL']]];
  for (const [block, label, field, open] of cases) {
    const i = mount();
    i.sync({ block });
    const input = i.control(label);
    assert.equal(input.value, `[${field}: no value yet]`, label);
    assert.equal(input.readOnly, true, label);
    assert.equal(i.note(label).textContent, note(field));
    assert.equal(i.note(label).hidden, false);
    for (const other of open) assert.equal(i.control(other).readOnly, false, other);
    const [show] = i.shows();
    assert.equal(i.shows().length, 1);
    assert.equal(i.field(label).lastElementChild, show, 'the way to the field comes right after the words');
    show.querySelector('[data-slot=button]').dispatchEvent(new i.window.Event('click'));
    assert.deepEqual(i.shown, ['shown']);
  }
});

test('Apply never writes a bound slot\'s stored words, but still applies its unbound slots', () => {
  const i = mount();
  i.sync({ block: bound(action, 'cta') });
  i.edit('Link text', 'Typed past the lock');
  assert.ok(i.disabled());
  i.apply();
  assert.deepEqual(i.calls, []);
  i.edit('Link URL', '/map');
  i.apply();
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: action.id, set: { href: '/map' } }]);
  const h = mount();
  h.sync({ block: bound(heading) });
  h.edit('Heading', 'Typed past the lock');
  h.edit('Level', '3');
  h.apply();
  assert.deepEqual(h.calls, [{ op: 'patch-block', id: heading.id, set: { level: 3 } }]);
});

test('unbinding makes the slot editable at once with its stored words; binding again locks it', () => {
  const i = mount();
  i.sync({ block: bound(figure, 'hero') });
  i.sync({ block: figure });
  assert.equal(i.control('Caption').readOnly, false);
  assert.equal(i.control('Caption').value, figure.caption);
  assert.equal(i.note('Caption').textContent, 'Optional.', 'the field\'s own hint comes back');
  assert.deepEqual(i.shows(), []);
  i.edit('Caption', 'The left fork');
  i.apply();
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: figure.id, set: { caption: 'The left fork' } }]);
  i.sync({ block: bound(paragraph, 'intro') });
  i.sync({ block: paragraph });
  assert.equal(i.note('Text').hidden, true);
  assert.equal(i.note('Text').textContent, '', 'no stale words stay behind for a description to read');
  i.sync({ block: bound(paragraph, 'intro') });
  assert.equal(i.control('Text').readOnly, true);
  i.sync({ block: bound(paragraph, 'intro'), readOnly: true });
  assert.equal(i.shows().length, 1, 'read-only still shows where the words come from');
});

test('a binding fallback shows as the surfaces show it; an unsafe path binds nothing; no host, no button', () => {
  const i = mount({ show: false });
  i.sync({ block: { ...heading, binding: { field: 'title', fallback: 'Untitled' } } });
  assert.equal(i.control('Heading').value, 'Untitled');
  assert.equal(i.control('Heading').readOnly, true);
  assert.equal(i.control('Show field binding'), null);
  i.sync({ block: { ...heading, binding: { field: '__proto__' } } });
  assert.equal(i.control('Heading').readOnly, false);
  assert.equal(i.control('Heading').value, heading.heading);
});
