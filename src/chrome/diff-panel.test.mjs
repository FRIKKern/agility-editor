import assert from 'node:assert/strict';
import test from 'node:test';
import { detectConcurrentConflicts } from '../ops/doc-diff.js';
import { createDiffPanel } from './diff-panel.js';

// Only the DOM operations used by the panel and the shared BarkUI button helper.
class Element extends EventTarget {
  /** @type {Element[]} */ children = [];
  /** @type {Element | null} */ parentNode = null;
  /** @type {Record<string, string>} */ dataset = {};
  attributes = new Map();
  title = '';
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
  const { panel, sync } = createDiffPanel(doc, options);
  return { panel: /** @type {Element} */ (/** @type {unknown} */ (panel)), sync };
}

const block = (id, text) => ({ id, type: 'heading', text });
/** @param {string} id @param {Parameters<typeof detectConcurrentConflicts>[0]['blocks']} blocks */
const section = (id, blocks) => ({ id, type: 'section', blocks });
const lists = (panel) => panel.children.map((group) => group.children[1]);
const summaries = (panel) => panel.children.map((group) => group.children[0].textContent);
const buttons = (list) => list.children.flatMap((row) => row.children.filter((node) => node.tag === 'ui-button'));
const names = (controls) => controls.map((control) => control.getAttribute('aria-label'));
const click = (host) => host.children[0].dispatchEvent(new Event('click', { bubbles: true }));

test('summarizes changes and selects active direct children', () => {
  const selected = [];
  const { panel, sync } = fixture({ onSelectBlock: (id) => selected.push(id) });
  const before = section('active-section', [
    block('edit-id', 'Original heading'), block('remove-id', 'Old teaser'),
    section('nested-section', [block('nested-id', 'Nested heading')]),
  ]);
  const after = section('active-section', [
    block('edit-id', 'Revised heading'), block('add-id', 'New teaser'),
    section('nested-section', [block('nested-id', 'Revised nested heading')]),
  ]);
  const beforeDoc = { sections: [before, section('outside-section', [block('outside-id', 'Outside heading')])] };
  const afterDoc = { sections: [after, section('outside-section', [block('outside-id', 'Revised outside heading')])] };
  const state = { section: after, beforeDoc, afterDoc };

  sync(state);
  const [changes] = lists(panel);
  assert.deepEqual(summaries(panel), ['1 added, 1 removed, 3 updated.', 'No conflicts found.']);
  assert.deepEqual(changes.children.map(({ text }) => text), [
    'Block added — New teaser', 'Block content updated — Revised heading',
    'Block content updated — Revised nested heading', 'Block content updated — Revised outside heading',
    'Block removed — Old teaser',
  ]);
  const controls = buttons(changes);
  assert.deepEqual(names(controls), ['Select New teaser', 'Select Revised heading']);
  controls.forEach(click);
  assert.deepEqual(selected, ['add-id', 'edit-id']);

  sync({ ...state, section: after.blocks[2] });
  assert.deepEqual(names(buttons(changes)), ['Select Revised nested heading']);
  click(controls[0]);
  click(buttons(changes)[0]);
  assert.deepEqual(selected, ['add-id', 'edit-id', 'nested-id']);
  sync({ beforeDoc, afterDoc });
  assert.deepEqual(buttons(changes), []);
});

test('truncates labels and renders markup as text', () => {
  const { panel, sync } = fixture({ onSelectBlock() {} });
  const long = `${'A'.repeat(46)}😀 extra wording`;
  const exact = 'B'.repeat(48);
  const markup = '<img src=sample>\nWelcome';
  const afterDoc = section('opaque-section', [
    block('a', long), block('b', exact), block('c', markup), block('identifier-only', '   '),
  ]);
  const state = { section: afterDoc, beforeDoc: {}, afterDoc };
  sync(state);
  const [changes] = lists(panel);
  const expected = [`${'A'.repeat(46)}😀…`, exact, '<img src=sample> Welcome', 'block'];
  assert.deepEqual(names(buttons(changes)), expected.map((label) => `Select ${label}`));
  assert.ok(buttons(changes).every((host) => host.children[0].dataset.slot === 'button'));
  assert.doesNotMatch(panel.textContent, /identifier-only|opaque-section|extra wording/);

  const withoutCallback = fixture();
  withoutCallback.sync(state);
  assert.deepEqual(buttons(lists(withoutCallback.panel)[0]), []);
});

