import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyReplaceOp } from '../core/doc-search.js';
import { createFindReplacePanel } from './find-replace.js';

/** @typedef {import('../core/doc-search.js').ReplaceOp} ReplaceOp */

class MockElement extends EventTarget {
  /** @type {MockElement[]} */ children = [];
  attributes = new Map();
  dataset = { slot: undefined };
  text = '';
  value = '';

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  setAttribute(key, value) { this.attributes.set(key, value); }
  getAttribute(key) { return this.attributes.get(key) ?? (key === 'data-slot' ? this.dataset.slot ?? null : null); }
  hasAttribute(key) { return this.getAttribute(key) !== null; }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attributes.delete(key);
  }

  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this.text = value;
    this.children = [];
  }
  get firstElementChild() { return this.children[0] ?? null; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }

  all(tag) {
    return this.children.flatMap((child) => [
      ...(child.tagName === tag ? [child] : []), ...child.all(tag),
    ]);
  }

  querySelectorAll(tag) { return this.all(tag); }
  querySelector(selector) {
    return selector === '[aria-live]'
      ? this.children.find((child) => child.hasAttribute('aria-live')) : this.all(selector)[0];
  }
}

class MockParser {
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
        for (const [, key, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(key, value);
        parent.append(node);
        if (tag !== 'input') stack.push(node);
      } else if (token.trim()) {
        parent.text += token;
      }
    }
    assert.deepEqual(stack, [body]);
    return { body };
  }
}

function mount(withCallbacks = true) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: MockParser });
  const doc = {
    createElement: (tag) => new MockElement(tag),
    importNode(node, deep) { assert.equal(deep, true); return node; },
  };
  /** @type {ReplaceOp[][]} */ const batches = [];
  const selections = [];
  let widget;
  try {
    widget = createFindReplacePanel(/** @type {Document} */ (/** @type {unknown} */ (doc)), withCallbacks ? {
      onSelectBlock: (id) => selections.push(id),
      onOps: (ops) => batches.push(ops),
    } : undefined);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'DOMParser', previous);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const panel = /** @type {MockElement} */ (/** @type {unknown} */ (widget.panel));
  const status = panel.querySelector('[aria-live]');
  const list = panel.querySelector('ul');
  const replace = panel.all('ui-button').find((button) => button.getAttribute('aria-label') === 'Replace all');
  const click = (button = replace) => button.firstElementChild.dispatchEvent(new Event('click'));
  return {
    panel, status, list, click, batches, selections, sync: widget.sync,
    buttons: () => list.all('ui-button'),
    labels: () => list.all('ui-button').map((button) => button.getAttribute('aria-label')),
    disabled() {
      const disabled = replace.hasAttribute('disabled');
      assert.equal(replace.firstElementChild.hasAttribute('data-disabled'), disabled);
      return disabled;
    },
    edit(name, value) {
      const input = panel.all('input').find((node) => node.getAttribute('name') === name);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    },
  };
}

/** @template {import('../core/doc-search.js').SearchDoc} D @param {D} doc @param {ReplaceOp[]} ops */
function applyAndCheck(doc, ops) {
  const snapshot = structuredClone(doc);
  let next = doc;
  const inverses = [];
  for (const op of ops) {
    const { section, inverse } = applyReplaceOp(next, op);
    inverses.unshift(inverse);
    next = section;
  }
  assert.deepEqual(inverses.reduce((state, op) => applyReplaceOp(state, op).section, next), snapshot);
  assert.deepEqual(doc, snapshot);
  return next;
}

test('exposes labelled BarkUI controls, live status and an empty result list', () => {
  const ui = mount();
  assert.equal(ui.panel.getAttribute('aria-label'), 'Find and replace');
  assert.equal(ui.status.getAttribute('aria-live'), 'polite');
  assert.equal(ui.status.getAttribute('aria-atomic'), 'true');
  assert.equal(ui.status.textContent, 'Enter text to find.');
  const fields = ui.panel.all('ui-field');
  assert.equal(fields.length, 2);
  for (const [index, name] of ['Find', 'Replace with'].entries()) {
    const [label, wrapper] = fields[index].children;
    assert.deepEqual([label.tagName, label.textContent], ['ui-field-label', name]);
    assert.deepEqual([wrapper.tagName, wrapper.getAttribute('aria-label')], ['ui-input', name]);
    const input = wrapper.firstElementChild;
    assert.equal(input.tagName, 'input');
    assert.equal(input.getAttribute('data-slot'), 'input');
    assert.equal(input.getAttribute('aria-label'), name);
  }
  assert.equal(ui.panel.all('input').length, 2);
  assert.deepEqual(ui.panel.all('button'), []);
  assert.equal(ui.panel.all('ui-button')[0].firstElementChild.getAttribute('data-slot'), 'button');
  assert.deepEqual(ui.labels(), []);
  assert.equal(ui.disabled(), true);
  ui.edit('find', 'trail');
  ui.sync({ section: null });
  assert.equal(ui.status.textContent, 'No matches.');
  ui.click();
  assert.deepEqual(ui.batches, []);
});

