import { deepEqual, equal } from 'node:assert/strict';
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
  getAttribute(name) { return this.attr(name); }
  attr(name) { return this.attributes.get(name) ?? null; }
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
        equal(type, 'text/html');
        const body = create('body');
        const stack = [body];
        for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
          const parent = stack.at(-1);
          if (token.startsWith('</')) equal(stack.pop().tag, token.slice(2, -1));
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
        equal(stack.length, 1);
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
  const list = panel.querySelector('ui-command-list');
  const status = panel.querySelector('ui-command-status');
  const item = (name) => list.children.find((node) => node.text === name);
  const trigger = root.querySelector('ui-button').children[0];
  const expanded = () => trigger.attr('aria-expanded');
  const press = (node) => node.dispatchEvent(new Event('click'));
  return {
    ...palette, root, calls, panel, list, status, filter, trigger, focus, item, expanded, press,
    labels: () => list.children.filter((node) => !node.hidden).map((node) => node.text),
    key: (key) => filter.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key })),
    active(name = '') {
      const row = item(name);
      equal(filter.attr('aria-activedescendant'), row?.attr('id') ?? null);
      deepEqual(list.children.filter((node) => node.hasAttribute('data-highlighted')), row ? [row] : []);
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

test('composes BarkUI controls and explains disabled commands', () => {
  const p = mount();
  equal(p.root.tag, 'ui-dialog');
  equal(p.root.querySelector('ui-button').attr('aria-label'), 'Commands');
  equal(p.trigger.attr('aria-haspopup'), 'dialog');
  const field = p.panel.querySelector('ui-field');
  equal(field.querySelector('ui-field-label').textContent, 'Filter commands');
  const command = p.root.querySelector('ui-command');
  equal(command.querySelector('ui-command-input').querySelector('input'), p.filter);
  equal(command.querySelector('ui-command-list'), p.list);
  equal(p.filter.attr('role'), 'combobox');
  equal(p.filter.attr('aria-controls'), p.list.attr('id'));
  equal(p.list.attr('role'), 'listbox');
  deepEqual(p.labels(), ['New field', 'Bind to document field', 'Unbind document field', 'Turn into',
    'Compare preview stages', 'Switch to Web', 'Switch to Email', 'Switch to TUI']);
  const row = p.item('New field');
  equal(p.list.querySelector('ui-command-item'), row);
  equal(row.attr('role'), 'option');
  equal(row.attr('aria-disabled'), 'true');
  equal(row.title, 'Select a block first.');
  equal(row.attr('aria-description'), row.title);
  p.sync({ profile: 'word-doc', surface: 'web' });
  p.open();
  p.active();
  equal(p.status.textContent, 'No commands available.');
});

test('filters by label and shortcut and announces empty results', () => {
  const p = mount('MacIntel');
  const shortcuts = { 'inspect-taste': 'Mod+Shift+ArrowUp', 'turn-into': null, 'new-field': 'Ctrl+Control+N' };
  p.sync({ surface: 'email', context: { shortcuts } });
  p.open();
  const compare = p.item('Compare preview stages'), kbd = compare.querySelector('kbd');
  equal(kbd.textContent, 'Shift+Cmd+Up');
  equal(kbd.attr('aria-hidden'), 'true');
  equal(compare.attr('aria-keyshortcuts'), 'Shift+Meta+ArrowUp');
  equal(p.item('Turn into').querySelector('kbd').hidden, true);
  equal(p.item('New field').hasAttribute('aria-keyshortcuts'), false);
  p.type('  CMD+UP ');
  deepEqual(p.labels(), ['Compare preview stages']);
  p.type(' document FIELD ');
  deepEqual(p.labels(), ['Bind to document field', 'Unbind document field']);
  p.type('inspect-taste');
  deepEqual(p.labels(), []);
  equal(p.status.textContent, 'No matching commands.');
  p.type('switch');
  equal(p.status.textContent, '');
  p.sync({ platform: 'windows', surface: 'email', context: { shortcuts } });
  equal(kbd.textContent, 'Ctrl+Shift+Up');
  equal(p.filter.value, 'switch');
  p.sync({ platform: 'linux', context: { shortcuts: { 'inspect-taste': 'Meta+K' } } });
  equal(kbd.textContent, 'Super+K');
  equal(compare.attr('aria-keyshortcuts'), 'Meta+K');
  const tokens = { CapsLock: 'CapsLock', Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight' };
  for (const [key, aria] of Object.entries(tokens)) {
    p.sync({ context: { shortcuts: { 'new-field': `Ctrl+${key}` } } });
    equal(p.item('New field').attr('aria-keyshortcuts'), `Control+${aria}`);
  }
});

test('navigates enabled results and runs the highlighted command', () => {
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
  equal(p.focus.activeElement, p.filter);
  p.key('Enter');
  equal(p.calls[0].id, 'switch-surface:tui');
  p.open();
  p.active('New field');
  for (const query of ['unbind', 'missing']) {
    p.type(query);
    p.key('ArrowDown');
    p.active();
    p.key('Enter');
  }
  equal(p.calls.length, 1);
  equal(p.expanded(), 'true');
});

test('shares dialog state across controls and public methods', () => {
  const p = mount();
  equal(p.expanded(), 'false');
  p.press(p.trigger);
  equal(p.expanded(), 'true');
  equal(p.focus.activeElement, p.filter);
  p.type('missing');
  p.open();
  equal(p.filter.value, 'missing');
  const escape = () => Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
  p.panel.dispatchEvent(Object.assign(escape(), { isComposing: true }));
  equal(p.expanded(), 'true');
  equal(p.panel.dispatchEvent(escape()), false);
  equal(p.expanded(), 'false');
  equal(p.focus.activeElement, p.trigger);
  p.open();
  equal(p.filter.value, '');
  const closeButton = p.panel.querySelector('[data-dialog-actions]').querySelector('ui-button');
  equal(closeButton.attr('aria-label'), 'Close');
  p.press(closeButton.children[0]);
  equal(p.panel.hidden, true);
  p.open();
  p.close();
  p.close();
  equal(p.expanded(), 'false');
});

test('follows BarkUI dismissal and handles canceled changes', async () => {
  const p = mount();
  let opened = false;
  p.root.api = { isOpen: () => opened, setOpen: (open) => {
    const event = new CustomEvent('openchange', { detail: { value: open }, cancelable: true });
    if (p.root.dispatchEvent(event)) opened = open;
  } };
  p.press(p.trigger);
  equal(p.expanded(), 'true');
  p.root.addEventListener('openchange', (event) => event.preventDefault(), { once: true });
  p.press(p.item('Switch to Email'));
  await Promise.resolve();
  equal(p.expanded(), 'true');
  deepEqual(p.calls, []);
  p.root.api.setOpen(false);
  await Promise.resolve();
  equal(p.expanded(), 'false');
});

test('runs current intents for available commands', () => {
  const p = mount();
  const compare = p.item('Compare preview stages');
  p.press(p.item('Switch to Email'));
  p.open();
  p.press(compare);
  p.type('field');
  p.press(p.item('Switch to Email'));
  deepEqual(p.calls, []);
  p.type('');
  p.press(p.item('Switch to Email'));
  deepEqual(p.calls.map((command) => command.intent), [{ kind: 'switch-surface', from: 'web', to: 'email' }]);
  p.sync({ profile: 'email-composer', surface: 'email', context: { tasteStage: 2 } });
  equal(p.item('Compare preview stages'), compare);
  equal(compare.hasAttribute('aria-description'), false);
  p.open();
  p.press(compare);
  equal(p.calls.at(-1).label, 'Compare preview stages');
  deepEqual(p.calls.at(-1).intent, {
    kind: 'inspect-taste', referenceSurface: 'web', surface: 'email', fromStage: 2, toStage: 1,
  });
  equal(p.expanded(), 'false');
});

test('passes on choices and keeps the dialog open for refusals', () => {
  const p = mount(), context = editorContext();
  p.sync({ context });
  p.open();
  p.press(p.item('Bind to document field'));
  deepEqual(p.calls[0].choices, ['title']);
  equal(p.calls[0].intent, undefined);
  p.sync({ context, inputs: { 'bind-field': { field: 'missing' }, 'turn-into': { type: 'paragraph' } } });
  p.open();
  p.press(p.item('Bind to document field'));
  equal(p.calls.length, 1);
  equal(p.expanded(), 'true');
  equal(p.status.textContent, 'Choose a compatible document field.');
  p.press(p.item('Turn into'));
  equal(p.calls[1].intent.kind, 'preview-turn-into');
  const { requiresConfirmation, op } = p.calls[1].intent;
  equal(requiresConfirmation, true);
  equal(op.ifRev, 'r7');
  p.open();
  context.readOnly = true;
  p.press(p.item('New field'));
  equal(p.calls.length, 2);
  equal(p.status.textContent, 'This content is read-only.');
  p.sync({ context });
  equal(p.item('New field').attr('aria-disabled'), 'true');
  equal(p.item('New field').title, 'This content is read-only.');
});