const field = (name) => ({ name, title: name, type: /** @type {const} */ ('string') });
/** @param {import('../model/types.js').Area} area */
const box = (area) => ({ area });
const frameId = 'internal-frame';

test('describes layout and field changes in editorial language', () => {
  const { panel, sync } = fixture({ onSelectBlock() {} });
  const a = block('headline-key', 'Headline'), b = block('intro-key', 'Introduction');
  const beforeDoc = {
    section: {
      ...section('section-key', [a, b]),
      layout: { frames: { [frameId]: { cols: 8, places: { [a.id]: box([1, 1, 2, 3]) } } } },
    },
    schema: { type: 'page', fields: [field('private.heading')] },
    doc: { private: { heading: 'Earlier' } },
  };
  const afterDoc = structuredClone(beforeDoc);
  afterDoc.section.blocks = [b, { ...a, binding: { field: 'private.heading' } }];
  afterDoc.section.layout.frames[frameId] = { cols: 10, places: { [a.id]: box([2, 1, 3, 3]) } };
  afterDoc.schema.fields.push(field('private.summary'));
  afterDoc.doc.private.heading = 'Later';
  sync({ section: afterDoc.section, beforeDoc, afterDoc });

  const [changes] = lists(panel);
  assert.equal(summaries(panel)[0], '0 added, 0 removed, 6 updated.');
  assert.deepEqual(changes.children.map(({ text }) => text), [
    'Reading order updated', 'Document field link updated — Headline', 'Document field definition updated',
    'Document field value updated', 'Layout settings updated', 'Block placement updated — Headline',
  ]);
  assert.deepEqual(names(buttons(changes)), ['Select Headline', 'Select Headline']);
  assert.doesNotMatch(panel.textContent, /private\.|headline-key|intro-key|section-key|internal-frame|reading-order/);
});

function conflictState() {
  const baseDoc = {
    section: {
      ...section('review-section', [
        block('title-id', 'Headline'), block('first-id', 'Opening'), block('second-id', 'Closing'),
        block('mine-removes-id', 'Teaser'), block('incoming-removes-id', 'Caption'),
      ]),
      layout: { frames: { [frameId]: { cols: 12, places: {
        'first-id': box([1, 1, 3, 4]), 'second-id': box([1, 8, 3, 11]),
      } } } },
    },
  };
  const leftDoc = structuredClone(baseDoc), rightDoc = structuredClone(baseDoc);
  leftDoc.section.blocks[0] = { ...block('title-id', 'My headline'), binding: { field: 'internal.mine' } };
  rightDoc.section.blocks[0] = { ...block('title-id', 'Incoming headline'), binding: { field: 'internal.incoming' } };
  leftDoc.section.layout.frames[frameId].places['first-id'] = box([1, 3, 3, 7]);
  rightDoc.section.layout.frames[frameId].places['second-id'] = box([1, 6, 3, 10]);
  leftDoc.section.blocks[4].text = 'My caption';
  rightDoc.section.blocks[3].text = 'Incoming teaser';
  leftDoc.section.blocks.splice(3, 1);
  rightDoc.section.blocks.pop();
  return { baseDoc, leftDoc, rightDoc };
}

