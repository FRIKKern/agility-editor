import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { MockElement } from '../../test-support/inspector-dom.mjs';
import { createBlockInspector } from './block-inspector.js';

function mount() {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: class {
    parseFromString(markup, type) {
      assert.equal(type, 'text/html');
      const body = new MockElement('body');
      const stack = [body];
      for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
        const parent = stack.at(-1);
        if (token.startsWith('</')) {
          assert.equal(stack.pop().tagName, token.slice(2, -1));
        } else if (token.startsWith('<')) {
          const [, tag, attrs] = /^<([\w-]+)([^>]*)>$/.exec(token);
          const node = new MockElement(tag);
          for (const [, key, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
            node.setAttribute(key, value);
          }
          parent.append(node);
          if (tag !== 'input') stack.push(node);
        } else {
          parent.textContent += token;
        }
      }
      assert.equal(stack.length, 1);
      return { body };
    }
  } });

  const doc = { importNode: (node) => node, createElement: (tag) => new MockElement(tag) };
  const calls = [];
  let inspector;
  try {
    inspector = createBlockInspector(/** @type {Document} */ (/** @type {unknown} */ (doc)), { onPatch });
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'DOMParser', descriptor);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  function onPatch(patch) { calls.push(patch); }
  const panel = /** @type {MockElement} */ (/** @type {unknown} */ (inspector.panel));
  const control = (name) => panel.querySelector(`[aria-label="${name}"]`);
  const field = (name) => control(name).closest('ui-field');
  const apply = control('Apply').firstElementChild;
  return {
    ...inspector, calls, control, field,
    empty: panel.querySelector('[data-slot="agility-block-empty"]'),
    summary: panel.querySelector('[data-slot="agility-block-errors"]'),
    fields: () => panel.querySelectorAll('input, textarea')
      .filter((node) => !node.closest('div[data-block-type]').hidden)
      .map((node) => node.getAttribute('aria-label')),
    disabled: () => apply.hasAttribute('data-disabled'),
    apply: () => apply.dispatchEvent(new Event('click')),
    assertIssue(name, message = '') {
      const error = field(name).querySelector('ui-field-error');
      assert.equal(error?.hidden ?? true, !message, name);
      assert.equal(field(name).hasAttribute('invalid'), Boolean(message), name);
      assert.equal(control(name).hasAttribute('data-invalid'), Boolean(message), name);
      if (message) assert.equal(error.textContent, message);
    },
    edit(name, value) {
      const node = control(name);
      node.value = value;
      node.dispatchEvent(new Event('input'));
    },
  };
}

const heading = { type: 'heading', id: 'h1', heading: 'Trail guide', level: 2 };
const paragraph = { type: 'paragraph', id: 'p1', text: 'Find the trail.' };
const figure = { type: 'figure', id: 'img', alt: 'A fork in the trail', caption: 'The fork' };
const action = { type: 'action', id: 'a1', label: '  Trail map  ', href: '#map' };
const actionText = { type: 'action', id: 'a1', text: '  Read more  ', href: '#map' };
const link = ['Link text', 'Link URL'];
const hints = { 'Alt text': 'Describe what the image shows.', Caption: 'Optional.',
  'Link URL': 'In Email, http:// and https:// make buttons. # needs a target in the email. / paths become plain text.',
  'Image URL': 'Enter a URL or paste an image data URL.',
  'Link target': 'Optional. Actions link here with #name, on Web and in Email.' };
/** @typedef {import('../model/types.js').Block} Block */

test('shows the empty state before and after selecting a block', () => {
  const i = mount();
  assert.equal(i.panel.getAttribute('data-slot'), 'agility-block-inspector');
  assert.equal(i.panel.getAttribute('aria-label'), 'Block content');
  assert.equal(i.empty.textContent, 'Select a block on the canvas to edit its content.');
  assert.ok(!i.empty.hidden);
  assert.deepEqual(i.fields(), []);
  assert.ok(i.disabled());
  i.sync({ block: heading });
  assert.ok(i.empty.hidden);
  i.edit('Heading', 'Trail notes');
  i.sync({ block: null });
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: 'h1', set: { heading: 'Trail notes' } }]);
  assert.deepEqual(i.fields(), []);
  assert.ok(!i.empty.hidden);
  assert.ok(!i.summary.textContent);
  assert.ok(i.disabled());
});

