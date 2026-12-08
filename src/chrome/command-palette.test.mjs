import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommandPalette } from './command-palette.js';

class StubElement extends EventTarget {
  attributes = new Map();
  /** @type {StubElement[]} */ children = [];
  dataset = {};
  title = '';
  value = '';
  text = '';
  /** @type {{ isOpen: () => boolean, setOpen: (open: boolean) => void } | undefined} */ api;

  constructor(doc, tag) {
    super();
    this.doc = doc;
    this.tag = tag;
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, value) {
    if (value) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }

  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(hidden) { this.toggleAttribute('hidden', hidden); }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(text) { this.text = text; }
  append(/** @type {StubElement[]} */ ...nodes) { this.children.push(...nodes); }
  prepend(node) { this.children.unshift(node); }
  focus() { this.doc.activeElement = this; }

  querySelector(selector) {
    const matches = selector.startsWith('[')
      ? (node) => node.hasAttribute(selector.slice(1, -1)) : (node) => node.tag === selector;
    return this.descendants().find(matches) ?? null;
  }

  /** @returns {StubElement[]} */
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
}

function mount(platform = 'Linux') {
  /** @type {{ activeElement: StubElement | null }} */ const focus = { activeElement: null };
  const create = (tag) => new StubElement(focus, tag);
  const doc = {
    createElement: create,
    importNode: (node) => node,
    defaultView: { navigator: { platform }, DOMParser: class {
      parseFromString(markup, type) {
        assert.equal(type, 'text/html');
        const body = create('body');
        const stack = [body];
        for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
          const parent = stack.at(-1);
          if (token.startsWith('</')) assert.equal(stack.pop().tag, token.slice(2, -1));
          else if (token.startsWith('<')) {
            const [, tag, attrs] = /^<([\w-]+)([^>]*)>$/.exec(token);
            const child = create(tag);
            for (const [, attr, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
              child.setAttribute(attr, value);
            }
            parent.append(child);
            if (tag !== 'input') stack.push(child);
          } else if (token.trim()) parent.text += token.trim();
        }
        assert.equal(stack.length, 1);
        return { body: { firstElementChild: body.children[0] } };
      }
    } },
  };
  /** @type {import('./command-palette.js').Selection[]} */ const calls = [];
  const palette = createCommandPalette(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
    onRunCommand: (command) => calls.push(command),
  });
  const root = /** @type {StubElement} */ (/** @type {unknown} */ (palette.root));
  const panel = root.querySelector('ui-dialog-content');
  const filter = panel.querySelector('input');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('p');
  const item = (name) => list.children.find((node) => node.text === name);
  const trigger = root.querySelector('ui-button').children[0];
  const expanded = () => trigger.getAttribute('aria-expanded');
  const press = (node) => node.dispatchEvent(new Event('click'));
  return {
    ...palette, root, calls, panel, list, status, filter, trigger, focus, item, expanded, press,
    labels: () => list.children.filter((node) => !node.hidden).map((node) => node.text),
    key: (key) => filter.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key })),
    active(name = '') {
      const row = item(name);
      assert.equal(filter.getAttribute('aria-activedescendant'), row?.getAttribute('id') ?? null);
      assert.deepEqual(list.children.filter((node) => node.hasAttribute('data-highlighted')), row ? [row] : []);
    },
    type(query) {
      filter.value = query;
      filter.dispatchEvent(new Event('input'));
    },
  };
}

/** @returns {import('../core/shell-commands.js').Context} */
function editorContext() {
  return {
    section: { id: 's1', blocks: [{ id: 'hero', type: 'heading', heading: 'Welcome', level: 2 }] },
    selection: { section: 's1', ids: ['hero'] },
    schema: { type: 'page', fields: [{ name: 'title', type: 'string', title: 'Title' }] },
    doc: { _rev: 'r7', title: 'Welcome' },
    readOnly: false,
  };
}

