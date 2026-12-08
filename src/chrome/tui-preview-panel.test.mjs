import { deepEqual, doesNotMatch, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createTuiPreviewPanel } from './tui-preview-panel.js';

class MockElement extends EventTarget {
  attrs = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement | null} */ parentNode = null;
  dataset = {};
  textContent = '';
  tabIndex = -1;
  hidden = false;
  title = '';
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
  get isConnected() { return this.tagName === 'document' || Boolean(this.parentNode?.isConnected); }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parentNode = this;
      this.children.push(node);
    }
  }

  remove() {
    const parent = this.parentNode;
    if (parent) parent.children.splice(parent.children.indexOf(this), 1);
    this.parentNode = null;
  }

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
    equal(type, 'text/html');
    const body = new MockElement('body');
    const stack = [body];
    for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
      const parent = stack.at(-1);
      if (token.startsWith('</')) equal(stack.pop().tagName, token.slice(2, -1));
      else if (token.startsWith('<')) {
        const [, tag, attrs] = /^<([\w-]+)([^>]*)>$/.exec(token);
        const node = new MockElement(tag);
        for (const [, key, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(key, value);
        parent.append(node);
        stack.push(node);
      } else parent.textContent += token;
    }
    equal(stack.length, 1);
    return { body };
  }
}

function mount(onSelect, doc = {
  root: new MockElement('document'),
  defaultView: { DOMParser: MockParser },
  importNode(node, deep) {
    equal(deep, true);
    node.remove();
    return node;
  },
  createElement: (tag) => new MockElement(tag),
}) {
  const calls = [];
  const panel = createTuiPreviewPanel(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
    onSelectBlock(id) {
      calls.push(id);
      onSelect?.(id);
    },
  });
  const element = /** @type {MockElement} */ (/** @type {unknown} */ (panel.element));
  doc.root.append(element);
  const pre = element.querySelector('pre');
  const width = element.querySelector('ui-segmented-control');
  const button = (name) => element.querySelector(`ui-button[aria-label="${name}"]`).firstElementChild;
  return {
    ...panel, doc, element, root: doc.root, pre, width, calls, button,
    actions: element.querySelector('[data-slot="agility-tui-focus-actions"]'),
    hint: element.querySelector('p[data-slot="agility-tui-hint"]'),
    disabled: (name) => button(name).hasAttribute('data-disabled'),
    status: element.querySelector('p[role="status"]'),
    summary: element.querySelector('[data-slot="agility-tui-focus"]'),
    click: (name) => button(name).dispatchEvent(new Event('click')),
    columns: (value) => width.dispatchEvent(new CustomEvent('valuechange', { detail: { value } })),
    key(key, modifiers = {}) {
      const event = new Event('keydown', { cancelable: true });
      return !pre.dispatchEvent(Object.assign(event, { key, ...modifiers }));
    },
    focused: () => pre.textContent.match(/data-block-id="([^"]+)"[^\n]*\n│ \[focus\]/u)?.[1],
  };
}

const heading = Object.freeze({ type: 'heading', id: 'title', heading: 'Trail guide', level: 1 });
const paragraph = Object.freeze({ type: 'paragraph', id: 'intro', text: '<img src=x> is literal text.',
  binding: Object.freeze({ field: 'intro' }) });
const figure = Object.freeze({ type: 'figure', id: 'map', content: Object.freeze({ alt: 'A map of the trail' }) });
const section = Object.freeze({ id: 'guide', blocks: Object.freeze([heading, paragraph, figure]) });
const prev = 'Previous block';
const next = 'Next block';

