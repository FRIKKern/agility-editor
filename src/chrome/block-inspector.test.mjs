import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';

class MockElement extends EventTarget {
  attributes = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement | null} */ parent = null;
  dataset = {};
  text = '';
  value = '';
  readOnly = false;

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  setAttribute(key, value) { this.attributes.set(key, value); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attributes.delete(key);
  }

  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { this.toggleAttribute('hidden', value); }
  get name() { return this.getAttribute('name') ?? ''; }
  get firstElementChild() { return this.children[0] ?? null; }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this.text = value; }

  append(...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }

  matches(selector) {
    const [, tag, attr, value] = /^([\w-]*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(selector);
    return (!tag || this.tagName === tag) && (!attr || this.hasAttribute(attr))
      && (value === undefined || this.getAttribute(attr) === value);
  }

  querySelectorAll(selector) {
    const selectors = selector.split(', ');
    return this.children.flatMap((node) => [
      ...selectors.some((part) => node.matches(part)) ? [node] : [],
      ...node.querySelectorAll(selector),
    ]);
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }

  clone() {
    const copy = new MockElement(this.tagName);
    copy.attributes = new Map(this.attributes);
    copy.text = this.text;
    copy.append(...this.children.map((child) => child.clone()));
    return copy;
  }
}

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
          parent.text += token;
        }
      }
      assert.equal(stack.length, 1);
      return { body };
    }
  } });

  const doc = {
    importNode(node, deep) {
      assert.equal(deep, true);
      return node.clone();
    },
    createElement: (tag) => new MockElement(tag),
  };
  const calls = [];
  let inspector;
  try {
    inspector = createBlockInspector(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
      onPatch: (patch) => calls.push(patch),
    });
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'DOMParser', descriptor);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const panel = /** @type {MockElement} */ (/** @type {unknown} */ (inspector.panel));
  const control = (name) => panel.querySelector(`[aria-label="${name}"]`);
  const field = (name) => control(name).closest('ui-field');
  const error = (name) => field(name).querySelector('ui-field-error');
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
      assert.equal(error(name)?.hidden ?? true, !message, name);
      assert.equal(field(name).hasAttribute('invalid'), Boolean(message), name);
      assert.equal(control(name).hasAttribute('data-invalid'), Boolean(message), name);
      if (message) assert.equal(error(name).textContent, message);
    },
    edit(name, value) {
      const node = control(name);
      node.value = value;
      node.dispatchEvent(new Event('input'));
    },
  };
}

const heading = { type: 'heading', id: 'title', heading: 'Trail guide', level: 2 };
const paragraph = { type: 'paragraph', id: 'intro', text: 'Find the trail.' };
const figure = { type: 'figure', id: 'image', alt: 'A fork in the trail', caption: 'The fork' };
const action = { type: 'action', id: 'link', label: 'Trail map', href: '#map' };
const actionText = { type: 'action', id: 'link', text: '  Read more  ', href: '#map' };
const linkFields = ['Link text', 'Link URL'];

test('shows the empty state before and after selecting a block', () => {
  const i = mount();
  assert.equal(i.panel.getAttribute('data-slot'), 'agility-block-inspector');
  assert.equal(i.panel.getAttribute('aria-label'), 'Block content');
  assert.equal(i.empty.textContent, 'Select a block on the canvas to edit its content.');
  assert.equal(i.empty.hidden, false);
  assert.deepEqual(i.fields(), []);
  assert.equal(i.disabled(), true);
  i.sync({ block: heading });
  assert.equal(i.empty.hidden, true);
  i.edit('Heading', 'Trail notes');
  i.sync({ block: null });
  assert.deepEqual(i.fields(), []);
  assert.equal(i.empty.hidden, false);
  assert.equal(i.summary.hidden, true);
  assert.equal(i.disabled(), true);
});

