import { deepEqual, doesNotMatch, equal, ok } from 'node:assert/strict';
import test from 'node:test';
import { createDiffPanel } from './diff-panel.js';

class Element extends EventTarget {
  /** @type {Element[]} */ children = [];
  /** @type {Element | null} */ parentNode = null;
  dataset = { slot: '' };
  attributes = new Map();
  title = '';
  id = '';
  hidden = false;
  constructor(tag, text = '') {
    super();
    this.tag = tag;
    this.text = text;
  }

  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this.replaceChildren(); this.text = value; }
  get isConnected() { return this.tag === '#document' || Boolean(this.parentNode?.isConnected); }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }

  /** @param {(Element | string)[]} children */
  append(...children) {
    for (const value of children) {
      const child = typeof value === 'string' ? new Element('#text', value) : value;
      child.remove();
      child.parentNode = this;
      this.children.push(child);
    }
  }

  remove() {
    const siblings = this.parentNode?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }

  replaceChildren() {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.text = '';
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, force) {
    if (force) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
}

/** @param {Parameters<typeof createDiffPanel>[1]} [options] */
function fixture(options) {
  const doc = /** @type {Document} */ (/** @type {unknown} */ ({ createElement: (tag) => new Element(tag) }));
  const { panel: element, ...api } = createDiffPanel(doc, options);
  const panel = /** @type {Element} */ (/** @type {unknown} */ (element));
  const root = new Element('#document');
  root.append(panel);
  return { ...api, panel, root };
}

const block = (id, text) => ({ id, type: 'heading', text });
const section = (id, blocks, frame = undefined) =>
  ({ id, type: 'section', blocks, layout: frame && { frames: { internal: frame } } });
const lists = (panel) => panel.children.map((group) => group.children[2]);
const summaries = (panel) => panel.children.map((group) => group.children[1].textContent);
const buttons = (list) => list.children.flatMap((row) => row.children.filter((node) => node.tag === 'ui-button'));
const rowTexts = (list) => list.children.map(({ text }) => text);
const names = (controls) => controls.map((control) => control.getAttribute('aria-label'));
const press = (slot) => slot.dispatchEvent(new Event('click', { bubbles: true }));
const slotOf = (host) => host.children[0];
const click = (host) => press(slotOf(host));

test('summarizes changes and selects direct children', () => {
  const selected = [];
  const { panel, sync } = fixture({ onSelectBlock: (id) => selected.push(id) });
  const doc = (id, text) => ({ sections: [
    section('main', [block(id, id), block('edit', text), section('nested', [block('child', text)])]),
    section('outside', [block('outside-child', text)]),
  ] });
  const beforeDoc = doc('Removed', 'Original'), afterDoc = doc('Added', 'Revised');
  const state = { section: afterDoc.sections[0], beforeDoc, afterDoc };
  sync(state);
  const [changes] = lists(panel);
  equal(summaries(panel)[0], '5 changes to review (1 added, 1 removed, 3 updated).');
  const controls = buttons(changes);
  deepEqual(names(controls), ['Select block', 'Select block Revised']);
  controls.forEach(click);
  sync({ ...state, section: state.section.blocks[2], readOnly: true });
  click(controls[0]);
  click(buttons(changes)[0]);
  deepEqual(selected, ['Added', 'edit', 'child']);
});

test('truncates labels and renders markup as text', () => {
  const { panel, sync } = fixture({ onSelectBlock() {} });
  const long = `${'A'.repeat(46)}😀 extra wording`;
  const afterDoc = section('opaque-section', [
    block('a', long), block('b', '<img src=sample>\nWelcome'), block('identifier-only', '   '),
  ]);
  sync({ section: afterDoc, beforeDoc: {}, afterDoc });
  const [changes] = lists(panel);
  const controls = buttons(changes);
  deepEqual(names(controls), [`Select block ${long}`, 'Select block <img src=sample> Welcome', 'Select block']);
  deepEqual([controls[0].title, slotOf(controls[0]).title], [long, long]);
  equal(changes.children[0].text, `Block added — ${'A'.repeat(46)}😀…`);
  doesNotMatch(panel.textContent, /identifier-only|extra wording/);
});

