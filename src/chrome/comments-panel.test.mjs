import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createCommentAnchor } from '../ops/comment-anchors.js';
import { createCommentsPanel } from './comments-panel.js';

class Element extends EventTarget {
  attributes = new Map();
  /** @type {Element[]} */ children = [];
  /** @type {Element | null} */ parentNode = null;
  dataset = {};
  textContent = '';
  hidden = false;
  title = '';
  value = '';

  constructor(localName) {
    super();
    this.localName = localName;
  }

  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(value) { this.toggleAttribute('disabled', value); }
  get isConnected() { return this.localName === 'body' || Boolean(this.parentNode?.isConnected); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  append(/** @type {Element[]} */ ...children) {
    for (const child of children) {
      const parent = child.parentNode;
      parent?.children.splice(parent.children.indexOf(child), 1);
      child.parentNode = this;
      this.children.push(child);
    }
  }
  replaceChildren(/** @type {Element[]} */ ...children) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...children);
  }
  /** @returns {Element[]} */
  get descendants() { return this.children.flatMap((child) => [child, ...child.descendants]); }
  contains(node) { return node === this || this.descendants.includes(node); }
  querySelector(tag) { return this.descendants.find((node) => node.localName === tag) ?? null; }
}

class Parser {
  parseFromString(markup) {
    const stack = [new Element('body')];
    for (const [, close, tag, attrs, content] of markup.matchAll(/<(\/?)([\w-]+)([^>]*)>([^<]*)/g)) {
      if (close) {
        equal(stack.pop().localName, tag);
        continue;
      }
      const node = new Element(tag);
      for (const [, key, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(key, value);
      node.textContent = content.trim();
      stack.at(-1).append(node);
      stack.push(node);
    }
    return { body: { firstElementChild: stack[0].children[0] } };
  }
}

const doc = /** @type {Document} */ (/** @type {unknown} */ ({
  createElement: (tag) => new Element(tag), defaultView: { DOMParser: Parser }, importNode: (node) => node,
}));

function press(host) { host.children[0].dispatchEvent(new Event('click')); }

function namedButton(row, name, title = name) {
  const host = row.children.find((node) => node.getAttribute('aria-label') === name);
  equal(host.children[0].getAttribute('aria-label'), name);
  assertTitle(host, title);
  return host;
}

function assertTitle(host, title) {
  deepEqual([host.title, host.children[0].title], [title, title]);
}

function assertDisabled(host, disabled = true) {
  deepEqual([host.disabled, host.children[0].hasAttribute('data-disabled')], [disabled, disabled]);
}

function mount(options = {}) {
  const ui = createCommentsPanel(doc, options);
  const panel = /** @type {Element} */ (/** @type {unknown} */ (ui.panel));
  new Element('body').append(panel);
  const [control, list, empty, field, post] = panel.children;
  const input = field.querySelector('textarea');
  const row = (id) => list.children.find(({ dataset }) => dataset.commentId === id);
  return {
    ...ui, panel, input, control, list, row, empty, field, post,
    addStatus: field.querySelector('ui-field-description'),
    ids: () => list.children.map(({ dataset }) => dataset.commentId),
    labels: () => control.children.slice(1).map((item) => item.textContent),
    edit(value) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    },
    filter(value) {
      control.dispatchEvent(new CustomEvent('valuechange', { detail: { value } }));
    },
    keydown(keys = {}) {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Enter', ...keys });
      return !input.dispatchEvent(event);
    },
  };
}

const heading = { id: 'heading', type: 'heading', heading: 'Trail notes' };
const nested = { id: 'nested', type: 'paragraph', text: 'Path' };
const group = { id: 'group', type: 'section', blocks: [nested] };
const section = { id: 'section', blocks: [heading, group] };
const selectedIds = [heading.id];

/** @param {Parameters<typeof createCommentAnchor>[0]} block */
function comment(id, block = heading) {
  return { id, author: 'Reviewer', anchor: createCommentAnchor(block) };
}
const resolved = { ...comment('second'), resolved: true, author: '' };

test('builds the composer and defaults to Open', () => {
  const ui = mount();
  equal(ui.control.getAttribute('value'), 'open');
  deepEqual(ui.labels(), ['Open (0)', 'Resolved (0)', 'All (0)']);
  equal(ui.addStatus.parentNode, ui.field);
  equal(ui.addStatus.getAttribute('data-slot'), 'field-description');
  equal(ui.input.getAttribute('aria-describedby'), ui.addStatus.getAttribute('id'));
  equal(ui.input.getAttribute('placeholder'), 'Write a comment…');
  ui.sync({ section, selectedIds, comments: [comment('first')] });
  equal(ui.addStatus.textContent, 'Adding comments is unavailable.');
  assertDisabled(ui.row('first').querySelector('ui-button'));
  assertDisabled(ui.post);
});

test('requires one editable direct selection', () => {
  const calls = [];
  const ui = mount({ onAddComment: (request) => calls.push(request) });
  for (const ids of [[], ['missing'], [nested.id], [heading.id, group.id]]) {
    ui.sync({ section, selectedIds: ids });
    equal(ui.addStatus.textContent, `Select a ${ids.length > 1 ? 'single ' : ''}block to add a comment.`);
    equal(ui.input.disabled, true);
    assertDisabled(ui.post);
  }
  ui.sync({ section, selectedIds: [heading.id, group.id], readOnly: true });
  equal(ui.addStatus.textContent, 'This document is read-only. Comments cannot be added.');
  equal(ui.input.disabled, true);
  ui.edit('Locked');
  assertDisabled(ui.post);
  press(ui.post);
  ui.keydown({ ctrlKey: true });
  deepEqual(calls, []);
});

test('posts a trimmed draft with its model anchor by button or keyboard', () => {
  const requests = [];
  const ui = mount({ onAddComment: (request) => requests.push(request) });
  const block = Object.freeze({ ...heading, binding: { field: 'page.heading' } });
  ui.sync(Object.freeze({ section: { blocks: [block] }, selectedIds }));
  equal(ui.addStatus.textContent, 'Commenting on “Trail notes”');
  ui.edit(' \n\t ');
  assertDisabled(ui.post);
  assertTitle(ui.post, 'Write a comment before posting.');
  ui.keydown({ metaKey: true });
  const text = 'Please check.\nKeep this line.';
  for (const key of [null, 'metaKey', 'ctrlKey']) {
    ui.edit(`  ${text}  `);
    assertTitle(ui.post, 'Post comment (⌘↩ / Ctrl+Enter)');
    equal(ui.keydown(), false);
    equal(ui.keydown({ metaKey: true, isComposing: true }), false);
    if (key) equal(ui.keydown({ [key]: true }), true);
    else press(ui.post);
    equal(ui.input.value, '');
    assertDisabled(ui.post);
  }
  const anchor = { kind: 'block', blockId: heading.id, field: 'page.heading' };
  deepEqual(requests, Array(3).fill({ blockId: heading.id, text, anchor }));
});

test('resets drafts on block or section changes, including ID-less sections', () => {
  const ui = mount({ onAddComment() {} });
  ui.sync({ section, selectedIds });
  ui.edit('Heading draft');
  ui.sync({ section: structuredClone(section), selectedIds, filter: 'all' });
  equal(ui.input.value, 'Heading draft');
  ui.sync({ section, selectedIds: [group.id] });
  equal(ui.input.value, '');
  for (const [before, after] of [
    [section, { ...section, id: 'other' }],
    [{ blocks: section.blocks }, { blocks: section.blocks }],
  ]) {
    const state = { section: before, selectedIds };
    ui.sync(state);
    ui.edit('Draft');
    ui.sync(state);
    equal(ui.input.value, 'Draft');
    ui.sync({ ...state, section: after });
    equal(ui.input.value, '');
  }
});

test('filters in source order and shows each empty state', () => {
  const ui = mount();
  const comments = [comment('first'), resolved, comment('third')];
  for (const [filter, label, ids, empty] of [
    ['open', 'Open comments', ['first', 'third'], 'No open comments.'],
    ['resolved', 'Resolved comments', ['second'], 'No resolved comments.'],
    ['all', 'All comments', ['first', 'second', 'third'], 'No comments yet.'],
  ]) {
    ui.sync({ comments });
    ui.filter(filter);
    ui.filter('constructor');
    deepEqual(ui.labels(), ['Open (2)', 'Resolved (1)', 'All (3)']);
    equal(ui.list.getAttribute('aria-label'), label);
    deepEqual(ui.ids(), ids);
    ui.sync({});
    equal(ui.empty.textContent, empty);
  }
});

test('shows plain text and links to attached direct blocks', () => {
  const picks = [];
  const ui = mount({ onSelectBlock: (id) => picks.push(id) });
  const prefix = '🌱'.repeat(38);
  const block = { ...heading, label: `${prefix}\n  ahead` };
  const figure = { id: 'fig_01', type: 'figure' };
  const byline = '<em>Reviewer</em>', body = '<em>Check this</em>';
  const range = createCommentAnchor(nested, { start: 0, end: 4 });
  equal(range.kind, 'range');
  const spans = [...range.spans, { ...range.spans[0], blockId: block.id }];
  ui.sync({ section: { blocks: [block, group, figure] }, readOnly: true, comments: [
    { id: 'range', author: byline, text: body, anchor: { ...range, spans } }, comment('figure', figure),
    comment('nested', nested), { ...comment('orphan'), orphaned: 'block-missing' },
  ] });
  const [author, content, status] = ui.row('range').children;
  deepEqual([author.textContent, content.textContent, status.hidden], [byline, body, true]);
  equal(ui.row('orphan').children[2].textContent, 'Original block was removed.');
  for (const id of ['nested', 'orphan']) equal(ui.row(id).children.length, 4);
  const select = namedButton(ui.row('range'), `Select block “${prefix}…”`, `Select block “${prefix} ahead”`);
  equal(select.children[0].textContent, 'Select block');
  press(select);
  press(namedButton(ui.row('figure'), 'Select block'));
  deepEqual(picks, [block.id, figure.id]);
});

test('keeps row actions in their live panel', () => {
  const calls = [];
  const record = (...args) => calls.push(args);
  const { panel, list, row, sync, filter, destroy } = mount({ onToggleResolve: record, onSelectBlock: record });
  const buttons = () => list.descendants.filter(({ localName }) => localName === 'ui-button');
  const state = { section, comments: [comment('first'), resolved] };
  sync(state);
  filter('all');
  const rows = [...list.children], retained = buttons();
  const body = panel.parentNode, wrapper = new Element('li'), inner = mount();
  list.append(wrapper);
  wrapper.append(inner.panel);
  for (const parent of [inner.list, body, list]) {
    parent.append(...rows);
    if (parent === list) body.replaceChildren();
    retained.forEach(press);
    deepEqual(calls, []);
  }
  body.append(panel);
  equal(row('second').children[2].textContent, 'Resolved');
  for (const readOnly of [false, true]) {
    if (readOnly) sync({ ...state, readOnly });
    for (const [id, verb, author] of [['first', 'Resolve', 'Reviewer'], ['second', 'Reopen', 'Unknown author']]) {
      const title = readOnly ? 'This document is read-only. Comments cannot be changed.' : `${verb} this comment`;
      const action = namedButton(row(id), `${verb} comment by ${author}`, title);
      assertDisabled(action, readOnly);
      press(action);
      if (!readOnly) press(row(id).children.at(-1));
    }
  }
  deepEqual(calls.splice(0), [['first', true], [heading.id], ['second', false], [heading.id]]);
  for (const host of retained) {
    equal(host.children[0].isConnected, false);
    assertDisabled(host);
    host.disabled = false;
    host.children[0].toggleAttribute('data-disabled', false);
  }
  sync(state);
  const current = buttons();
  list.append(...rows);
  retained.forEach(press);
  destroy();
  for (const host of current) {
    assertDisabled(host);
    press(host);
  }
  deepEqual(calls, []);
});
