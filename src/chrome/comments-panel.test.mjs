import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommentAnchor, reanchorComments } from '../ops/comment-anchors.js';
import { createCommentsPanel } from './comments-panel.js';

class Element extends EventTarget {
  attributes = new Map();
  /** @type {Element[]} */ children = [];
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
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  append(/** @type {Element[]} */ ...children) { this.children.push(...children); }
  replaceChildren(/** @type {Element[]} */ ...children) { this.children = children; }
  /** @returns {Element[]} */
  get descendants() { return this.children.flatMap((child) => [child, ...child.descendants]); }
  querySelector(tag) { return this.descendants.find((node) => node.localName === tag) ?? null; }
}

class Parser {
  parseFromString(markup, format) {
    assert.equal(format, 'text/html');
    const body = new Element('body');
    const stack = [body];
    for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
      const parent = stack.at(-1);
      if (token.startsWith('</')) {
        assert.equal(stack.pop().localName, token.slice(2, -1));
      } else if (token.startsWith('<')) {
        const [, tag, attrs] = /^<([\w-]+)([^>]*)>$/.exec(token);
        const node = new Element(tag);
        for (const [, key, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(key, value);
        parent.append(node);
        stack.push(node);
      } else {
        parent.textContent += token.trim();
      }
    }
    assert.deepEqual(stack, [body]);
    return { body: { firstElementChild: body.children[0] } };
  }
}

const doc = /** @type {Document} */ (/** @type {unknown} */ ({
  createElement: (tag) => new Element(tag),
  defaultView: { DOMParser: Parser },
  importNode: (node) => node,
}));

/** @param {Element} host */
function press(host) {
  assert.equal(host.localName, 'ui-button');
  assert.equal(host.children[0].dataset.slot, 'button');
  host.children[0].dispatchEvent(new Event('click'));
}

/** @param {Element} host @param {boolean} expected */
function assertDisabled(host, expected) {
  assert.equal(host.disabled, expected);
  assert.equal(host.children[0].hasAttribute('data-disabled'), expected);
}

function mount(options = {}) {
  const ui = createCommentsPanel(doc, options);
  const panel = /** @type {Element} */ (/** @type {unknown} */ (ui.panel));
  const slot = (name) => panel.descendants.find((node) => node.dataset.slot === `agility-comments-${name}`);
  const input = panel.querySelector('textarea');
  const control = panel.querySelector('ui-segmented-control');
  const list = slot('list');
  const row = (id) => list.children.find(({ dataset }) => dataset.commentId === id);
  const button = (root, label) => root.descendants.find((node) => node.getAttribute('aria-label') === label);
  return {
    ...ui, panel, input, control, list, row, button, addStatus: slot('add-status'), empty: slot('empty'),
    post: button(panel, 'Post comment'),
    ids: () => list.children.map(({ dataset }) => dataset.commentId),
    edit(value) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    },
    filter(value) {
      control.dispatchEvent(new CustomEvent('valuechange', { detail: { value } }));
    },
  };
}

const heading = Object.freeze({ id: 'heading', type: 'heading', heading: 'Trail notes' });
const nested = Object.freeze({ id: 'nested', type: 'paragraph', text: 'Path' });
const group = Object.freeze({ id: 'group', type: 'section', blocks: Object.freeze([nested]) });
const section = Object.freeze({ id: 'section', blocks: Object.freeze([heading, group]) });
const selectedIds = Object.freeze([heading.id]);

/** @param {string} id @param {Parameters<typeof createCommentAnchor>[0]} block
 * @param {{author?: string, body?: string, resolved?: boolean}} extra
 */
function comment(id, block = heading, extra = {}) {
  return Object.freeze({ id, author: 'Reviewer', body: 'Review this.', anchor: createCommentAnchor(block), ...extra });
}

