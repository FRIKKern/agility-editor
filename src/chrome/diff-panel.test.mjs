import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiffPanel } from './diff-panel.js';

class Element extends EventTarget {
  /** @type {Element[]} */ children = [];
  /** @type {Element | null} */ parentNode = null;
  /** @type {Record<string, string>} */ dataset = {};
  attributes = new Map();
  title = '';
  id = '';
  hidden = false;
  text = '';

  constructor(tag) {
    super();
    this.tag = tag;
  }

  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this.replaceChildren(); this.text = value; }

  /** @param {(Element | string)[]} children */
  append(...children) {
    for (const value of children) {
      const child = typeof value === 'string' ? Object.assign(new Element('#text'), { text: value }) : value;
      child.parentNode = this;
      this.children.push(child);
    }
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
  const { panel, ...api } = createDiffPanel(doc, options);
  return { ...api, panel: /** @type {Element} */ (/** @type {unknown} */ (panel)) };
}

const block = (id, text) => ({ id, type: 'heading', text });
const section = (id, blocks) => ({ id, type: 'section', blocks });
const lists = (panel) => panel.children.map((group) => group.children[2]);
const summaries = (panel) => panel.children.map((group) => group.children[1].textContent);
const buttons = (list) => list.children.flatMap((row) => row.children.filter((node) => node.tag === 'ui-button'));
const names = (controls) => controls.map((control) => control.getAttribute('aria-label'));
const press = (slot) => slot.dispatchEvent(new Event('click', { bubbles: true }));
const click = (host) => press(host.children[0]);

test('summarizes changes and selects active direct children', () => {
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
  assert.equal(summaries(panel)[0], '5 changes to review (1 added, 1 removed, 3 updated).');
  const controls = buttons(changes);
  assert.deepEqual(names(controls), ['Select block', 'Select block Revised']);
  controls.forEach(click);
  sync({ ...state, section: state.section.blocks[2], readOnly: true });
  click(controls[0]);
  click(buttons(changes)[0]);
  assert.deepEqual(selected, ['Added', 'edit', 'child']);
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
  assert.deepEqual(names(controls), [`Select block ${long}`, 'Select block <img src=sample> Welcome', 'Select block']);
  assert.equal(controls[0].textContent, 'Select block');
  assert.deepEqual([controls[0].title, controls[0].children[0].title], [long, long]);
  assert.equal(changes.children[0].text, `Block added — ${'A'.repeat(46)}😀…`);
  assert.doesNotMatch(panel.textContent, /identifier-only|extra wording/);
});

const field = (name, title = name) => ({ name, title, type: /** @type {const} */ ('string') });
/** @param {import('../model/types.js').Area} area */
const box = (area) => ({ area });
test('describes layout and field changes in editorial language', () => {
  const { panel, sync } = fixture();
  const a = block('a', 'Headline'), b = block('b', 'Introduction');
  const beforeDoc = {
    section: {
      ...section('section', [a, b]),
      layout: { frames: { internal: { cols: 8, places: { a: box([1, 1, 2, 3]) } } } },
    },
    schema: { type: 'page', fields: [field('headline')] },
    doc: { headline: 'Earlier' },
  };
  const afterDoc = structuredClone(beforeDoc);
  afterDoc.section.blocks = [b, { ...a, binding: { field: 'headline' } }];
  afterDoc.section.layout.frames.internal = { cols: 10, places: { a: box([2, 1, 3, 3]) } };
  afterDoc.schema.fields.push(field('summary'));
  afterDoc.doc.headline = 'Later';
  sync({ section: afterDoc.section, beforeDoc, afterDoc });

  const [changes] = lists(panel);
  assert.equal(summaries(panel)[0], '6 changes to review (6 updated).');
  assert.deepEqual(changes.children.map(({ text }) => text), [
    'Reading order updated', 'Document field binding updated — Headline', 'Document field settings updated',
    'Document field value updated', 'Layout settings updated', 'Block position updated — Headline',
  ]);
  assert.deepEqual(buttons(changes), []);
  assert.doesNotMatch(panel.textContent, /internal|reading-order/);
});

function conflictState() {
  const baseDoc = {
    section: {
      ...section('review-section', [
        block('title', 'Headline'), block('first', 'Opening'), block('second', 'Closing'),
        block('teaser', 'Teaser'), block('caption', 'Caption'),
      ]),
      layout: { frames: { internal: { cols: 12, places: {
        first: box([1, 1, 3, 4]), second: box([1, 8, 3, 11]),
      } } } },
    },
  };
  const leftDoc = structuredClone(baseDoc), rightDoc = structuredClone(baseDoc);
  leftDoc.section.blocks[0] = { ...block('title', 'My headline'), binding: { field: 'internal.mine' } };
  rightDoc.section.blocks[0] = { ...block('title', 'Incoming headline'), binding: { field: 'internal.incoming' } };
  leftDoc.section.layout.frames.internal.places.first = box([1, 3, 3, 7]);
  rightDoc.section.layout.frames.internal.places.second = box([1, 6, 3, 10]);
  leftDoc.section.blocks[4].text = 'My caption';
  rightDoc.section.blocks[3].text = 'Incoming teaser';
  leftDoc.section.blocks.splice(3, 1);
  rightDoc.section.blocks.pop();
  return { baseDoc, leftDoc, rightDoc };
}