test('describes conflicts and passes both choices to the host', () => {
  const resolved = [];
  const { panel, sync } = fixture({ onResolveConflict: (...args) => resolved.push(args) });
  const state = conflictState();
  const { baseDoc, leftDoc, rightDoc } = state;
  const { conflicts } = detectConcurrentConflicts(baseDoc, leftDoc, rightDoc);
  sync(state);

  const [, list] = lists(panel);
  assert.deepEqual(summaries(panel), ['No changes to review.', '5 conflicts to review.']);
  assert.deepEqual(new Set(list.children.map(({ text }) => text)), new Set([
    'Both edits make different changes to the same item — Headline',
    'Both edits change the same document field link differently — Headline',
    'The two edits place blocks in overlapping positions — Opening and Closing',
    'You removed an item the incoming edit changes — Teaser',
    'The incoming edit removes an item you changed — Caption',
  ]));
  assert.doesNotMatch(panel.textContent, /internal[.-]|edit-vs-delete|same-block-content|title-id/);
  const controls = buttons(list);
  assert.deepEqual(names(controls), conflicts.flatMap(() => ['Keep mine', 'Use incoming']));
  controls.forEach(click);
  assert.deepEqual(resolved, conflicts.flatMap((conflict) => [[conflict, 'mine'], [conflict, 'incoming']]));
});

test('disables resolution with a reason and preserves read-only selection', () => {
  const resolved = [], selected = [];
  const { panel, sync } = fixture({
    onResolveConflict: (...args) => resolved.push(args), onSelectBlock: (id) => selected.push(id),
  });
  const beforeDoc = { blocks: [block('a', 'Original')] };
  const afterDoc = { blocks: [block('a', 'Revised')] };
  const state = { ...conflictState(), beforeDoc, afterDoc, section: afterDoc };
  const [changes, conflicts] = lists(panel);
  sync(state);
  const oldControl = buttons(conflicts)[0];
  sync({ ...state, readOnly: true });
  for (const control of buttons(conflicts)) {
    assert.ok(control.hasAttribute('disabled'));
    assert.ok(control.children[0].hasAttribute('data-disabled'));
    assert.match(control.title, /read-only/);
    assert.equal(control.children[0].title, control.title);
    click(control);
  }
  click(oldControl);
  assert.deepEqual(resolved, []);
  click(buttons(changes)[0]);
  assert.deepEqual(selected, ['a']);

  sync(state);
  assert.ok(buttons(conflicts).every((control) => !control.hasAttribute('disabled') && !control.title));
  click(buttons(conflicts)[0]);
  assert.equal(resolved.length, 1);

  const withoutCallback = fixture();
  withoutCallback.sync(state);
  for (const control of buttons(lists(withoutCallback.panel)[1])) {
    assert.ok(control.hasAttribute('disabled'));
    assert.match(control.title, /unavailable/);
    click(control);
  }
});

test('handles empty, missing and sparse snapshots', () => {
  const { panel, sync } = fixture();
  const empty = ['No changes to review.', 'No conflicts found.'];
  assert.deepEqual(summaries(panel), empty);
  const sparse = {
    section: { ...section('partial', [, null, block('a', 'Present heading')]), layout: { frames: { missing: null } } },
    schema: { type: 'page', fields: [null, field('copy.title')] },
  };
  const original = structuredClone(sparse);
  const afterDoc = structuredClone(sparse);
  afterDoc.section.blocks[2].text = 'Updated heading';
  sync({ section: sparse.section, beforeDoc: sparse, afterDoc, baseDoc: sparse, leftDoc: afterDoc, rightDoc: sparse });
  assert.deepEqual(summaries(panel), ['0 added, 0 removed, 1 updated.', 'No conflicts found.']);
  assert.deepEqual(sparse, original);

  sync(conflictState());
  assert.equal(lists(panel)[1].hidden, false);
  sync({ beforeDoc: sparse, afterDoc: null, baseDoc: sparse, leftDoc: afterDoc });
  assert.deepEqual(summaries(panel), empty);
  assert.ok(lists(panel).every((list) => list.hidden && list.children.length === 0));
  sync(null);
  sync();
  sync({ beforeDoc: afterDoc.section, afterDoc: { section: afterDoc.section } });
  assert.deepEqual(summaries(panel), empty);
});