test('builds the BarkUI controls and defaults to open comments', () => {
  const ui = mount();
  assert.equal(ui.control.getAttribute('aria-label'), 'Filter comments');
  assert.equal(ui.control.getAttribute('value'), 'open');
  assert.equal(ui.control.children[0].localName, 'ui-segmented-control-indicator');
  assert.deepEqual(ui.control.children.slice(1).map((item) => [item.localName, item.getAttribute('value'),
    item.textContent]), [
    ['ui-segmented-control-item', 'open', 'Open'],
    ['ui-segmented-control-item', 'resolved', 'Resolved'],
    ['ui-segmented-control-item', 'all', 'All'],
  ]);
  const field = ui.panel.querySelector('ui-field');
  assert.equal(field.querySelector('ui-field-label').textContent, 'Comment');
  assert.equal(field.querySelector('ui-textarea').children[0], ui.input);
  assert.equal(ui.input.getAttribute('data-slot'), 'textarea');
  assert.equal(ui.input.getAttribute('aria-label'), 'Comment');
  assert.equal(ui.empty.textContent, 'No open comments.');
  assertDisabled(ui.post, true);
});

test('requires one direct selection and gives read-only state precedence', () => {
  const calls = [];
  const ui = mount({ onAddComment: (request) => calls.push(request) });
  for (const ids of [[], ['missing'], [nested.id], [heading.id, group.id], [heading.id, 'missing']]) {
    ui.sync({ section, selectedIds: Object.freeze(ids) });
    assert.equal(ui.addStatus.textContent, 'Select a block to add a comment.');
    assert.equal(ui.input.disabled, true);
    assertDisabled(ui.post, true);
    press(ui.post);
  }
  ui.sync({ section: null, selectedIds });
  assert.equal(ui.addStatus.textContent, 'Select a block to add a comment.');
  for (const ids of [[], selectedIds]) {
    ui.sync({ section, selectedIds: ids, readOnly: true });
    assert.equal(ui.addStatus.textContent, 'Read-only. Comments cannot be added.');
    assert.equal(ui.input.disabled, true);
    ui.edit('Still locked');
    assertDisabled(ui.post, true);
    press(ui.post);
  }
  assert.deepEqual(calls, []);
});

test('posts one trimmed draft with its model anchor from frozen state', () => {
  const requests = [];
  const ui = mount({ onAddComment: (request) => requests.push(request) });
  const block = Object.freeze({ ...heading, binding: Object.freeze({ field: 'page.heading' }) });
  const state = Object.freeze({ section: Object.freeze({ blocks: Object.freeze([block]) }), selectedIds });
  ui.sync(state);
  assert.equal(ui.addStatus.hidden, true);
  assert.equal(ui.input.disabled, false);
  ui.edit(' \n\t ');
  assertDisabled(ui.post, true);
  press(ui.post);
  ui.edit('  Please check.\nKeep this line.  ');
  assertDisabled(ui.post, false);
  press(ui.post);
  press(ui.post);
  assert.deepEqual(requests, [{ blockId: heading.id, text: 'Please check.\nKeep this line.',
    anchor: { kind: 'block', blockId: heading.id, field: 'page.heading' } }]);
  assert.equal(ui.input.value, '');
  assertDisabled(ui.post, true);
});

test('keeps the draft until the selected block or section changes', () => {
  const ui = mount({ onAddComment() {} });
  ui.sync({ section, selectedIds });
  ui.edit('Check the heading');
  ui.sync({ section: structuredClone(section), selectedIds, filter: 'all', readOnly: true });
  assert.equal(ui.input.value, 'Check the heading');
  assertDisabled(ui.post, true);
  ui.sync({ section, selectedIds });
  assertDisabled(ui.post, false);
  ui.sync({ section, selectedIds: [group.id] });
  assert.equal(ui.input.value, '');
  assertDisabled(ui.post, true);
  ui.edit('Check the group');
  ui.sync({ section: { ...section, id: 'other-section' }, selectedIds: [group.id] });
  assert.equal(ui.input.value, '');
});