test('labels the preview and its controls', () => {
  const p = mount();
  equal(p.element.getAttribute('aria-label'), 'Terminal preview');
  const field = p.element.querySelector('ui-field[data-slot="field"]');
  equal(p.width.parentNode, field);
  equal(p.width.getAttribute('aria-label'), 'Terminal width');
  equal(field.querySelector('ui-field-label[data-slot="field-label"]').textContent, 'Terminal width');
  equal(field.querySelector('ui-field-description[data-slot="field-description"]').textContent,
    'Characters per line in the preview.');
  equal(p.pre.getAttribute('role'), 'region');
  equal(p.pre.getAttribute('aria-label'), 'Rendered terminal preview');
  const other = mount(undefined, p.doc);
  const [id, otherId] = [p, other].map(({ pre }) => pre.getAttribute('aria-describedby'));
  ok(id && otherId);
  notEqual(id, otherId);
  equal(p.root.querySelector(`[id="${id}"]`), p.hint);
  equal(p.root.querySelector(`[id="${otherId}"]`), other.hint);
  equal(p.hint.textContent, 'Use Tab or arrow keys in the preview to step through blocks.');
  equal(p.actions.getAttribute('role'), 'group');
  equal(p.actions.getAttribute('aria-label'), 'Preview block navigation');
  equal(p.button(prev).title, 'Previous block (Shift+Tab or Up arrow)');
  equal(p.button(next).title, 'Next block (Tab or Down arrow)');
});

test('renders text at the selected width and navigates in read-only mode', () => {
  const p = mount();
  p.sync(Object.freeze({ section, selectedBlockId: 'intro', readOnly: true }));
  equal(p.width.getAttribute('value'), '80');
  const options = p.width.querySelectorAll('ui-segmented-control-item');
  deepEqual(options.map((item) => item.getAttribute('value')), ['80', '100', '120']);
  equal(p.width.hasAttribute('disabled'), false);
  equal(p.disabled(next), false);
  equal(p.pre.tabIndex, 0);
  for (const width of ['80', '100', '120']) {
    p.columns(width);
    ok(p.pre.textContent.split('\n').every((line) => line.length === Number(width)));
    equal(p.focused(), 'intro');
  }
  const frame = p.pre.textContent;
  p.columns('90');
  equal(p.pre.textContent, frame);
  match(frame, /<img src=x> is literal text\./);
  match(frame, /\[field:intro\]/);
  match(frame, /\[figure: A map of the trail\]/);
  equal(p.pre.children.length, 0);
  equal(p.status.textContent, 'Keyboard order looks good. Terminal layout looks good.');
  deepEqual(p.calls, []);
  p.click(next);
  equal(p.focused(), 'map');
  deepEqual(p.calls, ['map']);
});

test('navigates by button and key and releases Tab at the ends', () => {
  const p = mount();
  p.sync({ section });
  equal(p.focused(), 'title');
  equal(p.summary.getAttribute('aria-atomic'), 'true');
  equal(p.summary.textContent, 'Focused: Trail guide (1 of 3)');
  deepEqual([p.disabled(prev), p.disabled(next)], [true, false]);
  equal(p.key('Tab', { shiftKey: true }), false);
  equal(p.key('ArrowUp'), true);
  p.click(prev);
  deepEqual(p.calls, []);
  p.click(next);
  equal(p.focused(), 'intro');
  equal(p.disabled(prev), false);
  equal(p.key('ArrowDown', { ctrlKey: true }), false);
  equal(p.key('Tab'), true);
  equal(p.focused(), 'map');
  equal(p.disabled(next), true);
  p.click(next);
  equal(p.key('Tab'), false);
  equal(p.focused(), 'map');
  equal(p.key('Tab', { shiftKey: true }), true);
  equal(p.key('ArrowUp'), true);
  equal(p.key('ArrowDown'), true);
  p.click(prev);
  equal(p.focused(), 'title');
  deepEqual(p.calls, ['intro', 'map', 'intro', 'title', 'intro', 'title']);
});

