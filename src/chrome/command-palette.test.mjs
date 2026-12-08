import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createCommandPalette } from './command-palette.js';

class StubElement extends EventTarget {
  attributes = new Map();
  /** @type {StubElement[]} */ children = [];
  /** @type {StubElement | null} */ parentNode = null;
  dataset = {};
  title = '';
  ariaDescription = null;
  ariaDisabled = null;
  ariaExpanded = null;
  ariaKeyShortcuts = null;
  value = '';
  text = '';
  /** @type {{ isOpen: () => boolean, setOpen: (open: boolean) => void } | undefined} */ api;

  constructor(doc, tag) {
    super();
    this.doc = doc;
    this.tag = tag;
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  get id() { return this.attr('id'); }
  set id(id) { this.setAttribute('id', id); }
  attr(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, value) { if (value) this.setAttribute(name, ''); else this.removeAttribute(name); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(hidden) { this.toggleAttribute('hidden', hidden); }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(text) { this.text = text; }
  get isConnected() { return this.tag === '#document' || !!this.parentNode?.isConnected; }
  remove() {
    const siblings = this.parentNode?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }
  append(node) { node.remove(); node.parentNode = this; this.children.push(node); }
  prepend(node) { this.append(node); this.children.unshift(this.children.pop()); }
  closest(tag) { return this.tag === tag ? this : this.parentNode?.closest(tag); }
  focus() { this.doc.activeElement = this; }

  querySelector(tag) { return this.descendants().find((node) => node.tag === tag); }

  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
}

function mount(platform = 'Linux') {
  /** @type {{ activeElement: StubElement | null }} */ const focus = { activeElement: null };
  const create = (tag) => new StubElement(focus, tag);
  const doc = { createElement: create, importNode: (node) => node,
    defaultView: { navigator: { platform }, DOMParser: class {
      parseFromString(markup, type) {
        equal(type, 'text/html');
        const body = create('body');
        const stack = [body];
        for (const [, close, tag, attrs, text] of markup.matchAll(/<(\/?)([\w-]+)([^>]*)>|([^<]+)/g)) {
          const parent = stack.at(-1);
          if (close) equal(stack.pop().tag, tag);
          else if (tag) {
            const child = create(tag);
            for (const [, attr, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
              child.setAttribute(attr, value);
            }
            parent.append(child);
            if (tag !== 'input') stack.push(child);
          } else parent.text += text.trim();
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
  const page = create('#document'); page.append(root);
  const panel = root.querySelector('ui-dialog-content');
  const filter = panel.querySelector('input');
  const list = panel.querySelector('ui-command-list');
  const status = panel.querySelector('ui-command-status');
  const item = (name) => list.children.find((node) => node.text.trim() === name);
  const trigger = root.querySelector('ui-button').children[0];
  const expanded = () => trigger.ariaExpanded;
  const press = (node) => node.dispatchEvent(new Event('click'));
  const key = (key, target = filter, props = {}) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ...props });
    Object.defineProperty(event, 'target', { value: target });
    return panel.dispatchEvent(event);
  };
  return {
    ...palette, root, page, calls, panel, list, status, filter, trigger, focus, item, expanded, press, key,
    labels: () => list.children.filter((node) => !node.hidden).map((node) => node.text.trim()),
    active: (name = '') => equal(filter.attr('aria-activedescendant'), item(name)?.id ?? null),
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
  equal(p.panel.querySelector('ui-field-label').textContent, 'Filter commands');
  equal(p.filter.attr('aria-controls'), p.list.attr('id'));
  deepEqual(p.labels(), ['New field', 'Bind to document field', 'Unbind document field', 'Turn into',
    'Compare preview stages', 'Switch to Web', 'Switch to Email', 'Switch to TUI']);
  const row = p.item('New field');
  equal(row.ariaDisabled, 'true');
  equal(row.title, 'Select a block first.');
  equal(row.ariaDescription, row.title);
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
  equal(compare.ariaKeyShortcuts, 'Shift+Meta+ArrowUp');
  equal(p.item('Turn into').querySelector('kbd').hidden, true);
  p.type('  CMD+UP ');
  deepEqual(p.labels(), ['Compare preview stages']);
  p.type('inspect-taste');
  equal(p.status.textContent, 'No matching commands.');
  p.type('switch');
  p.sync({ platform: 'windows', surface: 'email', context: { shortcuts } });
  equal(kbd.textContent, 'Ctrl+Shift+Up');
  p.sync({ platform: 'linux', context: { shortcuts: { 'inspect-taste': 'Meta+K' } } });
  equal(kbd.textContent, 'Super+K');
  equal(compare.ariaKeyShortcuts, 'Meta+K');
  const tokens = { CapsLock: 'CapsLock', Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight',
    PrintScreen: 'PrintScreen', contextmenu: 'ContextMenu', mediaplaypause: 'MediaPlayPause',
    AudioVolumeUp: 'AudioVolumeUp', ALTGRAPH: 'AltGraph', tvinputhdmi3: 'TVInputHDMI3', esc: 'Escape',
    CustomKey: 'CustomKey', customKey: 'customKey' };
  for (const [key, aria] of Object.entries(tokens)) {
    p.sync({ context: { shortcuts: { 'new-field': `Ctrl+${key}` } } });
    equal(p.item('New field').ariaKeyShortcuts, `Control+${aria}`);
  }
});

test('ignores clicks and Enter when ownership is broken', () => {
  for (const move of [
    (p, row) => row.remove(), (p, row) => p.page.append(row), (p, row) => mount().list.append(row),
    (p) => p.root.remove(), (p) => p.panel.remove(), (p) => p.page.append(p.panel),
    (p) => p.list.remove(), (p) => p.panel.append(p.list),
    (p, row) => { const nested = mount(); p.list.append(nested.root); nested.list.append(row); },
  ]) {
    const p = mount();
    p.open();
    p.active('Switch to Email');
    const row = p.item('Switch to Email');
    move(p, row);
    p.press(row);
    p.key('Enter');
    equal(p.expanded(), 'true');
    deepEqual(p.calls, []);
    if (row.closest('ui-dialog') !== p.root) equal(p.key('Escape', row), true);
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
  p.key('Escape', p.panel, { isComposing: true });
  equal(p.expanded(), 'true');
  equal(p.key('Escape'), false);
  equal(p.expanded(), 'false');
  equal(p.focus.activeElement, p.trigger);
  p.open();
  equal(p.filter.value, '');
  const closeButton = p.panel.querySelector('ui-button'), actions = closeButton.parentNode;
  p.page.append(closeButton);
  p.press(closeButton.children[0]);
  equal(p.expanded(), 'true');
  actions.append(closeButton);
  p.press(closeButton.children[0]);
  equal(p.panel.hidden, true);
  p.page.append(p.trigger);
  p.press(p.trigger);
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
  p.type('field'); p.press(p.item('Switch to Email'));
  deepEqual(p.calls, []);
  p.type('');
  p.press(p.item('Switch to Email'));
  deepEqual(p.calls.map((command) => command.intent), [{ kind: 'switch-surface', from: 'web', to: 'email' }]);
  p.sync({ profile: 'email-composer', surface: 'email', context: { tasteStage: 2 } });
  equal(p.item('Compare preview stages'), compare);
  p.open();
  p.press(compare);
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
  p.sync({ context, inputs: { 'bind-field': { field: 'missing' }, 'turn-into': { type: 'paragraph' } } });
  p.open();
  p.press(p.item('Bind to document field'));
  equal(p.status.textContent, 'Choose a compatible document field.');
  p.press(p.item('Turn into'));
  equal(p.calls[1].intent.kind, 'preview-turn-into');
  equal(p.calls[1].intent.op.ifRev, 'r7');
  p.open();
  context.readOnly = true;
  p.press(p.item('New field'));
  equal(p.calls.length, 2);
  equal(p.status.textContent, 'This content is read-only.');
  p.sync({ context });
  equal(p.item('New field').ariaDisabled, 'true');
});
