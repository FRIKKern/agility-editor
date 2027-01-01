import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { createFindReplacePanel } from './find-replace.js';

class MockElement extends EventTarget {
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement} */ parent;
  attributes = new Map();
  dataset = {};
  textContent = '';
  value = '';
  disabled = false;

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  setAttribute(key, value) { this.attributes.set(key, value); }
  removeAttribute(key) { this.attributes.delete(key); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.getAttribute(key) !== null; }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.removeAttribute(key);
  }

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
        parent.textContent += token;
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

function applyInEditor(section, ops, external = false) {
  const script = `
    import { readFileSync } from 'node:fs';
    import { createController } from ${JSON.stringify(import.meta.resolve('../element/controller.js'))};
    const { section, ops, external } = JSON.parse(readFileSync(0, 'utf8'));
    const events = [], idle = () => {};
    const editor = createController({ getFrame: () => 'wide', isReadOnly: () => false,
      onRender: idle, onSyncChrome: idle, onSyncSelection: idle, onFocusSelected: idle,
      onEmit: (name, detail) => events.push({ name, detail }),
    });
    editor.setSection(section);
    if (external) editor.accept = () => { events.push({ name: 'accept' }); return 'accepted'; };
    const applied = editor.apply(ops, 'Replace all');
    console.log(JSON.stringify({ applied, section: editor.section, events }));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    input: JSON.stringify({ section, ops, external }), encoding: 'utf8',
  }));
}

test('labels controls and places Replace all before the results', () => {
  const ui = mount();
  assert.equal(ui.panel.getAttribute('aria-label'), 'Find and replace');
  assert.equal(ui.status.getAttribute('aria-live'), 'polite');
  assert.equal(ui.status.textContent, 'Enter text to find.');
  const fields = ui.panel.children.slice(0, 2);
  assert.deepEqual(ui.panel.children, [...fields, ui.replace, ui.status, ui.list]);
  assert.deepEqual(fields.map((field) => field.querySelector('ui-field-label').textContent), ['Find', 'Replace with']);
  assert.equal(ui.replace.getAttribute('aria-label'), 'Replace all');
  ui.edit('find', 'trail');
  assert.equal(ui.status.textContent, 'No matches.');
  assert.equal(ui.disabled(), true);
});

test('finds and selects blocks in read-only mode', () => {
  const ui = mount();
  const section = { blocks: [
    { id: 'title', type: 'heading', heading: 'Trail trail', label: ' <Map> ' },
    { id: 'group', type: 'group', blocks: [{ id: 'nested', type: 'figure', src: '/a', caption: 'Trail marker' }] },
  ] };
  ui.sync({ section, readOnly: true, selectedIds: ['title'] });
  ui.edit('find', 'TRAIL');
  assert.equal(ui.status.textContent, '3 matches. Replacing is unavailable in read-only mode.');
  assert.equal(ui.input('replace').disabled, true);
  assert.deepEqual(ui.labels(), ['Select Trail trail', 'Select Trail marker']);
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
    { op: 'patch-block', section: 's1', ifRev: 'r2', id: 'first', patch: { heading: '$& $& AAB' } },
    { op: 'patch-block', section: 's1', ifRev: 'r2', id: 'last', patch: { text: 'End $&.' } },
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
  assert.deepEqual(ui.batches[0].ops, [{ op: 'patch-block', id: 'one', patch: { text: 'Take trail.' } }]);
});

const bound = ' Bound fields cannot be replaced here.';
for (const full of [true, false]) {
  test(`replaces local text with bound matches (${full ? 'document' : 'section only'})`, () => {
    const ui = mount();
    const route = { id: 'route', type: 'action', content: '/trail',
      binding: { field: 'route', fallback: '/trail-fallback' } };
    const section = editorSection('s1', 'r1', [route, { id: 'local', type: 'paragraph', text: 'trail map' },
      { ...route, id: 'sign', type: 'heading' }]);
    ui.edit('replace', 'two words');
    if (full) {
      section.blocks.push({ id: 'locked', type: 'paragraph', text: 'Trail fallback', binding: { field: 'notice' } });
      ui.sync({ doc: { section, doc: { route: '/trail-marker', notice: 'Trail notice', _rev: 'r1' },
        schema: { type: 'article', fields: [
          { name: 'route', type: 'url', title: 'Route' },
          { name: 'notice', type: 'string', title: 'Notice', readOnly: true },
        ] },
      } });
      ui.edit('find', 'marker');
      assert.equal(ui.status.textContent, `1 match.${bound}`);
      assert.deepEqual(ui.labels(), ['Select /trail-marker']);
      assert.equal(ui.disabled(), true);
      ui.edit('find', 'notice');
      assert.equal(ui.status.textContent, '1 match. Read-only fields cannot be replaced.');
      assert.equal(ui.disabled(), true);
    } else {
      ui.sync({ section });
    }
    ui.edit('find', 'trail');
    const status = full ? '3 matches. Read-only fields cannot be replaced.' : '2 matches.';
    assert.equal(ui.status.textContent, status + bound);
    assert.equal(ui.disabled(), false);
    ui.click();
    const patch = { op: 'patch-block', section: 's1', ifRev: 'r1', id: 'local', patch: { text: 'two words map' } };
    assert.deepEqual(ui.batches, [{ sectionId: 's1', rev: 'r1', ops: [patch] }]);
    const result = applyInEditor(section, ui.batches[0].ops);
    assert.equal(result.applied, true);
    assert.deepEqual(result.section.blocks.slice(0, 2), [route, { ...section.blocks[1], ...patch.patch }]);
    assert.deepEqual(result.events, [{ name: 'ops', detail: { ops: [patch], rev: 'r1.1' } }]);
  });
}

test('skips a bound fallback when its field is absent from the schema', () => {
  const ui = mount();
  ui.sync({ doc: {
    section: { blocks: [{ id: 'title', type: 'heading', binding: { field: 'title', fallback: 'trail' } }] },
    doc: {}, schema: { type: 'article', fields: [] },
  } });
  ui.edit('find', 'trail');
  assert.equal(ui.status.textContent, `1 match.${bound}`);
  assert.equal(ui.disabled(), true);
});

test('rejects stale patches across sections and revisions', () => {
  const ui = mount();
  const a = editorSection('a', 'r1', [{ id: 'one', type: 'paragraph', text: 'Trail A' }]);
  ui.sync({ section: a });
  ui.edit('find', 'trail');
  ui.click();
  const [batch] = ui.batches;
  for (const [id, code] of [['b', 'section'], ['a', 'stale-rev']]) {
    const latest = editorSection(id, 'r2', [{ ...a.blocks[0], text: 'Current text' }]);
    const result = applyInEditor(latest, batch.ops, true);
    assert.equal(result.applied, false);
    assert.deepEqual(result.section, latest);
    assert.deepEqual(result.events.map(({ name, detail }) => [name, detail.code]), [['error', code]]);
  }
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
