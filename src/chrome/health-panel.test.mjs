import assert from 'node:assert/strict';
import test from 'node:test';
import { createHealthPanel } from './health-panel.js';

class TestNode extends EventTarget {
  /** @type {TestNode[]} */ children = [];
  attributes = new Map();
  dataset = {};
  hidden = false;
  text = '';

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this.text = value; this.children = []; }
  get visibleText() {
    return this.hidden ? '' : this.text + this.children.map((child) => child.visibleText).join('');
  }

  setAttribute(key, value) { this.attributes.set(key, value); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attributes.delete(key);
  }

  /** @param {...TestNode} children */
  append(...children) { this.children.push(...children); }
  /** @param {...TestNode} children */
  replaceChildren(...children) { this.children = children; this.text = ''; }

  /** @returns {TestNode[]} */
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
}

const document = /** @type {Document} */ (/** @type {unknown} */ ({ createElement: (tag) => new TestNode(tag) }));

function mount(canSelect = true) {
  const selected = [];
  const result = createHealthPanel(document, canSelect ? { onSelectBlock: (id) => selected.push(id) } : {});
  const panel = /** @type {TestNode} */ (/** @type {unknown} */ (result.panel));
  const [summary, accessibility, links] = panel.children;
  return { panel, sync: result.sync, summary, accessibility, links, selected };
}

/** @param {TestNode} section */
const rows = (section) => section.children[2].children;

/** @param {TestNode} section */
const messages = (section) => rows(section).map((row) => row.children[0].textContent);

/** @param {TestNode} section */
const buttons = (section) => section.descendants().filter((node) => node.tagName === 'ui-button');

/** @param {TestNode} section */
const names = (section) => buttons(section).map((node) => node.getAttribute('aria-label'));

/** @param {TestNode} button */
function press(button) {
  assert.equal(button.hasAttribute('disabled'), false);
  assert.equal(button.children[0].dataset.slot, 'button');
  assert.equal(button.children[0].hasAttribute('data-disabled'), false);
  assert.equal(button.children[0].textContent, button.getAttribute('aria-label'));
  button.children[0].dispatchEvent(new Event('click'));
}

test('starts unloaded and returns to that state after clearing the page', () => {
  const view = mount();
  assert.equal(view.panel.dataset.slot, 'agility-health-panel');
  assert.equal(view.panel.getAttribute('aria-label'), 'Page health');
  assert.equal(view.summary.getAttribute('aria-live'), 'polite');
  assert.equal(view.panel.visibleText, 'No page loaded.');

  view.sync({ section: { blocks: [{ id: 'photo', type: 'figure' }] } });
  assert.deepEqual(names(view.accessibility), ['Select Image']);
  for (const state of [null, {}, { doc: {}, section: null, tree: { blocks: null } }]) {
    view.sync(state);
    assert.equal(view.panel.visibleText, 'No page loaded.');
    assert.deepEqual(buttons(view.panel), []);
  }
});

test('reports whole-page counts and clean findings across sections', () => {
  const view = mount();
  const section = { id: 'intro', blocks: [
    { id: 'intro-copy', type: 'paragraph', text: 'word '.repeat(200) },
    { id: 'jump', type: 'action', label: 'Details', href: '#details' },
  ] };
  view.sync({ doc: { sections: [section, { id: 'details', blocks: [] }] }, section });

  assert.equal(view.summary.textContent, '201 words · 2 min read · 2 blocks');
  assert.equal(view.accessibility.getAttribute('aria-label'), 'Accessibility');
  assert.equal(view.links.getAttribute('aria-label'), 'Links');
  assert.equal(view.accessibility.visibleText, 'AccessibilityNo accessibility issues found.');
  assert.equal(view.links.visibleText, 'LinksNo link issues found.');
  assert.deepEqual(buttons(view.panel), []);
});

