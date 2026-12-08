import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listProfileShortcuts } from '../core/shortcut-map.js';
import { createShortcutSheet } from './shortcut-sheet.js';

class Element extends EventTarget {
  attributes = new Map();
  /** @type {Element[]} */ children = [];
  text = '';
  isConnected = false;
  /** @type {{ setOpen: (open: boolean) => boolean } | undefined} */ api;

  constructor(tag) {
    super();
    this.tag = tag;
  }

  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(text) { this.text = text; }
  get firstElementChild() { return this.children[0] ?? null; }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  toggleAttribute(key, on) { if (on) this.attributes.set(key, ''); else this.attributes.delete(key); }
  hasChildNodes() { return this.children.length > 0; }
  append(...children) { this.children.push(...children); }
  replaceChildren(fragment) { this.children = [...fragment.children]; }

  querySelector(selector) {
    const [, slot] = /^\[data-slot="([^"]+)"\]$/.exec(selector);
    return this.children.find((child) => child.getAttribute('data-slot') === slot)
      ?? this.children.map((child) => child.querySelector(selector)).find(Boolean) ?? null;
  }
}

// This parser only handles the fixed, paired element markup used by the sheet.
class Parser {
  parseFromString(markup, type) {
    assert.equal(type, 'text/html');
    const body = new Element('body');
    const stack = [body];
    for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
      const parent = stack.at(-1);
      if (token.startsWith('</')) {
        assert.equal(stack.pop().tag, token.slice(2, -1));
      } else if (token.startsWith('<')) {
        const [, tag, attributes] = /^<([\w-]+)([^>]*)>$/.exec(token);
        const node = new Element(tag);
        for (const [, key, value = ''] of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
          node.attributes.set(key, value);
        }
        parent.append(node);
        stack.push(node);
      } else if (token.trim()) {
        parent.text += token;
      }
    }
    assert.equal(stack.length, 1);
    return { body };
  }
}

/** @param {Parameters<typeof createShortcutSheet>[1]} [options] */
function fixture(options) {
  const doc = {
    defaultView: { DOMParser: Parser },
    importNode: (node, deep) => { assert.equal(deep, true); return node; },
    createElement: (tag) => new Element(tag),
    createDocumentFragment: () => new Element('fragment'),
  };
  const sheet = createShortcutSheet(/** @type {Document} */ (/** @type {unknown} */ (doc)), options);
  const root = /** @type {Element} */ (/** @type {unknown} */ (sheet.root));
  const groups = root.querySelector('[data-slot="agility-shortcut-groups"]');
  function rows() {
    return groups.children.filter((node) => node.tag === 'section').map(({ children: [title, list] }) => [
      title.textContent,
      list.children.map((node) => node.textContent),
    ]);
  }
  return { ...sheet, root, groups, rows };
}

test('shortcut sheet provides the BarkUI dialog focus and dismissal parts with named native slots', () => {
  const { root, groups } = fixture();
  const [trigger, backdrop, content] = root.children;
  const [title, body, close] = content.children;
  const [button] = trigger.children;
  assert.equal(root.tag, 'ui-dialog');
  assert.equal(root.getAttribute('data-slot'), 'dialog');
  assert.equal(root.getAttribute('dismissible'), null);
  assert.equal(trigger.tag, 'ui-dialog-trigger');
  assert.equal(button.tag, 'ui-button');
  assert.equal(button.firstElementChild.tag, 'button');
  assert.equal(button.firstElementChild.textContent, 'Keyboard shortcuts');
  assert.equal(button.firstElementChild.getAttribute('aria-haspopup'), 'dialog');
  const slots = /** @type {const} */ ([[backdrop, 'dialog-backdrop'], [content, 'dialog-content'],
    [title, 'dialog-title']]);
  for (const [node, slot] of slots) {
    assert.equal(node.tag, `ui-${slot}`);
    assert.equal(node.getAttribute('data-slot'), slot);
  }
  assert.equal(backdrop.hasAttribute('hidden'), true);
  assert.equal(content.hasAttribute('hidden'), true);
  assert.equal(title.textContent, 'Keyboard shortcuts');
  assert.equal(body, groups);
  assert.equal(close.tag, 'ui-dialog-close');
  assert.equal(close.firstElementChild.getAttribute('type'), 'button');
  assert.equal(close.firstElementChild.textContent, 'Close');
});