test('limits navigation to direct blocks and owned controls', () => {
  const group = { type: 'group', id: 'group', blocks: [{ ...heading, id: 'nested' }] };
  const active = { id: 'other-section', blocks: [group, figure] };
  const p = mount(() => p.sync({ section: active, selectedBlockId: 'nested' }));
  p.sync({ section });
  p.click(next);
  equal(p.focused(), 'group');
  doesNotMatch(p.pre.textContent, /data-block-id="nested"/);
  active.blocks = [group];
  p.click(next);
  deepEqual(p.calls, ['intro']);
  p.sync({ section: active });
  p.sync({ section });
  const slot = p.button(next);
  const host = slot.parentNode;
  const press = () => slot.dispatchEvent(new Event('click'));
  equal(slot.hasAttribute('data-disabled'), false);
  p.element.remove();
  equal(p.key('ArrowDown'), false);
  press();
  p.root.append(p.element);
  slot.remove();
  press();
  host.append(slot);
  const inner = mount(undefined, p.doc);
  inner.sync({ section });
  const frame = p.pre.textContent;
  const setWidth = () => p.columns('100');
  /** @type {[MockElement, MockElement, (() => unknown)?][]} */
  const moves = [
    [p.element, slot], [host, slot], [p.element, host], [p.actions, host], [p.element, p.actions],
    [p.element, p.pre, () => equal(p.key('ArrowDown'), false)],
    [p.element, p.width, setWidth], [p.element, p.width.parentNode, setWidth],
  ];
  for (const [container, control, activate = press] of moves) {
    const parent = control.parentNode;
    container.append(inner.element);
    inner.actions.append(control);
    activate();
    parent.append(control);
  }
  deepEqual(p.calls, ['intro']);
  deepEqual(inner.calls, []);
  equal(p.focused(), 'title');
  equal(p.pre.textContent, frame);
  press();
  deepEqual(p.calls, ['intro', 'intro']);
});

test('reports empty and invalid previews and renders sparse data', () => {
  const p = mount();
  equal(p.status.getAttribute('aria-live'), 'polite');
  match(p.status.textContent, /Select a section/);
  deepEqual([p.pre.hidden, p.summary.hidden], [true, true]);
  p.sync({ section: {} });
  match(p.status.textContent, /no blocks/);
  p.sync({ section });
  const block = Object.freeze({ type: 'heading', id: 't'.repeat(70) });
  const sparse = Object.freeze({ blocks: Object.freeze([, null, block, undefined]) });
  const focusLinks = Object.freeze({ [block.id]: Object.freeze({ next: block.id, previous: null }) });
  p.sync(Object.freeze({ section: sparse, focusLinks }));
  equal(p.status.textContent, 'Keyboard order needs review (1 issue). Could not render the terminal preview.');
  deepEqual([p.pre.hidden, p.pre.tabIndex], [true, -1]);
  equal(p.summary.hidden, false);
  deepEqual([p.disabled(prev), p.disabled(next)], [true, true]);
  equal(p.pre.textContent, '');
  p.columns('100');
  deepEqual([p.focused(), p.pre.hidden, p.pre.tabIndex], [block.id, false, 0]);
  match(p.status.textContent, /Terminal layout looks good\./);
  doesNotMatch(p.summary.textContent + p.pre.textContent + p.status.textContent, /undefined/);
  p.sync({ section: { blocks: [block, block] } });
  equal(p.status.textContent, 'Could not build a terminal preview for this section.');
  equal(p.element.querySelector('p[role="status"]'), p.status);
  p.sync(null);
  deepEqual([p.pre.textContent, p.pre.hidden, p.pre.tabIndex], ['', true, -1]);
  deepEqual([p.summary.textContent, p.summary.hidden, p.disabled(next)], ['', true, true]);
});

test('destroy detaches before clearing and leaves reattached controls inert', (t) => {
  const p = mount();
  p.sync({ section });
  const remove = t.mock.method(p.element, 'remove', () => {
    equal(p.summary.textContent, 'Focused: Trail guide (1 of 3)');
    equal(p.status.textContent, 'Keyboard order looks good. Terminal layout looks good.');
    MockElement.prototype.remove.call(p.element);
  });
  p.destroy();
  p.destroy();
  equal(remove.mock.callCount(), 1);
  remove.mock.restore();
  equal(p.element.isConnected, false);
  deepEqual([p.summary.textContent, p.status.textContent], ['', '']);
  p.root.append(p.element);
  p.sync({ section });
  p.columns('120');
  p.click(next);
  equal(p.key('ArrowDown'), false);
  deepEqual(p.calls, []);
  equal(p.pre.textContent, '');
});