test('audits the surface tree and uses the authored section for labels and the summary', () => {
  const view = mount();
  const section = { blocks: [{ id: 'photo', type: 'figure', label: '  Trail photo  ', alt: 'Footprints on a path' }] };
  const tree = { focusTrap: true, blocks: [
    { id: 'photo', type: 'image', label: 'Changed by the surface' },
    { id: 'extra', type: 'button', keyboardReachable: false },
  ] };
  for (const surface of ['web', 'mail', 'email', 'tui', 'unrecognized']) {
    view.sync({ doc: {}, section, surface, tree });
    assert.equal(view.summary.textContent, '0 words · 1 block');
    assert.deepEqual(messages(view.accessibility), [
      'Provide a keyboard way to leave this view.',
      'Make this control reachable by keyboard.',
      'Give this control an accessible label.',
      'Describe this media using alt text or a description.',
    ]);
    assert.deepEqual(names(view.accessibility), ['Select Trail photo']);
  }

  press(buttons(view.accessibility)[0]);
  assert.deepEqual(view.selected, ['photo']);
  assert.equal(view.accessibility.children[1].hidden, true);
  const nativeControls = ['button', 'input', 'select', 'textarea'];
  assert.ok(view.panel.descendants().every(({ tagName }) => !nativeControls.includes(tagName)));
});

test('explains link findings and finds their authored blocks', () => {
  const view = mount();
  const section = { blocks: [
    { id: 'first', type: 'heading', text: 'Overview', anchor: 'topic' },
    { id: 'second', type: 'heading', text: 'Summary', anchor: { slug: 'topic' } },
    { id: 'broken', type: 'action', label: 'Jump', href: '#absent' },
    { id: 'shared', type: 'action', label: 'Find topic', href: '#topic' },
    { id: 'unsafe', type: 'action', label: 'Open guide', href: 'javascript:example' },
    { id: 'local', type: 'action', label: 'This item', anchor: 'local', href: '#local' },
  ] };
  view.sync({ section });
  assert.deepEqual(messages(view.links), [
    'Use a unique name for this anchor.',
    'This link has no anchor target.',
    'This link matches multiple anchors.',
    'Use a safe link destination.',
    'This link points to its own block.',
  ]);
  assert.deepEqual(names(view.links), ['Select Summary', 'Select Jump', 'Select Find topic', 'Select Open guide',
    'Select This item']);
  buttons(view.links).forEach(press);
  assert.deepEqual(view.selected, ['second', 'broken', 'shared', 'unsafe', 'local']);
  assert.equal(view.links.children[1].hidden, true);
});

test('scopes selection to active direct blocks in a reordered tree', () => {
  const view = mount();
  const copy = { id: 'copy', type: 'paragraph', text: 'Guide', content: [{
    text: 'Link', marks: [{ type: 'link', attrs: { href: '#absent' } }],
  }] };
  const card = { id: 'card', type: 'card', title: 'Places', slots: {
    'details "link"': { type: 'button', href: '#absent' },
  } };
  const broken = { type: 'action', label: 'Go', href: '#absent', tabIndex: 0.5 };
  const nested = { ...broken, id: 'nested' };
  const wrap = { id: 'wrap', type: 'section', blocks: [nested] };
  const section = { id: 'example', blocks: [copy, wrap, card] };
  const other = { id: 'details', blocks: [{ ...broken, id: 'other' }, { ...broken, id: 'copy' }] };
  const projected = { ...wrap, blocks: [nested, { ...broken, id: 'generated' }] };
  const tree = { sections: [{ ...section, blocks: [card, projected, copy] }, other] };
  view.sync({ doc: { sections: [other, section] }, section, tree });
  assert.deepEqual(messages(view.accessibility), Array(4).fill('Use a whole number for tab order.'));
  assert.deepEqual(names(view.accessibility), []);
  assert.deepEqual(messages(view.links),
    ['Use a unique name for this anchor.', ...Array(6).fill('This link has no anchor target.')]);
  assert.deepEqual(names(view.links), ['Select Places', 'Select Guide']);
  buttons(view.links).forEach(press);
  assert.deepEqual(view.selected, ['card', 'copy']);
  view.sync({ tree: [{ ...broken, id: 'generated' }] });
  assert.deepEqual(messages(view.links), ['This link has no anchor target.']);
  assert.deepEqual(buttons(view.panel), []);
});