test('describes block conflicts and passes both choices to the host', () => {
  const resolved = [];
  const { panel, sync } = fixture({ onResolveConflict: (...args) => resolved.push(args) });
  sync(conflictState());

  const [, list] = lists(panel);
  assert.deepEqual(summaries(panel), ['No changes to review.', '5 conflicts to review.']);
  assert.deepEqual(list.children.map(({ text }) => text), [
    'The incoming edit removed an item you changed — Caption',
    'Both edits changed the same block — Headline (conflict 2)',
    'You removed an item that the incoming edit changed — Teaser',
    'Both edits change the same field binding differently — Headline (conflict 4)',
    'Both edits place blocks in overlapping positions — Opening and Closing',
  ]);
  const controls = buttons(list);
  assert.equal(new Set(names(controls)).size, 10);
  assert.deepEqual(controls.slice(0, 2).map((host) => [host.textContent, host.title]), [
    ['Keep mine', 'Keep your version'], ['Use incoming', 'Use the incoming version'],
  ]);
  controls.forEach(click);
  assert.deepEqual(resolved.map(([{ left }, choice]) => [left.blockId, choice]),
    ['caption', 'title', 'teaser', 'title', 'first'].flatMap((id) => [[id, 'mine'], [id, 'incoming']]));
});

test('distinguishes simultaneous schema conflicts by field title', () => {
  const choices = [];
  const { panel, sync } = fixture({ onResolveConflict: ({ left }, choice) => choices.push([left.field, choice]) });
  const doc = (prefix = '') => ({ schema: { type: 'page', fields: [
    field('hero', `${prefix}Headline`), field('intro', `${prefix}Welcome`),
  ] } });
  sync({ baseDoc: doc(), leftDoc: doc('My '), rightDoc: doc('Incoming ') });
  const [, list] = lists(panel);
  assert.deepEqual(list.children.map(({ text }) => text), [
    'Both edits changed the same document field — Headline',
    'Both edits changed the same document field — Welcome',
  ]);
  const controls = buttons(list);
  assert.deepEqual(names(controls), [
    'Keep mine for Headline', 'Use incoming for Headline', 'Keep mine for Welcome', 'Use incoming for Welcome',
  ]);
  assert.deepEqual(names(controls.map((host) => host.children[0])), names(controls));
  click(controls[0]);
  click(controls[3]);
  assert.deepEqual(choices, [['hero', 'mine'], ['intro', 'incoming']]);
});

test('guards stale controls and keeps direct conflict blocks selectable in read-only mode', () => {
  const resolved = [], selected = [];
  const { panel, sync, destroy } = fixture({
    onResolveConflict: (...args) => resolved.push(args), onSelectBlock: (id) => selected.push(id),
  });
  const state = conflictState();
  const active = { blocks: state.baseDoc.section.blocks.slice(0, 2) };
  const [, conflicts] = lists(panel);
  const select = () => buttons(conflicts).filter((host) => host.textContent === 'Select block');
  const actions = () => buttons(conflicts).filter((host) => host.textContent !== 'Select block');
  sync(state);
  assert.deepEqual(select(), []);
  const oldControl = actions()[0];
  sync({ ...state, section: active, readOnly: true });
  assert.equal(summaries(panel)[1], '5 conflicts to review. This document is read-only. Conflicts cannot be resolved.');
  assert.ok(actions().every((host) => host.hasAttribute('disabled')));
  actions().forEach(click);
  click(oldControl);
  assert.deepEqual(resolved, []);
  assert.deepEqual(names(select()), ['Select block Headline', 'Select block Headline', 'Select block Opening']);
  select().forEach(click);

  sync({ ...state, section: active });
  const [detached, current] = actions();
  const slot = detached.children[0], currentSelect = select()[0];
  detached.replaceChildren();
  press(slot);
  click(current);
  destroy();
  click(current);
  click(currentSelect);
  sync(state);
  assert.equal(resolved.length, 1);
  assert.deepEqual(selected, ['title', 'title', 'first']);
  assert.deepEqual(buttons(conflicts), []);

  const unavailable = fixture();
  unavailable.sync({ ...state, section: active });
  assert.equal(summaries(unavailable.panel)[1], '5 conflicts to review. Conflict resolution is unavailable.');
});

test('handles empty, missing and sparse snapshots', () => {
  const { panel, sync } = fixture();
  const empty = ['No changes to review.', 'No conflicts found.'];
  assert.deepEqual(summaries(panel), empty);
  for (const [i, label] of ['Changes', 'Conflicts'].entries()) {
    const group = panel.children[i];
    const [heading, summary, list] = group.children;
    assert.deepEqual([heading.tag, heading.textContent], ['h3', label]);
    assert.equal(group.getAttribute('role'), 'group');
    assert.ok(heading.id);
    assert.equal(group.getAttribute('aria-labelledby'), heading.id);
    assert.deepEqual([group, summary, list].map((node) => node.dataset.slot),
      ['agility-diff-group', 'agility-diff-summary', 'agility-diff-list']);
  }
  const sparse = { blocks: [, null, block('a', 'Earlier')], schema: { type: 'page', fields: [null] } };
  const afterDoc = structuredClone(sparse);
  afterDoc.blocks[2].text = 'Later';
  sync({ beforeDoc: sparse, afterDoc, baseDoc: sparse, leftDoc: afterDoc, rightDoc: sparse });
  assert.deepEqual(summaries(panel), ['1 change to review (1 updated).', 'No conflicts found.']);
  sync({ beforeDoc: sparse, baseDoc: sparse, leftDoc: afterDoc });
  assert.deepEqual(summaries(panel), empty);
  assert.ok(lists(panel).every((list) => list.hidden && list.children.length === 0));
});
