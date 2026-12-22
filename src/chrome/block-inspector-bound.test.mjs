import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { displayBlock } from '../model/bound-display.js';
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
      'ui-button[aria-label="Show document field"]'))].filter((n) => !n.hidden),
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
// The words a field keeps are changed there; a slot no box in Fill from a field holds is the block's once it stops.
const note = (/** @type {string} */ field, label = 'Heading') => label === 'Heading' || label === 'Text'
  ? `These words are kept in the field ${field}. Press Show document field to change them.`
  : `Filled from ${field}. Stop filling this block to edit these words here.`;
const FOREGROUND = 'var(--ui-foreground)';

test('a bound slot shows the surfaces\' words read-only, says why, and leaves the other slots editable', () => {
  // Which slot is bound is displayBlock's to say (a figure's caption today, its alt once the picture drops): the
  // locked box shows exactly what displayBlock shows for its slot, and every other box edits the saved block.
  /** @type {[Block, string][]} */
  const cases = [[bound(heading), 'title'], [bound(paragraph, 'intro'), 'intro'], [bound(figure, 'hero'), 'hero']];
  for (const [block, field] of cases) {
    const i = mount();
    i.sync({ block });
    const shown = /** @type {Record<string, unknown>} */ (displayBlock(block));
    const boxes = /** @type {HTMLInputElement[]} */ ([...i.panel.querySelectorAll(
      'div[data-block-type]:not([hidden]) ui-field:not([hidden]) :is(input, textarea)')]);
    const [box, ...more] = boxes.filter(({ readOnly }) => readOnly);
    assert.deepEqual(more, [], block.type);
    const label = box.getAttribute('aria-label');
    const key = box.name === 'label' && typeof block.label !== 'string' ? 'text' : box.name;
    assert.equal(box.value, shown[key], `${label} shows what displayBlock shows`);
    assert.equal(box.value, `[${field}: no value yet]`, label);
    assert.ok(box.hasAttribute('readonly') && box.hasAttribute('data-readonly'));
    assert.equal(box.hasAttribute('data-disabled'), false);
    assert.equal(box.style.getPropertyValue(`--bark-${box.dataset.slot}-fg`), FOREGROUND);
    assert.equal(i.note(label).textContent, note(field, label));
    assert.equal(i.note(label).hidden, false);
    // With the document's field list, the note and the placeholder name the field by its title.
    i.sync({ block, fields: [{ name: field, title: 'Trail title' }] });
    assert.equal(i.note(label).textContent, note('Trail title', label));
    assert.equal(box.value, '[Trail title: no value yet]', label);
    i.sync({ block });
    for (const other of boxes.filter(({ readOnly }) => !readOnly)) {
      assert.equal(other.value, String(block[other.name] ?? ''), other.name);
      assert.equal(other.hasAttribute('data-readonly') || other.hasAttribute('data-disabled'), false, other.name);
    }
    const [show] = i.shows();
    assert.equal(i.shows().length, 1);
    assert.equal(show.parentElement, i.field(label).lastElementChild, 'the way to the field comes after the words');
    const press = /** @type {HTMLElement} */ (show.querySelector('[data-slot=button]'));
    assert.deepEqual({ ...press.dataset }, { slot: 'button', size: 'sm' }, 'uses the small secondary button style');
    press.dispatchEvent(new i.window.Event('click'));
    assert.deepEqual(i.shown, ['shown']);
  }
});

test('only binding paths get breaks at dots and long titles keep their full tooltip', () => {
  const i = mount();
  const field = 'page.title';
  const block = bound(heading, field);
  i.sync({ block });
  const description = i.note('Heading');
  assert.equal(description.textContent, note(field));
  assert.ok(description.querySelector('wbr'));
  i.sync({ block, fields: [{ name: field, title: 'v1.2' }] });
  assert.equal(description.textContent, note('v1.2'));
  assert.equal(description.querySelector('wbr'), null);

  const title = 'A very long field title for the trail guide that keeps going beyond the space available';
  const short = 'A very long field title for the trail guide…';
  i.sync({ block, fields: [{ name: field, title }] });
  assert.equal(description.textContent, note(short));
  assert.equal(description.title, note(title));
  assert.equal(i.control('Heading').value, `[${short}: no value yet]`);
  i.sync({ block });
  assert.equal(description.hasAttribute('title'), false);
});

test('Apply never writes a bound slot\'s stored words, but still applies its unbound slots', () => {
  const i = mount();
  const block = bound(action, 'cta');
  i.sync({ block });
  i.edit('Link text', 'Typed past the lock');
  assert.ok(i.disabled());
  i.apply();
  assert.deepEqual(i.calls, []);
  i.edit('Link URL', '/map');
  i.apply();
  assert.deepEqual(i.calls, []);
  i.sync({ block });
  assert.equal(i.control('Link text').value, '[cta: no value yet]');
  assert.equal(i.control('Link URL').value, '');
  assert.equal(i.control('Link URL').readOnly, true);
  assert.equal(i.note('Link URL').textContent,
    'This link is kept in the field cta. Press Show document field to change it.');
  i.sync({ block: action });
  assert.equal(i.control('Link URL').value, action.href);
  assert.equal(i.control('Link URL').readOnly, false);
  const h = mount();
  h.sync({ block: bound(heading) });
  h.edit('Heading', 'Typed past the lock');
  h.edit('Level', '3');
  h.apply();
  assert.deepEqual(h.calls, [{ op: 'patch-block', id: heading.id, set: { level: 3 } }]);
});

test('a rich paragraph keeps foreground ink and each sync restores its displayed words', () => {
  const i = mount();
  const block = { ...paragraph, text: [{ type: 'text', text: 'Read the guide.', marks: [{ type: 'strong' }] }] };
  i.sync({ block });
  const box = i.control('Text');
  assert.equal(box.readOnly, true);
  assert.equal(box.value, 'Read the guide.');
  assert.equal(box.style.getPropertyValue('--bark-textarea-fg'), FOREGROUND);
  i.edit('Text', 'Typed past the lock');
  i.sync({ block });
  assert.equal(box.value, 'Read the guide.');
  assert.ok(i.disabled());
});

test('unbinding makes the slot editable at once with its stored words; binding again locks it', () => {
  const i = mount();
  i.sync({ block: bound(figure, 'hero') });
  i.sync({ block: figure });
  assert.equal(i.control('Caption').readOnly, false);
  assert.equal(i.control('Caption').style.getPropertyValue('--bark-input-fg'), '');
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
  assert.equal(i.control('Show document field'), null);
  i.sync({ block: { ...heading, binding: { field: '__proto__' } } });
  assert.equal(i.control('Heading').readOnly, false);
  assert.equal(i.control('Heading').value, heading.heading);
});