test('uses document field values and leaves unbound link findings without a block control', () => {
  const view = mount();
  const doc = {
    title: 'A live title', target: '#absent', related: 'javascript:example',
    schema: { type: 'page', fields: [
      { name: 'title', type: 'string' }, { name: 'target', type: 'url' }, { name: 'related', type: 'url' }, null,
    ] },
  };
  const section = { blocks: [
    { id: 'title', type: 'heading', heading: 'Draft', binding: { field: 'title' } },
    { id: 'jump', type: 'action', label: 'Go', href: '/safe', binding: { field: 'target' } },
  ] };
  const original = structuredClone({ doc, section });
  view.sync({ doc, section });
  assert.equal(view.summary.textContent, '4 words · 1 min read · 2 blocks');
  assert.deepEqual(messages(view.links), ['This link has no anchor target.', 'Use a safe link destination.']);
  assert.deepEqual(names(view.links), ['Select Go']);
  assert.deepEqual({ doc, section }, original);
});

test('reports findings for sparse block and section data', () => {
  const view = mount();
  view.sync({ doc: { sections: [null, {}, { blocks: null }, { blocks: [
    null, { id: 'notes', type: 'paragraph', text: 'Trail map', blocks: [null, {}] },
  ] }] }, section: {}, tree: null });
  assert.equal(view.summary.textContent, '2 words · 1 min read · 1 block');
  assert.deepEqual(messages(view.accessibility), Array(3).fill('Each block needs an id and a type.'));
  assert.deepEqual(names(view.accessibility), []);

  view.sync({ doc: { blocks: [] } });
  assert.equal(view.summary.textContent, '0 words · 0 blocks');
  assert.deepEqual(messages(view.accessibility), ['Provide at least one block.']);
  assert.deepEqual(buttons(view.panel), []);
});

test('truncates labels and replaces controls when the block changes', () => {
  const view = mount();
  const prefix = '<img src=x> '.padEnd(38, 'x');
  const block = { id: 'old', type: 'image', label: `${prefix}👩‍💻 trail map` };
  const show = (entry) => view.sync({ section: { blocks: [entry] } });
  show(block);
  const oldButton = buttons(view.accessibility)[0];
  assert.equal(oldButton.getAttribute('aria-label'), `Select ${prefix}…`);
  assert.deepEqual(view.panel.descendants().filter(({ tagName }) => tagName === 'img'), []);
  show({ ...block });
  assert.equal(buttons(view.accessibility)[0], oldButton);

  show({ ...block, id: 'new' });
  const [newButton] = buttons(view.accessibility);
  assert.notEqual(newButton, oldButton);
  press(newButton);
  assert.deepEqual(view.selected, ['new']);
  show({ ...block, alt: 'A map of the nearby trail' });
  assert.deepEqual(buttons(view.panel), []);
  assert.equal(view.accessibility.visibleText, 'AccessibilityNo accessibility issues found.');
});

test('shows findings without selection controls when the callback is omitted', () => {
  const { panel, sync, accessibility, links } = mount(false);
  sync({ section: { blocks: [{ type: 'figure', id: 'figure', href: '#absent' }] } });
  assert.equal(rows(accessibility).length, 1);
  assert.equal(rows(links).length, 1);
  assert.deepEqual(buttons(panel), []);
});

test('uses editorial language for heading, keyboard and field findings', () => {
  const { sync, accessibility } = mount();
  sync({ doc: { schema: { fields: [] } }, section: { blocks: [
    { id: 'heading', type: 'heading', text: 'Guide', level: 9, binding: { field: 'missing' }, tabIndex: 1.5 },
    { id: 'input', type: 'input', readonly: 'yes', required: 'yes', binding: { field: '-' } },
  ] } });
  assert.deepEqual(messages(accessibility), [
    'This block uses a missing field. Choose an existing field.',
    'Level must be 1 to 6.',
    'Use a whole number for tab order.',
    'Choose a valid field for this block.',
    'Check whether people should be able to edit this field.',
    'Check whether people need to fill in this field.',
    'Give this form field a label.',
  ]);
});
