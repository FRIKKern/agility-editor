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
