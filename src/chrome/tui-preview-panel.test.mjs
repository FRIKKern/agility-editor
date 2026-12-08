import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTuiPreviewPanel } from './tui-preview-panel.js';

class MockElement extends EventTarget {
  attrs = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement | null} */ parent = null;
  dataset = {};
  textContent = '';
  tabIndex = -1;

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  setAttribute(key, value) { this.attrs.set(key, value); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  hasAttribute(key) { return this.attrs.has(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attrs.delete(key);
  }

  get firstElementChild() { return this.children[0] ?? null; }
  get isConnected() { return this.tagName === 'document' || Boolean(this.parent?.isConnected); }

  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parent = this;
      this.children.push(node);
    }
  }

  remove() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }

  contains(node) { return this === node || this.children.some((child) => child.contains(node)); }

  querySelectorAll(selector) {
    const [, tag, attr, value] = /^([\w-]*)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(selector);
    return this.children.flatMap((node) => [
      ...(!tag || node.tagName === tag) && (!attr || node.getAttribute(attr) === value) ? [node] : [],
      ...node.querySelectorAll(selector),
    ]);
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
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
        stack.push(node);
      } else {
        parent.textContent += token;
      }
    }
    assert.equal(stack.length, 1);
    return { body };
  }
}

function mount(onSelect) {
  const root = new MockElement('document');
  const doc = {
    defaultView: { DOMParser: MockParser },
    importNode(node, deep) {
      assert.equal(deep, true);
      node.remove();
      return node;
    },
    createElement: (tag) => new MockElement(tag),
  };
  const calls = [];
  const panel = createTuiPreviewPanel(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
    onSelectBlock(id) {
      calls.push(id);
      onSelect?.(id);
    },
  });
  const element = /** @type {MockElement} */ (/** @type {unknown} */ (panel.element));
  root.append(element);
  const pre = element.querySelector('pre');
  const width = element.querySelector('ui-segmented-control');
  const button = (name) => element.querySelector(`ui-button[aria-label="${name}"]`).firstElementChild;
  return {
    ...panel, element, root, pre, width, calls, button,
    status: element.querySelector('p[role="status"]'),
    summary: element.querySelector('[data-slot="agility-tui-focus"]'),
    click: (name) => button(name).dispatchEvent(new Event('click')),
    columns: (value) => width.dispatchEvent(new CustomEvent('valuechange', { detail: { value } })),
    key(key, modifiers = {}) {
      const event = new Event('keydown', { cancelable: true });
      Object.assign(event, { key, ...modifiers });
      pre.dispatchEvent(event);
      return event.defaultPrevented;
    },
    focused: () => pre.textContent.match(/data-block-id="([^"]+)"[^\n]*\n│ \[focus\]/u)?.[1],
  };
}

const heading = Object.freeze({ type: 'heading', id: 'title', heading: 'Trail guide', level: 1 });
const paragraph = Object.freeze({ type: 'paragraph', id: 'intro', text: '<img src=x> is literal text.',
  binding: Object.freeze({ field: 'intro' }) });
const figure = Object.freeze({ type: 'figure', id: 'map', content: Object.freeze({ alt: 'A map of the trail' }) });
const section = Object.freeze({ id: 'guide', blocks: Object.freeze([heading, paragraph, figure]) });

test('renders the selected width as text and keeps preview controls active in read-only state', () => {
  const p = mount();
  p.sync(Object.freeze({ section, selectedBlockId: 'intro', readOnly: true }));
  assert.equal(p.width.getAttribute('value'), '80');
  const options = p.width.querySelectorAll('ui-segmented-control-item');
  assert.deepEqual(options.map((item) => item.getAttribute('value')), ['80', '100', '120']);
  assert.equal(p.width.hasAttribute('disabled'), false);
  assert.equal(p.button('Next focus').hasAttribute('data-disabled'), false);
  assert.equal(p.pre.tabIndex, 0);
  for (const width of ['80', '100', '120']) {
    p.columns(width);
    assert.ok(p.pre.textContent.split('\n').every((line) => line.length === Number(width)));
    assert.equal(p.focused(), 'intro');
  }
  const frame = p.pre.textContent;
  p.columns('90');
  assert.equal(p.pre.textContent, frame);
  assert.match(frame, /<img src=x> is literal text\./);
  assert.match(frame, /\[field:intro\]/);
  assert.match(frame, /\[figure: A map of the trail\]/);
  assert.equal(p.pre.children.length, 0);
  assert.equal(p.status.textContent, 'Focus links passed. The terminal frame passed.');
  assert.deepEqual(p.calls, []);
  p.click('Next focus');
  assert.equal(p.focused(), 'map');
  assert.deepEqual(p.calls, ['map']);
});

