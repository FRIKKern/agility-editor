import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createCommentAnchor } from '../ops/comment-anchors.js';
import { createCommentsPanel } from './comments-panel.js';

class Element extends EventTarget {
  attributes = new Map();
  /** @type {Element[]} */ children = [];
  /** @type {Element | null} */ parent = null;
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
  get isConnected() { return this.localName === 'body' || Boolean(this.parent?.isConnected); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  append(/** @type {Element[]} */ ...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(/** @type {Element[]} */ ...children) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...children);
  }
  /** @returns {Element[]} */
  get descendants() { return this.children.flatMap((child) => [child, ...child.descendants]); }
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
  createElement: (tag) => new Element(tag),
  defaultView: { DOMParser: Parser },
  importNode: (node) => node,
}));

function press(host) { host.children[0].dispatchEvent(new Event('click')); }

function assertTitle(host, title) {
  deepEqual([host.title, host.children[0].title], [title, title]);
}

function assertDisabled(host, expected) {
  equal(host.disabled, expected);
  equal(host.children[0].hasAttribute('data-disabled'), expected);
}

function mount(options = {}) {
  const ui = createCommentsPanel(doc, options);
  const panel = /** @type {Element} */ (/** @type {unknown} */ (ui.panel));
  new Element('body').append(panel);
  const slot = (name) => panel.descendants.find((node) => node.dataset.slot === `agility-comments-${name}`);
  const input = panel.querySelector('textarea');
  const control = panel.querySelector('ui-segmented-control');
  const list = slot('list');
  const row = (id) => list.children.find(({ dataset }) => dataset.commentId === id);
  const button = (root, label) => root.descendants.find((node) => node.getAttribute('aria-label') === label);
  return {
    ...ui, panel, input, control, list, row, button, empty: slot('empty'),
    addStatus: panel.querySelector('ui-field-description'),
    post: button(panel, 'Post comment'),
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

test('builds the composer and defaults to open comments', () => {
  const ui = mount();
  equal(ui.control.getAttribute('value'), 'open');
  deepEqual(ui.labels(), ['Open (0)', 'Resolved (0)', 'All (0)']);
  const field = ui.panel.querySelector('ui-field');
  equal(ui.addStatus.parent, field);
  equal(ui.addStatus.getAttribute('data-slot'), 'field-description');
  equal(ui.input.getAttribute('aria-describedby'), ui.addStatus.getAttribute('id'));
  equal(ui.input.getAttribute('placeholder'), 'Write a comment…');
  ui.sync({ section, selectedIds, comments: [comment('first')] });
  equal(ui.addStatus.textContent, 'Adding comments is unavailable.');
  assertDisabled(ui.row('first').querySelector('ui-button'), true);
  assertDisabled(ui.post, true);
});

test('requires one editable direct selection', () => {
  const calls = [];
  const ui = mount({ onAddComment: (request) => calls.push(request) });
  for (const ids of [[], ['missing'], [nested.id], [heading.id, group.id]]) {
    ui.sync({ section, selectedIds: ids });
    equal(ui.addStatus.textContent, `Select a ${ids.length > 1 ? 'single ' : ''}block to add a comment.`);
    equal(ui.input.disabled, true);
    assertDisabled(ui.post, true);
  }
  ui.sync({ section, selectedIds: [heading.id, group.id], readOnly: true });
  equal(ui.addStatus.textContent, 'This document is read-only. Comments cannot be added.');
  equal(ui.input.disabled, true);
  ui.edit('Locked');
  assertDisabled(ui.post, true);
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
  assertDisabled(ui.post, true);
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
    assertDisabled(ui.post, true);
  }
  const anchor = { kind: 'block', blockId: heading.id, field: 'page.heading' };
  deepEqual(requests, Array(3).fill({ blockId: heading.id, text, anchor }));
});

test('keeps the draft until the selected block or section changes', () => {
  const ui = mount({ onAddComment() {} });
  ui.sync({ section, selectedIds });
  ui.edit('Heading draft');
  ui.sync({ section: structuredClone(section), selectedIds, filter: 'all' });
  equal(ui.input.value, 'Heading draft');
  ui.sync({ section, selectedIds: [group.id] });
  equal(ui.input.value, '');
  ui.edit('Group draft');
  ui.sync({ section: { ...section, id: 'other-section' }, selectedIds: [group.id] });
  equal(ui.input.value, '');
});

test('resets the draft across ID-less sections with the same block ID', () => {
  const ui = mount({ onAddComment() {} });
  const first = { blocks: [{ ...heading, id: 'shared' }] };
  const state = { section: first, selectedIds: ['shared'] };
  ui.sync(state);
  ui.edit('Draft');
  ui.sync(state);
  equal(ui.input.value, 'Draft');
  ui.sync({ ...state, section: structuredClone(first) });
  equal(ui.input.value, '');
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
  const select = ui.button(ui.row('range'), `Select block “${prefix}…”`);
  equal(select.children[0].textContent, 'Select block');
  assertTitle(select, `Select block “${prefix} ahead”`);
  press(select);
  const selectFigure = ui.button(ui.row('figure'), 'Select block');
  assertTitle(selectFigure, 'Select block');
  press(selectFigure);
  deepEqual(picks, [block.id, figure.id]);
});

test('rejects retained row slots after switching sections or destroying the panel', () => {
  const calls = [];
  const record = (...args) => calls.push(args);
  const ui = mount({ onToggleResolve: record, onSelectBlock: record });
  const comments = [comment('first'), resolved];
  const buttons = () => ui.list.descendants.filter((node) => node.localName === 'ui-button');
  const state = { section, comments, filter: /** @type {const} */ ('all') };
  ui.sync(state);
  const oldRows = [...ui.list.children];
  const retained = buttons();
  const lockCopy = 'This document is read-only. Comments cannot be changed.';
  for (const readOnly of [false, true]) {
    if (readOnly) ui.sync({ ...state, section: { ...section, id: 'other' }, readOnly });
    equal(ui.row('second').children[2].textContent, 'Resolved');
    for (const [id, verb, author] of [['first', 'Resolve', 'Reviewer'], ['second', 'Reopen', 'Unknown author']]) {
      const action = ui.button(ui.row(id), `${verb} comment by ${author}`);
      assertDisabled(action, readOnly);
      assertTitle(action, readOnly ? lockCopy : `${verb} this comment`);
      press(action);
    }
  }
  deepEqual(calls, [['first', true], ['second', false]]);
  for (const host of retained) {
    equal(host.children[0].isConnected, false);
    assertDisabled(host, true);
    press(host);
  }
  ui.sync(state);
  const current = buttons();
  ui.list.append(...oldRows);
  for (const host of retained) {
    host.disabled = false;
    host.children[0].toggleAttribute('data-disabled', false);
    press(host);
  }
  ui.destroy();
  for (const host of current) {
    assertDisabled(host, true);
    press(host);
  }
  equal(calls.length, 2);
});