test('counts occurrences and selects distinct blocks in reading order even when read-only', () => {
  const ui = mount();
  const section = { blocks: [
    { id: 'title', type: 'heading', heading: 'Trail trail', label: ' <Map> ' },
    { id: 'group', type: 'group', blocks: [{ id: 'nested', type: 'figure', alt: 'Trail marker' }] },
  ] };
  ui.sync({ section, readOnly: true });
  ui.edit('find', 'TRAIL');
  assert.equal(ui.status.textContent, '3 matches.');
  assert.deepEqual(ui.labels(), ['Select <Map>', 'Select nested']);
  const [title, nested] = ui.buttons();
  ui.click(nested);
  ui.click(title);
  assert.deepEqual(ui.selections, ['nested', 'title']);
  ui.sync({ section, readOnly: true, selectedIds: ['title'] });
  assert.equal(ui.buttons()[0], title);
  assert.equal(title.getAttribute('aria-current'), 'true');
  assert.equal(nested.getAttribute('aria-current'), 'false');
  assert.equal(ui.disabled(), true);
  ui.click();
  assert.deepEqual(ui.batches, []);
  ui.edit('find', 'marker');
  assert.equal(ui.status.textContent, '1 match.');
  assert.deepEqual(ui.labels(), ['Select nested']);
  ui.edit('find', '');
  assert.equal(ui.status.textContent, 'Enter text to find.');
  assert.deepEqual(ui.labels(), []);
});

test('emits one local batch for the latest document and treats search and replacement literally', () => {
  const ui = mount();
  const section = { blocks: [{ id: 'old', type: 'heading', heading: 'A+B' }] };
  const doc = { blocks: [
    { id: 'first', type: 'heading', heading: 'A+B a+b AAB' },
    { id: 'group', type: 'group', blocks: [{ id: 'last', type: 'paragraph', text: 'End A+B.' }] },
  ] };
  ui.sync({ section, readOnly: true });
  ui.edit('find', 'a+b');
  ui.edit('replace', '$&');
  ui.sync({ doc, section });
  assert.equal(ui.status.textContent, '3 matches.');
  assert.equal(ui.disabled(), false);
  ui.click();
  assert.deepEqual(ui.batches, [[
    { op: 'patch-block', id: 'first', patch: { heading: '$& $& AAB' } },
    { op: 'patch-block', id: 'last', patch: { text: 'End $&.' } },
  ]]);
  ui.sync({ doc: applyAndCheck(doc, ui.batches[0]) });
  assert.equal(ui.status.textContent, 'No matches.');
  assert.equal(ui.disabled(), true);
});

test('disables a no-op replacement and allows an empty replacement to delete text', () => {
  const ui = mount();
  const section = { blocks: [{ id: 'one', type: 'paragraph', text: 'Take the trail.' }] };
  ui.sync({ section });
  ui.edit('find', 'the ');
  ui.edit('replace', 'the ');
  assert.equal(ui.disabled(), true);
  ui.click();
  assert.deepEqual(ui.batches, []);
  ui.edit('replace', '');
  assert.equal(ui.disabled(), false);
  ui.click();
  assert.equal(ui.batches.length, 1);
  assert.equal(applyAndCheck(section, ui.batches[0]).blocks[0].text, 'Take trail.');
});

test('uses live bound values, writes shared fields once and skips read-only fields', () => {
  const ui = mount();
  /** @type {import('../core/doc-search.js').BoundTree} */
  const doc = {
    section: { blocks: [
      { id: 'one', type: 'heading', label: 'Title', binding: { field: 'title' } },
      { id: 'two', type: 'paragraph', binding: { field: 'title' } },
      { id: 'locked', type: 'paragraph', binding: { field: 'notice' } },
      { id: 'local', type: 'paragraph', text: 'Trail map' },
    ] },
    doc: { title: 'Trail', notice: 'Trail notice' },
    schema: { type: 'article', fields: [
      { name: 'title', type: 'string', title: 'Title' },
      { name: 'notice', type: 'string', title: 'Notice', readOnly: true },
    ] },
  };
  ui.sync({ doc });
  ui.edit('find', 'notice');
  assert.equal(ui.status.textContent, '1 match.');
  assert.deepEqual(ui.labels(), ['Select locked']);
  assert.equal(ui.disabled(), true);
  ui.click();
  ui.edit('find', 'trail');
  ui.edit('replace', 'Path');
  assert.equal(ui.status.textContent, '4 matches.');
  assert.equal(ui.disabled(), false);
  ui.click();
  assert.deepEqual(ui.batches, [[
    { op: 'set-bound-value', id: 'one', fieldKey: 'title', value: 'Path' },
    { op: 'patch-block', id: 'local', patch: { text: 'Path map' } },
  ]]);
  const next = applyAndCheck(doc, ui.batches[0]);
  assert.deepEqual(next.doc, { title: 'Path', notice: 'Trail notice' });
  assert.equal(next.section.blocks[3].text, 'Path map');
});

test('keeps matches visible when the planner refuses a replacement and recovers on input', () => {
  const ui = mount();
  /** @type {import('../core/doc-search.js').BoundTree} */
  const doc = {
    section: { blocks: [{ id: 'route', type: 'link', binding: { field: 'route' } }] },
    doc: { route: '/trail' },
    schema: { type: 'article', fields: [{ name: 'route', type: 'url', title: 'Route' }] },
  };
  ui.sync({ doc });
  ui.edit('replace', 'two words');
  ui.edit('find', 'trail');
  assert.equal(ui.status.textContent, '1 match. Replacement is unavailable for these matches.');
  assert.deepEqual(ui.labels(), ['Select route']);
  assert.equal(ui.disabled(), true);
  ui.click();
  ui.edit('replace', 'route');
  assert.equal(ui.status.textContent, '1 match.');
  assert.equal(ui.disabled(), false);
  ui.click();
  assert.equal(ui.batches.length, 1);
  assert.equal(applyAndCheck(doc, ui.batches[0]).doc.route, '/route');
});

test('allows selection and replacement activation without callbacks', () => {
  const ui = mount(false);
  ui.sync({ section: { blocks: [{ id: 'one', type: 'paragraph', text: 'Trail' }] } });
  ui.edit('find', 'trail');
  assert.equal(ui.disabled(), false);
  ui.click(ui.buttons()[0]);
  ui.click();
});