test('filters in source order and shows each empty state', () => {
  const ui = mount();
  const comments = Object.freeze([comment('first'), comment('second', heading, { resolved: true }), comment('third')]);
  ui.sync({ comments });
  assert.deepEqual(ui.ids(), ['first', 'third']);
  ui.filter('resolved');
  assert.equal(ui.control.getAttribute('value'), 'resolved');
  assert.deepEqual(ui.ids(), ['second']);
  ui.filter('constructor');
  ui.filter(null);
  assert.deepEqual(ui.ids(), ['second']);
  ui.sync({ comments: [comments[0]] });
  assert.equal(ui.empty.textContent, 'No resolved comments.');
  ui.sync({ comments, filter: 'all' });
  assert.equal(ui.control.value, 'all');
  assert.deepEqual(ui.ids(), ['first', 'second', 'third']);
  ui.sync({ filter: 'all' });
  assert.equal(ui.empty.textContent, 'No comments yet.');
  ui.filter('open');
  assert.equal(ui.empty.textContent, 'No open comments.');
});

test('shows plain text and links to attached direct blocks', () => {
  const picks = [];
  const ui = mount({ onSelectBlock: (id) => picks.push(id) });
  const label = `${'🌱'.repeat(39)} ahead`;
  const direct = { ...heading, label };
  const active = { ...section, blocks: [direct, group] };
  const byline = '<em>Reviewer</em>', body = '<em>Check this</em>';
  const range = createCommentAnchor(nested, { start: 0, end: 4 });
  assert.equal(range.kind, 'range');
  const orphan = { ...comment('orphan', direct), anchor: createCommentAnchor(direct, { start: 0, end: 5 }) };
  const lost = reanchorComments([orphan], active, { blocks: [{ ...direct, heading: 'Map' }, group] })[0];
  const multi = { ...range, spans: [...range.spans, { ...range.spans[0], blockId: direct.id }] };
  ui.sync({ section: active, readOnly: true, comments: [comment('direct', direct, { author: byline, body }),
    comment('nested', nested), comment('outside', { ...heading, id: 'outside' }), lost,
    { ...comment('range'), anchor: multi }, { ...comment('body'), body: undefined, text: 'Check the text.' }] });
  assert.deepEqual(ui.row('direct').children.slice(0, 3).map((child) => child.textContent), [byline, body, 'Attached']);
  assert.equal(ui.row('body').children[1].textContent, 'Check the text.');
  assert.equal(ui.row('orphan').children[2].textContent, 'Orphaned');
  for (const id of ['nested', 'outside', 'orphan']) {
    assert.deepEqual(ui.row(id).children.filter((child) => child.localName === 'ui-button')
      .map((child) => child.getAttribute('aria-label')), ['Resolve']);
  }
  const selectLabel = `Select ${'🌱'.repeat(39)}…`;
  press(ui.button(ui.row('direct'), selectLabel));
  press(ui.button(ui.row('range'), selectLabel));
  assert.deepEqual(picks, [direct.id, direct.id]);
});

test('requests resolve and reopen and disables both in read-only mode', () => {
  const calls = [];
  const ui = mount({ onToggleResolve: (...args) => calls.push(args) });
  const comments = Object.freeze([comment('first'), comment('second', heading, { resolved: true })]);
  ui.sync({ section, comments, filter: 'all' });
  press(ui.button(ui.row('first'), 'Resolve'));
  press(ui.button(ui.row('second'), 'Reopen'));
  assert.deepEqual(calls, [['first', true], ['second', false]]);
  ui.sync({ section, comments, readOnly: true });
  for (const [id, label] of [['first', 'Resolve'], ['second', 'Reopen']]) {
    const action = ui.button(ui.row(id), label);
    assertDisabled(action, true);
    assert.match(action.title, /Read-only/);
    press(action);
  }
  assert.deepEqual(calls, [['first', true], ['second', false]]);
});

test('disables actions with missing callbacks', () => {
  const ui = mount();
  ui.sync({ section, selectedIds, comments: [comment('first')] });
  assert.equal(ui.addStatus.textContent, 'Adding comments is unavailable.');
  assertDisabled(ui.post, true);
  press(ui.post);
  assert.equal(ui.button(ui.row('first'), 'Select Trail notes'), undefined);
  const resolve = ui.button(ui.row('first'), 'Resolve');
  assertDisabled(resolve, true);
  assert.match(resolve.title, /unavailable/);
  press(resolve);
});