test('patches only edited content fields', () => {
  /** @type {[import('../model/types.js').Block, string[], string[], [string, string][], object][]} */
  const cases = [
    [heading, ['Heading', 'Level'], ['Trail guide', '2'],
      [['Heading', 'Trail notes'], ['Level', '6']], { heading: 'Trail notes', level: 6 }],
    [paragraph, ['Text'], ['Find the trail.'],
      [['Text', 'First fork\nSecond fork']], { text: 'First fork\nSecond fork' }],
    [{ ...figure, alt: '', decorative: 'yes' }, ['Alt text', 'Caption'], ['', 'The fork'],
      [['Caption', '']], { caption: '' }],
    [action, linkFields, ['Trail map', '#map'],
      [['Link text', 'Open the map'], ['Link URL', '/map']], { label: 'Open the map', href: '/map' }],
    [actionText, linkFields, ['  Read more  ', '#map'],
      [['Link text', '  Open the map  ']], { text: '  Open the map  ' }],
    [{ ...action, ...actionText }, linkFields, ['  Read more  ', '#map'],
      [['Link text', 'Open the map']], { text: 'Open the map' }],
    [{ ...action, label: '  Read more  ' }, linkFields, ['  Read more  ', '#map'],
      [['Link URL', '/map']], { href: '/map' }],
  ];
  for (const text of ['', '   ', actionText.text]) {
    cases.push([{ ...actionText, text }, linkFields, [text, '#map'], [['Link URL', '/map']], { href: '/map' }]);
  }
  for (const [block, labels, values, edits, set] of cases) {
    const i = mount();
    i.sync({ block });
    assert.deepEqual(i.fields(), labels);
    assert.deepEqual(labels.map((label) => i.control(label).value), values);
    for (const label of labels) {
      const tag = label === 'Text' || label === 'Link URL' ? 'textarea' : 'input';
      assert.equal(i.control(label).tagName, tag);
      assert.equal(i.control(label).getAttribute('data-slot'), tag);
      assert.equal(i.field(label).querySelector('ui-field-label').textContent, label);
    }
    assert.equal(i.disabled(), true);
    for (const [label, value] of edits) i.edit(label, value);
    for (const label of labels) i.assertIssue(label);
    assert.equal(i.disabled(), false);
    i.apply();
    assert.deepEqual(i.calls, [{ op: 'patch-block', id: block.id, set }]);
    i.sync({ block: { ...block, ...set } });
    assert.equal(i.disabled(), true);
  }
});

test('shows the field hints', () => {
  const i = mount();
  for (const [label, hint] of [['Alt text', 'Describe what the image shows.'], ['Caption', 'Optional.'],
    ['Link URL', 'Use #, /, http://, or https://.']]) {
    assert.equal(i.field(label).querySelector('ui-field-description').textContent, hint);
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
    assert.equal(i.disabled(), true);
    i.apply();
  }
  assert.deepEqual(i.calls, []);
  i.edit('Heading', heading.heading);
  i.edit('Level', '2');
  i.assertIssue('Heading');
  i.assertIssue('Level');
  assert.equal(i.summary.hidden, true);
  assert.equal(i.disabled(), true);
});

test('requires Text, Alt text, Link text and Link URL', () => {
  /** @type {[import('../model/types.js').Block, string][]} */
  const cases = [[paragraph, 'Text'], [figure, 'Alt text'], [action, 'Link text'],
    [actionText, 'Link text'], [action, 'Link URL']];
  for (const [block, label] of cases) {
    const i = mount();
    i.sync({ block });
    i.edit(label, '');
    i.assertIssue(label, `${label} cannot be empty.`);
    assert.equal(i.disabled(), true);
    i.apply();
    assert.deepEqual(i.calls, []);
  }
});

test('validates raw Link URLs', () => {
  const i = mount();
  i.sync({ block: action });
  const label = 'Link URL';
  for (const url of ['javascript:1', ' JaVaScRiPt:1', 'data:text/plain,x', '//example.test', '/\\example.test',
    'https://', 'https://user@example.test', '/%0d', 'mailto:a@example.test', ' #map', '#map ',
    '/trail\t', '\n/trail', '/tr\nail', '/a b', '/a\u0001', '/a\u0085', '/a\u00a0', '/a\u200b']) {
    i.edit(label, url);
    i.assertIssue(label, 'Link URL must start with #, /, http://, or https://.');
    assert.equal(i.disabled(), true);
    i.apply();
  }
  assert.deepEqual(i.calls, []);
  for (const url of ['#trail', '/trails', 'http://example.test', 'https://example.test/a%20b']) {
    i.edit(label, url);
    i.assertIssue(label);
    assert.equal(i.disabled(), false);
    i.apply();
    assert.deepEqual(i.calls.at(-1), { op: 'patch-block', id: action.id, set: { href: url } });
  }
});

test('preserves drafts on sync, locks inputs and resets on selection', () => {
  const i = mount();
  i.sync({ block: heading });
  i.edit('Heading', 'Trail notes');
  i.sync({ block: { ...heading, level: 3 }, readOnly: true });
  assert.equal(i.control('Heading').value, 'Trail notes');
  assert.equal(i.control('Level').value, '3');
  assert.equal(i.control('Heading').readOnly, true);
  assert.equal(i.disabled(), true);
  i.apply();
  assert.deepEqual(i.calls, []);
  i.sync({ block: { ...heading, level: 3 } });
  assert.equal(i.control('Heading').readOnly, false);
  assert.equal(i.disabled(), false);
  i.sync({ block: { ...heading, id: 'other', heading: 'Other trails' } });
  assert.equal(i.control('Heading').value, 'Other trails');
  assert.equal(i.disabled(), true);
  i.edit('Heading', 'Trail notes');
  i.sync({ block: paragraph });
  assert.deepEqual(i.fields(), ['Text']);
  i.sync({ block: heading });
  assert.equal(i.control('Heading').value, heading.heading);
  assert.equal(i.disabled(), true);
});