test('applies only edited content fields through patch-block', () => {
  /** @type {[Block, string[], string[], [string, string][], object][]} */
  const cases = [
    [heading, ['Heading', 'Level', 'Link target'], ['Trail guide', '2', ''],
      [['Heading', 'Trail notes'], ['Level', '6']], { heading: 'Trail notes', level: 6 }],
    [paragraph, ['Text'], ['Find the trail.'],
      [['Text', 'First fork\nSecond fork']], { text: 'First fork\nSecond fork' }],
    [{ ...figure, alt: '', decorative: 'yes' }, ['Image URL', 'Alt text', 'Caption'], ['', '', 'The fork'],
      [['Image URL', '/trail.png'], ['Caption', '']], { src: '/trail.png', caption: '' }],
    [{ ...actionText, label: action.label }, link, [actionText.text, '#map'],
      [['Link text', 'Open the map'], ['Link URL', '/map']], { text: 'Open the map', href: '/map' }],
    [actionText, link, [actionText.text, '#map'],
      [['Link text', '  Open the map  ']], { text: 'Open the map' }],
  ];
  for (const text of ['', '   ', actionText.text]) {
    cases.push([{ ...actionText, text }, link, [text, '#map'], [['Link URL', '/map']], { href: '/map' }]);
  }
  for (const [block, labels, values, edits, set] of cases) {
    const i = mount();
    i.sync({ block });
    assert.deepEqual(i.fields(), labels);
    assert.deepEqual(labels.map((label) => i.control(label).value), values);
    for (const name of labels) {
      const tag = name === 'Text' || name === 'Link URL' ? 'textarea' : 'input';
      const input = i.control(name);
      const field = i.field(name);
      assert.equal(input.tagName, tag);
      assert.equal(input.getAttribute('data-slot'), tag);
      assert.equal(field.querySelector('ui-field-label').textContent, name);
      assert.equal(field.querySelector('ui-field-description')?.textContent.trim() || undefined, hints[name]);
    }
    assert.ok(i.disabled());
    for (const [label, value] of edits) i.edit(label, value);
    for (const label of labels) i.assertIssue(label);
    assert.ok(!i.disabled());
    i.apply();
    assert.deepEqual(i.calls, [{ op: 'patch-block', id: block.id, set }]);
    const section = createM1Page();
    const index = section.blocks.findIndex(({ id }) => id === block.id);
    section.blocks[index] = block;
    const updated = applyBlockPatch(section, i.calls[0]).section.blocks[index];
    assert.deepEqual(updated, { ...block, ...set });
    i.sync({ block: updated });
    assert.ok(i.disabled());
  }
});

test('validates the heading and numeric level live and clears errors on revert', () => {
  const i = mount();
  i.sync({ block: heading });
  const level = i.control('Level');
  assert.deepEqual(['type', 'min', 'max'].map((attr) => level.getAttribute(attr)), ['number', '1', '6']);
  i.edit('Heading', '  ');
  i.assertIssue('Heading', 'Heading cannot be empty.');
  assert.equal(i.summary.textContent, 'Fix the marked field before applying.');
  for (const value of ['', '0', '7', '2.5']) {
    i.edit('Level', value);
    i.assertIssue('Level', 'Level must be 1 to 6.');
    assert.equal(i.summary.textContent, 'Fix the marked fields before applying.');
    assert.ok(i.disabled());
    i.apply();
  }
  assert.deepEqual(i.calls, []);
  i.edit('Heading', heading.heading);
  i.edit('Level', '2');
  i.assertIssue('Heading');
  i.assertIssue('Level');
  assert.ok(!i.summary.textContent);
  assert.ok(i.disabled());
});

test('requires Text, Alt text, Link text and Link URL', () => {
  /** @type {[Block, string][]} */
  const cases = [[paragraph, 'Text'], [figure, 'Alt text'], [action, 'Link text'],
    [actionText, 'Link text'], [action, 'Link URL']];
  for (const [block, label] of cases) {
    const i = mount();
    i.sync({ block });
    i.edit(label, '');
    i.assertIssue(label, `${label} cannot be empty.`);
    assert.ok(i.disabled());
    i.apply();
    assert.deepEqual(i.calls, []);
  }
});

