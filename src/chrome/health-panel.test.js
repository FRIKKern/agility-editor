import assert from 'node:assert/strict';
import test from 'node:test';
import { createHealthPanel } from './health-panel.js';

class TestElement extends EventTarget {
  /** @type {TestElement[]} */ children = [];
  attributes = new Map();
  dataset = {};
  hidden = false;
  textContent = '';

  setAttribute(name, value) { this.attributes.set(name, value); }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  /** @param {...TestElement} children */
  append(...children) { this.children.push(...children); }
  /** @param {...TestElement} children */
  replaceChildren(...children) { this.children = children; }
}

const document = /** @type {Document} */ (/** @type {unknown} */ ({ createElement: () => new TestElement() }));

function linkRows(section, tree) {
  const selected = [];
  const { panel, sync } = createHealthPanel(document, { onSelectBlock: (id) => selected.push(id) });
  sync({ section, tree });
  const [, , links] = /** @type {TestElement} */ (/** @type {unknown} */ (panel)).children;
  return { rows: links.children[2].children, selected };
}

const wrapper = { id: 'wrapper', type: 'card', label: 'Wrapper' };
const missing = { id: 'generated', type: 'action', href: '#missing' };

function nestedSlot(blocks) {
  const inner = { id: 'inner', type: 'card', label: 'Inner', slots: { footer: { blocks } } };
  return { ...wrapper, slots: { 'card "details"': { blocks: [inner] } } };
}

test('shows a broken projected link in an empty authored slot without a selection control', () => {
  const section = { blocks: [{ ...wrapper, slots: { details: { blocks: [] } } }] };
  const tree = { blocks: [{ ...wrapper, slots: { details: { blocks: [missing] } } }] };
  const { rows } = linkRows(section, tree);

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].children.map((child) => child.textContent), ['This link has no anchor target.']);
});

test('does not select an authored block when a generated child replaces it in a nested slot', () => {
  const section = { blocks: [nestedSlot([{ id: 'authored', type: 'action' }])] };
  const tree = { blocks: [nestedSlot([missing])] };
  const { rows } = linkRows(section, tree);

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].children.map((child) => child.textContent), ['This link has no anchor target.']);
});

test('selects the exact authored child after projection reorders a slot', () => {
  const child = { id: 'jump', type: 'action', label: 'Jump' };
  const sibling = { id: 'other', type: 'paragraph' };
  const section = { id: 'active', blocks: [nestedSlot([child, sibling])] };
  const projected = { ...child, label: 'Projected', href: '#missing' };
  const tree = { sections: [{ ...section, blocks: [nestedSlot([sibling, projected])] }] };
  const { rows, selected } = linkRows(section, tree);

  assert.equal(rows.length, 1);
  const [message, button] = rows[0].children;
  assert.equal(message.textContent, 'This link has no anchor target.');
  assert.equal(button.attributes.get('aria-label'), 'Select Jump');
  button.children[0].dispatchEvent(new Event('click'));
  assert.deepEqual(selected, ['jump']);
});