test('follows terminal focus with buttons and keys and releases Tab at the ends', () => {
  const p = mount();
  p.sync({ section });
  assert.equal(p.focused(), 'title');
  assert.match(p.summary.textContent, /1 of 3.*Trail guide/);
  assert.equal(p.key('Tab', { shiftKey: true }), false);
  assert.equal(p.key('ArrowUp'), true);
  p.click('Previous focus');
  assert.deepEqual(p.calls, []);
  p.click('Next focus');
  assert.equal(p.focused(), 'intro');
  assert.equal(p.key('ArrowDown', { ctrlKey: true }), false);
  assert.equal(p.key('Tab'), true);
  assert.equal(p.focused(), 'map');
  assert.equal(p.key('Tab'), false);
  assert.equal(p.focused(), 'map');
  assert.equal(p.key('Tab', { shiftKey: true }), true);
  assert.equal(p.key('ArrowUp'), true);
  assert.equal(p.key('ArrowDown'), true);
  p.click('Previous focus');
  assert.equal(p.focused(), 'title');
  assert.deepEqual(p.calls, ['intro', 'map', 'intro', 'title', 'intro', 'title']);
});

test('limits selections to attached direct blocks and accepts a synchronous section change', () => {
  const nested = { ...heading, id: 'nested' };
  const group = { type: 'group', id: 'group', blocks: [nested] };
  const active = { id: 'other-section', blocks: [group, figure] };
  const p = mount(() => p.sync({ section: active, selectedBlockId: 'nested' }));
  p.sync({ section });
  p.click('Next focus');
  assert.equal(p.focused(), 'group');
  assert.doesNotMatch(p.pre.textContent, /data-block-id="nested"/);
  active.blocks = [group];
  p.click('Next focus');
  assert.deepEqual(p.calls, ['intro']);
  p.sync({ section: active });
  p.sync({ section });
  const slot = p.button('Next focus');
  p.element.remove();
  assert.equal(p.key('ArrowDown'), false);
  slot.dispatchEvent(new Event('click'));
  p.root.append(p.element);
  slot.remove();
  slot.dispatchEvent(new Event('click'));
  assert.deepEqual(p.calls, ['intro']);
  assert.equal(p.focused(), 'title');
});

test('keeps the live audit mounted for empty, sparse, and invalid preview data', () => {
  const p = mount();
  assert.equal(p.status.getAttribute('aria-live'), 'polite');
  assert.match(p.status.textContent, /Select a section/);
  p.sync({ section: {} });
  assert.match(p.status.textContent, /no blocks/);
  const block = Object.freeze({ type: 'heading', id: 't'.repeat(70) });
  const sparse = Object.freeze({ blocks: Object.freeze([, null, block, undefined]) });
  const focusLinks = Object.freeze({ [block.id]: Object.freeze({ next: block.id, previous: null }) });
  p.sync(Object.freeze({ section: sparse, focusLinks }));
  assert.match(p.status.textContent, /focus flow needs review \(1 issue\)/);
  assert.match(p.status.textContent, /frame could not be drawn/);
  assert.equal(p.pre.textContent, '');
  p.columns('100');
  assert.equal(p.focused(), block.id);
  assert.match(p.status.textContent, /terminal frame passed/);
  assert.doesNotMatch(p.summary.textContent + p.pre.textContent + p.status.textContent, /undefined/);
  p.sync({ section: { blocks: [block, block] } });
  assert.match(p.status.textContent, /could not be previewed/);
  assert.equal(p.element.querySelector('p[role="status"]'), p.status);
  p.sync(null);
  assert.equal(p.pre.textContent, '');
  assert.equal(p.pre.tabIndex, -1);
  assert.equal(p.button('Next focus').hasAttribute('data-disabled'), true);
});

test('destroy is idempotent and leaves saved controls inert after reattachment', () => {
  const p = mount();
  p.sync({ section });
  p.destroy();
  p.destroy();
  assert.equal(p.element.isConnected, false);
  p.root.append(p.element);
  p.sync({ section });
  p.columns('120');
  p.click('Next focus');
  assert.equal(p.key('ArrowDown'), false);
  assert.deepEqual(p.calls, []);
  assert.equal(p.pre.textContent, '');
});