const field = (name, title = name) => ({ name, title, type: /** @type {const} */ ('string') });
/** @param {import('../model/types.js').Area} area */
const box = (area) => ({ area });
test('describes layout and field changes', () => {
  const { panel, sync } = fixture();
  const a = block('a', 'Headline'), b = block('b', 'Introduction');
  const beforeDoc = {
    section: section('section', [a, b], { cols: 8, places: { a: box([1, 1, 2, 3]) } }),
    schema: { type: 'page', fields: [field('headline')] },
    doc: { headline: 'Earlier' },
  };
  const afterDoc = structuredClone(beforeDoc);
  const current = afterDoc.section;
  current.blocks = [b, { ...a, binding: { field: 'headline' } }];
  current.layout.frames.internal = { cols: 10, places: { a: box([2, 1, 3, 3]) } };
  afterDoc.schema.fields.push(field('summary'));
  afterDoc.doc.headline = 'Later';
  sync({ section: current, beforeDoc, afterDoc });

  const [changes] = lists(panel);
  equal(summaries(panel)[0], '6 changes to review (6 updated).');
  deepEqual(rowTexts(changes), [
    'Reading order updated', 'Document field binding updated — Headline', 'Document field settings updated',
    'Document field value updated', 'Layout settings updated', 'Block position updated — Headline',
  ]);
  deepEqual(buttons(changes), []);
});

function conflictState() {
  const baseDoc = section('review', [
    block('title', 'Headline'), block('first', 'Opening'), block('second', 'Closing'),
    block('teaser', 'Teaser'), block('caption', 'Caption'),
  ], { cols: 12, places: { first: box([1, 1, 3, 4]), second: box([1, 8, 3, 11]) } });
  const leftDoc = structuredClone(baseDoc), rightDoc = structuredClone(baseDoc);
  leftDoc.blocks[0] = { ...block('title', 'My headline'), binding: { field: 'internal.mine' } };
  rightDoc.blocks[0] = { ...block('title', 'Incoming headline'), binding: { field: 'internal.incoming' } };
  leftDoc.layout.frames.internal.places.first = box([1, 3, 3, 7]);
  rightDoc.layout.frames.internal.places.second = box([1, 6, 3, 10]);
  leftDoc.blocks[4].text = 'My caption';
  rightDoc.blocks[3].text = 'Incoming teaser';
  leftDoc.blocks.splice(3, 1);
  rightDoc.blocks.pop();
  return { baseDoc, leftDoc, rightDoc };
}

test('describes and resolves block conflicts', () => {
  const resolved = [];
  const { panel, sync } = fixture({ onResolveConflict: ({ left }, choice) => resolved.push([left.blockId, choice]) });
  sync(conflictState());

  const [, list] = lists(panel);
  deepEqual(summaries(panel), ['No changes to review.', '5 conflicts to review.']);
  deepEqual(rowTexts(list), [
    'The incoming edit removed an item you changed — Caption',
    'Both edits changed the same block — Headline (conflict 2)',
    'You removed an item that the incoming edit changed — Teaser',
    'Both edits change the same field binding differently — Headline (conflict 4)',
    'Both edits place blocks in overlapping positions — Opening and Closing',
  ]);
  const controls = buttons(list);
  equal(new Set(names(controls)).size, 10);
  deepEqual(controls.slice(0, 2).map((host) => host.textContent), ['Keep mine', 'Use incoming']);
  controls.forEach(click);
  deepEqual(resolved,
    ['caption', 'title', 'teaser', 'title', 'first'].flatMap((id) => [[id, 'mine'], [id, 'incoming']]));
});

