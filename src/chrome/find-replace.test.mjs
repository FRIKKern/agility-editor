import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { createFindReplacePanel } from './find-replace.js';

class MockElement extends EventTarget {
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement} */ parent;
  attributes = new Map();
  dataset = { slot: undefined };
  text = '';
  value = '';
  disabled = false;

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  setAttribute(key, value) { this.attributes.set(key, value); }
  removeAttribute(key) { this.attributes.delete(key); }
  getAttribute(key) { return this.attributes.get(key) ?? (key === 'data-slot' ? this.dataset.slot ?? null : null); }
  hasAttribute(key) { return this.getAttribute(key) !== null; }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.removeAttribute(key);
  }

  get textContent() { return this.text; }
  set textContent(value) { this.text = value; }
  get firstElementChild() { return this.children[0] ?? null; }
  append(child) { this.children.push(child); child.parent = this; }
  before(node) { this.parent.children.splice(this.parent.children.indexOf(this), 0, node); }
  replaceChildren(...children) { this.children = []; children.forEach((child) => this.append(child)); }

  querySelectorAll(tag) {
    return this.children.flatMap((child) => [
      ...(child.tagName === tag ? [child] : []), ...child.querySelectorAll(tag),
    ]);
  }

  querySelector(selector) {
    return selector === '[aria-live]'
      ? this.children.find((child) => child.hasAttribute('aria-live')) : this.querySelectorAll(selector)[0];
  }
}

class MockParser {
  parseFromString(markup) {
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
    return { body };
  }
}

function mount() {
  const previous = globalThis.DOMParser;
  Reflect.set(globalThis, 'DOMParser', MockParser);
  const doc = /** @type {unknown} */ ({ createElement: (tag) => new MockElement(tag), importNode: (node) => node });
  const batches = [];
  const selections = [];
  let widget;
  try {
    widget = createFindReplacePanel(/** @type {Document} */ (doc), {
      onSelectBlock: (id) => selections.push(id),
      onOps: (ops, fence) => batches.push({ ops, ...fence }),
    });
  } finally {
    if (previous) Reflect.set(globalThis, 'DOMParser', previous);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const panel = /** @type {MockElement} */ (/** @type {unknown} */ (widget.panel));
  const status = panel.querySelector('[aria-live]');
  const list = panel.querySelector('ul');
  const replace = panel.querySelector('ui-button');
  const click = (button = replace) => button.firstElementChild.dispatchEvent(new Event('click'));
  const input = (name) => panel.querySelectorAll('input').find((node) => node.getAttribute('name') === name);
  const buttons = () => list.querySelectorAll('ui-button');
  return {
    panel, status, list, click, replace, input, batches, selections, buttons, sync: widget.sync,
    labels: () => buttons().map((button) => button.getAttribute('aria-label')),
    disabled() {
      const disabled = replace.hasAttribute('disabled');
      assert.equal(replace.firstElementChild.hasAttribute('data-disabled'), disabled);
      return disabled;
    },
    edit(name, value) {
      const field = input(name);
      field.value = value;
      field.dispatchEvent(new Event('input'));
    },
  };
}

/** @param {string} id @param {string} _rev @param {import('../model/types.js').Block[]} blocks */
function editorSection(id, _rev, blocks) {
  return { type: 'section', id, _rev, blocks, layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: {} } }, relations: [],
  } };
}