test('builds named BarkUI controls and shows explanations for unavailable commands', () => {
  const p = mount();
  assert.equal(p.root.tag, 'ui-dialog');
  assert.equal(p.root.querySelector('ui-button').getAttribute('aria-label'), 'Commands');
  assert.equal(p.trigger.getAttribute('aria-haspopup'), 'dialog');
  const field = p.panel.querySelector('ui-field');
  assert.equal(field.querySelector('ui-field-label').textContent, 'Filter commands');
  assert.equal(p.filter.getAttribute('role'), 'combobox');
  assert.equal(p.filter.getAttribute('aria-controls'), p.list.getAttribute('id'));
  assert.equal(p.list.getAttribute('role'), 'listbox');
  assert.deepEqual(p.labels(), ['New field', 'Bind to document field', 'Unbind document field', 'Turn into',
    'Compare preview stages', 'Switch to Web', 'Switch to Email', 'Switch to TUI']);
  const row = p.item('New field');
  assert.equal(row.getAttribute('role'), 'option');
  assert.equal(row.getAttribute('aria-disabled'), 'true');
  assert.equal(row.title, 'Select a block first.');
  assert.equal(row.getAttribute('aria-description'), row.title);
});

test('filters by visible label and shortcut and announces an empty result', () => {
  const p = mount('MacIntel');
  const shortcuts = { 'inspect-taste': 'Mod+Shift+ArrowUp', 'turn-into': null, 'new-field': 'Ctrl+Control+N' };
  p.sync({ surface: 'email', context: { shortcuts } });
  p.open();
  const compare = p.item('Compare preview stages');
  const kbd = compare.querySelector('kbd');
  assert.equal(kbd.textContent, 'Shift+Cmd+Up');
  assert.equal(kbd.getAttribute('aria-hidden'), 'true');
  assert.equal(compare.getAttribute('aria-keyshortcuts'), 'Shift+Meta+ArrowUp');
  assert.equal(p.item('Turn into').querySelector('kbd').hidden, true);
  assert.equal(p.item('New field').hasAttribute('aria-keyshortcuts'), false);
  p.type('  CMD+UP ');
  assert.deepEqual(p.labels(), ['Compare preview stages']);
  p.type(' document FIELD ');
  assert.deepEqual(p.labels(), ['Bind to document field', 'Unbind document field']);
  p.type('inspect-taste');
  assert.deepEqual(p.labels(), []);
  assert.equal(p.status.textContent, 'No matching commands.');
  p.type('switch');
  assert.equal(p.status.textContent, '');
  p.sync({ platform: 'windows', surface: 'email', context: { shortcuts } });
  assert.equal(kbd.textContent, 'Ctrl+Shift+Up');
  assert.equal(p.filter.value, 'switch');
  p.sync({ platform: 'linux', context: { shortcuts: { 'inspect-taste': 'Meta+K' } } });
  assert.equal(kbd.textContent, 'Super+K');
  assert.equal(compare.getAttribute('aria-keyshortcuts'), 'Meta+K');
});

test('moves the highlight among visible enabled commands and runs the highlighted command', () => {
  const p = mount();
  p.sync({ context: editorContext() });
  p.open();
  p.active('New field');
  for (const [key, label] of [['ArrowDown', 'Bind to document field'], ['ArrowDown', 'Turn into'],
    ['ArrowUp', 'Bind to document field'], ['End', 'Switch to TUI'], ['Home', 'New field']]) {
    p.key(key);
    p.active(label);
  }
  p.type('switch');
  p.active('Switch to Email');
  p.key('ArrowUp');
  p.active('Switch to TUI');
  assert.equal(p.focus.activeElement, p.filter);
  p.key('Enter');
  assert.equal(p.calls[0].id, 'switch-surface:tui');
  p.open();
  p.active('New field');
  for (const query of ['unbind', 'missing']) {
    p.type(query);
    p.key('ArrowDown');
    p.active();
    p.key('Enter');
  }
  assert.equal(p.calls.length, 1);
  assert.equal(p.expanded(), 'true');
});