test('identifies schema conflicts by title and field key', () => {
  const choices = [];
  const { panel, sync } = fixture({ onResolveConflict: ({ left }, choice) => choices.push([left.field, choice]) });
  const doc = (prefix = '') => ({ schema: { type: 'page', fields: [
    field('hero', prefix + 'Heading'), field('intro', prefix + 'Heading'), field('summary', prefix + 'Summary'),
  ] } });
  sync({ baseDoc: doc(), leftDoc: doc('My '), rightDoc: doc('Incoming ') });
  const [, list] = lists(panel);
  const labels = ['Heading (hero)', 'Heading (intro)', 'Summary'];
  deepEqual(rowTexts(list), labels.map((label) => `Both edits changed the same document field — ${label}`));
  const controls = buttons(list);
  const titled = labels.slice(0, 2).flatMap((label) => [label, label]);
  for (const nodes of [controls, controls.map(slotOf)]) {
    deepEqual(names(nodes), labels.flatMap((label) => [`Keep mine for ${label}`, `Use incoming for ${label}`]));
    titled.forEach((label, i) => ok(nodes[i].title.endsWith(label)));
  }
  click(controls[0]);
  click(controls[3]);
  deepEqual(choices, [['hero', 'mine'], ['intro', 'incoming']]);
});

test('guards moved, detached and stale controls', () => {
  let resolved = 0;
  const selected = [];
  const { panel, root, sync, destroy } = fixture({
    onResolveConflict: () => resolved++, onSelectBlock: (id) => selected.push(id),
  });
  const state = conflictState();
  const active = { ...state, section: { blocks: state.baseDoc.blocks.slice(0, 2) } };
  const [, conflicts] = lists(panel);
  const select = () => buttons(conflicts).filter((host) => host.textContent === 'Select block');
  const actions = () => buttons(conflicts).filter((host) => host.textContent !== 'Select block');
  sync(state);
  deepEqual(select(), []);
  const oldControl = actions()[0];
  sync({ ...active, readOnly: true });
  equal(summaries(panel)[1], '5 conflicts to review. This document is read-only. Conflicts cannot be resolved.');
  ok(actions().every((host) => host.hasAttribute('disabled')));
  actions().forEach(click);
  click(oldControl);
  equal(resolved, 0);
  deepEqual(names(select()), ['Select block Headline', 'Select block Headline', 'Select block Opening']);
  select().forEach(click);

  sync(active);
  const slots = buttons(conflicts).map(slotOf);
  root.append(conflicts.children[1]);
  slots.filter((slot) => !conflicts.contains(slot)).forEach(press);
  panel.remove();
  slots.forEach(press);
  root.append(panel);
  const [detached, current] = actions().map(slotOf);
  const currentSelect = slotOf(select()[0]);
  detached.remove();
  press(detached);
  press(current);
  destroy();
  press(current);
  press(currentSelect);
  sync(state);
  equal(resolved, 1);
  deepEqual(selected, ['title', 'title', 'first']);
  deepEqual(buttons(conflicts), []);

  const locked = fixture();
  locked.sync(state);
  equal(summaries(locked.panel)[1], '5 conflicts to review. Conflict resolution is unavailable.');
});

test('handles empty, missing and sparse snapshots', () => {
  const { panel, sync } = fixture();
  const empty = ['No changes to review.', 'No conflicts found.'];
  deepEqual(summaries(panel), empty);
  for (const [i, label] of ['Changes', 'Conflicts'].entries()) {
    const group = panel.children[i];
    const [heading, summary, list] = group.children;
    deepEqual([heading.tag, heading.textContent], ['h3', label]);
    equal(group.getAttribute('role'), 'group');
    ok(heading.id);
    equal(group.getAttribute('aria-labelledby'), heading.id);
    deepEqual([group, summary, list].map((node) => node.dataset.slot),
      ['agility-diff-group', 'agility-diff-summary', 'agility-diff-list']);
  }
  const sparse = { blocks: [, null, block('a', 'Earlier')], schema: { type: 'page', fields: [null] } };
  const afterDoc = structuredClone(sparse);
  afterDoc.blocks[2].text = 'Later';
  sync({ beforeDoc: sparse, afterDoc, baseDoc: sparse, leftDoc: afterDoc, rightDoc: sparse });
  deepEqual(summaries(panel), ['1 change to review (1 updated).', 'No conflicts found.']);
  sync({ beforeDoc: sparse, baseDoc: sparse, leftDoc: afterDoc });
  deepEqual(summaries(panel), empty);
  ok(lists(panel).every((list) => list.hidden && list.children.length === 0));
});