test('shortcut sheet derives default chords from the core map and accepts raw profile bindings', () => {
  const { rows, sync, groups } = fixture();
  const expected = listProfileShortcuts('page-builder').filter(({ shortcut }) => shortcut);
  const chords = groups.children.flatMap(({ children: [, list] }) => list.children
    .filter((node) => node.tag === 'dd').map((node) => {
      assert.equal(node.firstElementChild.tag, 'kbd');
      return node.firstElementChild.textContent;
    }));
  assert.deepEqual(chords.toSorted(), expected.map(({ shortcut }) => shortcut).toSorted());
  assert.deepEqual(rows()[0], [
    'Workspace', ['Open command palette', 'Ctrl+K', 'Compare preview stages', 'Alt+Shift+I'],
  ]);
  sync({ shortcuts: listProfileShortcuts('word-doc', { platform: 'mac', shortcuts: { 'turn-into': null } }) });
  assert.deepEqual(rows(), [['Workspace', ['Open command palette', 'Cmd+K']]]);
});

test('shortcut sheet groups custom entries in order and renders labels and chords as text', () => {
  const { rows } = fixture({ shortcuts: [
    { category: 'Navigation', commandId: 'inspect-taste', label: 'Go to <canvas>', shortcut: ' Ctrl+K ' },
    { category: 'Editing', label: 'Change type', shortcut: 'Alt+T' },
    { category: 'Navigation', label: 'Next frame', shortcut: 'Tab' },
    { category: 'Navigation', commandId: 'go-to-review', shortcut: 'Shift+Meta+R' },
    { category: 'Unused', label: 'No key', shortcut: null },
    { category: 'Unused', label: 'Blank key', shortcut: ' ' },
    { category: 'Unused', shortcut: 'F2' },
  ] });
  assert.deepEqual(rows(), [
    ['Navigation', ['Go to <canvas>', 'Ctrl+K', 'Next frame', 'Tab', 'Go to review', 'Shift+Cmd+R']],
    ['Editing', ['Change type', 'Alt+T']],
  ]);
});

test('shortcut sheet stays available in read-only mode and filters editing chords across partial syncs', () => {
  const { root, rows, groups, sync, open } = fixture();
  sync({ readOnly: true });
  assert.deepEqual(rows().map(([category]) => category), ['Workspace']);
  open();
  assert.equal(root.hasAttribute('default-open'), true);
  sync({ shortcuts: [
    { category: 'Actions', label: 'Edit', requiresWrite: true, shortcut: 'F2' },
    { scope: 'editor', label: 'Find', requiresWrite: false, shortcut: 'Ctrl+F' },
  ] });
  assert.deepEqual(rows(), [['Editor', ['Find', 'Ctrl+F']]]);
  sync({ readOnly: false });
  assert.deepEqual(rows(), [['Actions', ['Edit', 'F2']], ['Editor', ['Find', 'Ctrl+F']]]);
  sync({ shortcuts: [] });
  assert.equal(groups.textContent, 'No shortcuts available.');
  assert.equal(root.hasAttribute('default-open'), true);
});

test('shortcut sheet sets pending visibility before upgrade and uses the live dialog controller after mount', () => {
  const { open, close, root, sync } = fixture();
  open();
  assert.equal(root.hasAttribute('default-open'), true);
  close();
  assert.equal(root.hasAttribute('default-open'), false);
  Object.defineProperty(root, 'open', { value: false, writable: true });
  open();
  assert.equal(Reflect.get(root, 'open'), true);
  close();
  assert.equal(Reflect.get(root, 'open'), false);
  const requests = [];
  root.isConnected = true;
  root.api = { setOpen: (open) => { requests.push(open); return true; } };
  open();
  sync({ readOnly: true });
  close();
  assert.deepEqual(requests, [true, false]);
});