test('the trigger, Close button, Escape and public methods share the dialog state', () => {
  const p = mount();
  assert.equal(p.expanded(), 'false');
  p.press(p.trigger);
  assert.equal(p.expanded(), 'true');
  assert.equal(p.focus.activeElement, p.filter);
  p.type('missing');
  p.open();
  assert.equal(p.filter.value, 'missing');
  const escape = () => Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
  p.panel.dispatchEvent(Object.assign(escape(), { isComposing: true }));
  assert.equal(p.expanded(), 'true');
  assert.equal(p.panel.dispatchEvent(escape()), false);
  assert.equal(p.expanded(), 'false');
  assert.equal(p.focus.activeElement, p.trigger);
  p.open();
  assert.equal(p.filter.value, '');
  const closeButton = p.panel.querySelector('[data-dialog-actions]').querySelector('ui-button');
  assert.equal(closeButton.getAttribute('aria-label'), 'Close');
  p.press(closeButton.children[0]);
  assert.equal(p.panel.hidden, true);
  p.open();
  p.close();
  p.close();
  assert.equal(p.expanded(), 'false');
});

test('follows the BarkUI dialog API and external dismissal, including a canceled change', async () => {
  const p = mount();
  let opened = false;
  p.root.api = { isOpen: () => opened, setOpen: (open) => {
    const event = new CustomEvent('openchange', { detail: { value: open }, cancelable: true });
    if (p.root.dispatchEvent(event)) opened = open;
  } };
  p.press(p.trigger);
  assert.equal(p.expanded(), 'true');
  p.root.addEventListener('openchange', (event) => event.preventDefault(), { once: true });
  p.press(p.item('Switch to Email'));
  await Promise.resolve();
  assert.equal(p.expanded(), 'true');
  assert.deepEqual(p.calls, []);
  p.root.api.setOpen(false);
  await Promise.resolve();
  assert.equal(p.expanded(), 'false');
});

test('runs current planned intents and ignores hidden, disabled and closed selections', () => {
  const p = mount();
  const compare = p.item('Compare preview stages');
  p.press(p.item('Switch to Email'));
  p.open();
  p.press(compare);
  p.type('field');
  p.press(p.item('Switch to Email'));
  assert.deepEqual(p.calls, []);
  p.type('');
  p.press(p.item('Switch to Email'));
  assert.deepEqual(p.calls.map((command) => command.intent), [{ kind: 'switch-surface', from: 'web', to: 'email' }]);
  p.sync({ profile: 'email-composer', surface: 'email', context: { tasteStage: 2 } });
  assert.equal(p.item('Compare preview stages'), compare);
  assert.equal(compare.hasAttribute('aria-description'), false);
  p.open();
  p.press(compare);
  assert.equal(p.calls.at(-1).label, 'Compare preview stages');
  assert.deepEqual(p.calls.at(-1).intent, {
    kind: 'inspect-taste', referenceSurface: 'web', surface: 'email', fromStage: 2, toStage: 1,
  });
  assert.equal(p.expanded(), 'false');
});

test('hands off choices, plans inputs and keeps the dialog open after a refusal', () => {
  const p = mount();
  const context = editorContext();
  p.sync({ context });
  p.open();
  p.press(p.item('Bind to document field'));
  assert.deepEqual(p.calls[0].choices, ['title']);
  assert.equal(p.calls[0].intent, undefined);
  p.sync({ context, inputs: { 'bind-field': { field: 'missing' }, 'turn-into': { type: 'paragraph' } } });
  p.open();
  p.press(p.item('Bind to document field'));
  assert.equal(p.calls.length, 1);
  assert.equal(p.expanded(), 'true');
  assert.equal(p.status.textContent, 'Choose a compatible document field.');
  p.press(p.item('Turn into'));
  assert.equal(p.calls[1].intent.kind, 'preview-turn-into');
  assert.equal(p.calls[1].intent.requiresConfirmation, true);
  assert.equal(p.calls[1].intent.op.ifRev, 'r7');
  p.open();
  context.readOnly = true;
  p.press(p.item('New field'));
  assert.equal(p.calls.length, 2);
  assert.equal(p.status.textContent, 'This content is read-only.');
  p.sync({ context });
  assert.equal(p.item('New field').getAttribute('aria-disabled'), 'true');
  assert.equal(p.item('New field').title, 'This content is read-only.');
});