// Run the editor in a separate CLI process.
function applyInEditor(section, ops) {
  const controller = new URL('../element/controller.js', import.meta.url);
  const script = `
    import { readFileSync } from 'node:fs';
    import { createController } from ${JSON.stringify(controller.href)};
    const { section, ops } = JSON.parse(readFileSync(0, 'utf8'));
    const events = [], idle = () => {};
    const editor = createController({ getFrame: () => 'wide', isReadOnly: () => false,
      onRender: idle, onSyncChrome: idle, onSyncSelection: idle, onFocusSelected: idle,
      onEmit: (name, detail) => events.push({ name, detail }),
    });
    editor.setSection(section);
    const applied = editor.apply(ops, 'Replace all');
    console.log(JSON.stringify({ applied, section: editor.section, events }));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    input: JSON.stringify({ section, ops }), encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr || run.error?.message);
  return JSON.parse(run.stdout);
}

test('labels controls and places Replace all before the results', () => {
  const ui = mount();
  assert.equal(ui.panel.getAttribute('aria-label'), 'Find and replace');
  assert.equal(ui.status.getAttribute('aria-live'), 'polite');
  assert.equal(ui.status.textContent, 'Enter text to find.');
  const fields = ui.panel.children.slice(0, 2);
  assert.deepEqual(ui.panel.children, [...fields, ui.replace, ui.status, ui.list]);
  assert.deepEqual(fields.map((field) => field.querySelector('ui-field-label').text), ['Find', 'Replace with']);
  assert.equal(ui.replace.getAttribute('aria-label'), 'Replace all');
  ui.edit('find', 'trail');
  assert.equal(ui.status.textContent, 'No matches.');
  assert.equal(ui.disabled(), true);
});

test('supports finding and selecting blocks in read-only mode', () => {
  const ui = mount();
  const section = { blocks: [
    { id: 'title', type: 'heading', heading: 'Trail trail', label: ' <Map> ' },
    { id: 'group', type: 'group', blocks: [{ id: 'nested', type: 'figure', alt: 'Trail marker' }] },
  ] };
  ui.sync({ section, readOnly: true, selectedIds: ['title'] });
  ui.edit('find', 'TRAIL');
  assert.equal(ui.status.textContent, '3 matches. Replacing is unavailable in read-only mode.');
  assert.equal(ui.input('replace').disabled, true);
  assert.deepEqual(ui.labels(), ['Select <Map>', 'Select nested']);
  const [title, nested] = ui.buttons();
  ui.click(nested);
  assert.deepEqual(ui.selections, ['nested']);
  assert.equal(title.getAttribute('aria-current'), null);
  assert.equal(title.firstElementChild.getAttribute('aria-current'), 'true');
  ui.sync({ section, readOnly: true, selectedIds: ['nested'] });
  assert.equal(ui.buttons()[0], title);
  assert.equal(title.firstElementChild.getAttribute('aria-current'), null);
  assert.equal(ui.disabled(), true);
  ui.click();
  assert.deepEqual(ui.batches, []);
  ui.sync({ section });
  assert.equal(ui.input('replace').disabled, false);
});

test('uses the latest document and matches literal text', () => {
  const ui = mount();
  const section = { id: 's1', _rev: 'r1', blocks: [] };
  const doc = { blocks: [
    { id: 'first', type: 'heading', heading: 'A+B a+b AAB' },
    { id: 'group', type: 'group', blocks: [{ id: 'last', type: 'paragraph', text: 'End A+B.' }] },
  ] };
  ui.sync({ section });
  ui.edit('find', 'a+b');
  ui.edit('replace', '$&');
  ui.sync({ doc, section, rev: 'r2' });
  ui.click();
  assert.deepEqual(ui.batches, [{ sectionId: 's1', rev: 'r2', ops: [
    { op: 'patch-block', section: 's1', id: 'first', patch: { heading: '$& $& AAB' } },
    { op: 'patch-block', section: 's1', id: 'last', patch: { text: 'End $&.' } },
  ] }]);
});

test('disables a no-op and allows deletion', () => {
  const ui = mount();
  ui.sync({ section: { blocks: [{ id: 'one', type: 'paragraph', text: 'Take the trail.' }] } });
  ui.edit('find', 'the ');
  ui.edit('replace', 'the ');
  assert.equal(ui.disabled(), true);
  ui.edit('replace', '');
  ui.click();
  assert.deepEqual(ui.batches[0].ops[0].patch, { text: 'Take trail.' });
});

test('applies local patches through the editor when bound fields also match', () => {
  const ui = mount();
  const section = editorSection('s1', 'r1', [
    { id: 'one', type: 'heading', binding: { field: 'title' } },
    { id: 'two', type: 'paragraph', binding: { field: 'title' } },
    { id: 'locked', type: 'paragraph', binding: { field: 'notice' } },
    { id: 'local', type: 'paragraph', text: 'Trail map' },
  ]);
  /** @type {import('../core/doc-search.js').BoundTree} */
  const doc = {
    section, doc: { title: 'Trail title', notice: 'Trail notice', _rev: 'r1' },
    schema: { type: 'article', fields: [
      { name: 'title', type: 'string', title: 'Title' },
      { name: 'notice', type: 'string', title: 'Notice', readOnly: true },
    ] },
  };
  ui.sync({ doc });
  ui.edit('find', 'notice');
  assert.equal(ui.status.textContent, '1 match. Read-only fields cannot be replaced.');
  assert.equal(ui.disabled(), true);
  ui.edit('find', 'trail');
  ui.edit('replace', 'Path');
  assert.match(ui.status.textContent, /^4 matches\..*Bound fields cannot be replaced here\.$/);
  ui.click();
  const patch = { op: 'patch-block', section: 's1', id: 'local', patch: { text: 'Path map' } };
  assert.deepEqual(ui.batches, [{ sectionId: 's1', rev: 'r1', ops: [patch] }]);
  const result = applyInEditor(section, ui.batches[0].ops);
  assert.equal(result.applied, true);
  assert.equal(result.section.blocks[3].text, 'Path map');
  assert.deepEqual(result.events, [{ name: 'ops', detail: { ops: [{ ...patch, ifRev: 'r1' }], rev: 'r1.1' } }]);
});

test('keeps matches visible after a planning refusal', () => {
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
  assert.equal(ui.status.textContent, '1 match. This match cannot be replaced.');
  assert.deepEqual(ui.labels(), ['Select route']);
  assert.equal(ui.disabled(), true);
  ui.sync({ doc: { ...doc, doc: { route: '/trail/trail' } } });
  assert.equal(ui.status.textContent, '2 matches. These matches cannot be replaced.');
  ui.edit('replace', 'route');
  assert.equal(ui.status.textContent, '2 matches. Bound fields cannot be replaced here.');
});

test('rejects stale section patches even when the block ID matches', () => {
  const ui = mount();
  const a = editorSection('a', 'r1', [{ id: 'one', type: 'paragraph', text: 'Trail A' }]);
  const b = editorSection('b', 'r2', [{ ...a.blocks[0], text: 'Trail B' }]);
  ui.sync({ section: a });
  ui.edit('find', 'trail');
  ui.click();
  const [batch] = ui.batches;
  assert.equal(batch.sectionId, 'a');
  assert.equal(batch.rev, 'r1');
  ui.sync({ section: b });
  const result = applyInEditor(b, batch.ops);
  assert.equal(result.applied, false);
  assert.deepEqual(result.section, b);
  assert.equal(result.events[0].detail.code, 'section');
});

test('discards a batch if the revision changes during activation', () => {
  const ui = mount();
  const section = { id: 'a', blocks: [{ id: 'one', type: 'paragraph', text: 'Trail' }] };
  ui.sync({ section, rev: 'r1' });
  ui.edit('find', 'trail');
  const toggle = ui.replace.toggleAttribute;
  ui.replace.toggleAttribute = (key, enabled) => {
    ui.replace.toggleAttribute = toggle;
    ui.sync({ section, rev: 'r2' });
    toggle.call(ui.replace, key, enabled);
  };
  ui.click();
  assert.deepEqual(ui.batches, []);
  ui.click();
  assert.equal(ui.batches[0].rev, 'r2');
});