test('validates an image URL as pasted', () => {
  const i = mount();
  i.sync({ block: figure });
  for (const value of [' /trail.png', 'data:image/png;base64, AAAA', 'javascript:alert(1)']) {
    i.edit('Image URL', value);
    i.assertIssue('Image URL', 'Enter an image URL or paste a supported image data URL.');
    assert.ok(i.disabled());
  }
  i.apply();
  assert.deepEqual(i.calls, []);
});

test('validates raw Link URLs and applies valid drafts on Enter', () => {
  const i = mount();
  i.sync({ block: action });
  const label = 'Link URL';
  const input = i.control(label);
  const enter = (isComposing = false) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Enter', isComposing });
    return !input.dispatchEvent(event);
  };
  assert.equal(enter(), true);
  for (const url of ['javascript:1', ' JaVaScRiPt:1', 'data:text/plain,x', '//example.test', '/\\example.test',
    'https://', 'https://user@example.test', '/%0d', 'mailto:a@example.test', ' #map', '#map ',
    '/trail\t', '\n/trail', '/map\nfoo', '/a b', '/a\u0001', '/a\u0085', '/a\u00a0', '/a\u200b']) {
    i.edit(label, url);
    assert.equal(input.value, url);
    i.assertIssue(label, 'Link URL must start with #, /, http://, or https://.');
    assert.ok(i.disabled());
    assert.equal(enter(), true);
  }
  i.edit(label, '/map');
  assert.equal(enter(true), false);
  i.sync({ block: action, readOnly: true });
  assert.equal(enter(), false);
  assert.deepEqual(i.calls, []);
  i.sync({ block: action });
  for (const url of ['/map', '#trail', 'http://example.test', 'https://example.test/a%20b']) {
    i.edit(label, url);
    i.assertIssue(label);
    assert.ok(!i.disabled());
    assert.equal(enter(), true);
    assert.equal(input.value, url);
    assert.deepEqual(i.calls.at(-1), { op: 'patch-block', id: action.id, set: { href: url } });
  }
});

test('preserves drafts on sync, locks inputs and applies on selection', () => {
  const i = mount();
  i.sync({ block: heading });
  i.edit('Heading', 'Trail notes');
  i.sync({ block: { ...heading, level: 3 }, readOnly: true });
  assert.equal(i.control('Heading').value, 'Trail notes');
  assert.equal(i.control('Level').value, '3');
  assert.equal(i.control('Heading').readOnly, true);
  assert.ok(i.disabled());
  i.apply();
  assert.deepEqual(i.calls, []);
  i.sync({ block: { ...heading, level: 3 } });
  assert.equal(i.control('Heading').readOnly, false);
  assert.ok(!i.disabled());
  i.sync({ block: { ...heading, id: 'other', heading: 'Other trails' } });
  assert.equal(i.control('Heading').value, 'Other trails');
  assert.ok(i.disabled());
  i.edit('Heading', 'Trail notes');
  i.sync({ block: paragraph });
  assert.deepEqual(i.fields(), ['Text']);
  const patch = { op: 'patch-block', id: heading.id, set: { heading: 'Trail notes' } };
  assert.deepEqual(i.calls, [patch, { ...patch, id: 'other' }]);
  i.sync({ block: { ...heading, ...patch.set } });
  assert.equal(i.control('Heading').value, 'Trail notes');
  assert.ok(i.disabled());
});

test('compares cleaned words and keeps authored paragraph breaks', () => {
  const i = mount();
  i.sync({ block: { ...heading, heading: ' Trail\u202e guide ' } });
  i.edit('Heading', 'Trail guide');
  assert.ok(i.disabled());
  i.edit('Heading', '\u001b');
  i.assertIssue('Heading', 'Heading cannot be empty.');
  i.edit('Heading', '  The\tnew\u2069 trail ');
  i.apply();
  i.sync({ block: paragraph });
  i.edit('Text', 'First\u0000 fork\r\n\nSecond\u202e fork');
  i.apply();
  assert.deepEqual(i.calls.map(({ set }) => set),
    [{ heading: 'The new trail' }, { text: 'First  fork\n\nSecond fork' }]);
});
