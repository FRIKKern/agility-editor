import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { applyOp } from '../ops/place.js';
import { createAlignBar } from './align-bar.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */

class Part extends EventTarget {
  attributes = new Map();
  /** @type {Part[]} */ children = [];
  dataset = {};
  textContent = '';
  title = '';

  constructor(tag) { super(); this.tag = tag; }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
}

/** @returns {Section} */
function section() {
  return {
    type: 'section', id: 'section',
    blocks: ['a', 'b', 'c'].map((id) => ({ id, type: 'paragraph' })),
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 12, ref: true, places: {
          a: { area: [1, 2, 3, 5] },
          b: { area: [4, 4, 7, 6], z: 2 },
          c: { area: [8, 7, 12, 11] },
        } },
        compact: { cols: 10 },
      },
      relations: [],
    },
  };
}

function setup() {
  const doc = /** @type {Document} */ (/** @type {unknown} */ ({ createElement: (tag) => new Part(tag) }));
  /** @type {PlaceOp[][]} */ const batches = [];
  const { bar, sync } = createAlignBar(doc, { onOps: (ops) => batches.push(ops) });
  const toolbar = /** @type {Part} */ (/** @type {unknown} */ (bar));
  const [summary, ...buttons] = toolbar.children;
  const button = (label) => {
    const found = buttons.find((part) => part.getAttribute('aria-label') === label);
    assert.ok(found, `Missing ${label}`);
    return found;
  };
  return { toolbar, summary, buttons, button, sync, batches, press: (label) => press(button(label)) };
}

/** @param {Part} part */
function press(part) {
  part.children[0].dispatchEvent(new Event('click'));
}

/** @param {Part} part @param {boolean} disabled */
function checkDisabled(part, disabled) {
  assert.equal(part.hasAttribute('disabled'), disabled, part.getAttribute('aria-label'));
  assert.equal(part.children[0].hasAttribute('data-disabled'), disabled);
}

/** @param {Section} before @param {PlaceOp[]} ops */
function applyBatch(before, ops) {
  assert.ok(ops?.length);
  let after = before;
  /** @type {import('../ops/place.js').ArrangeOp[]} */ const inverses = [];
  for (const op of ops) {
    const { section, inverse } = applyOp(after, op);
    after = section;
    inverses.unshift(inverse);
  }
  assert.deepEqual(validateSection(after), []);
  assert.deepEqual(after.blocks, before.blocks);
  assert.deepEqual(inverses.reduce((current, op) => applyOp(current, op).section, after), before);
  return after;
}

test('names every BarkUI control and announces empty, single, and multiple selections', () => {
  const { toolbar, summary, buttons, sync, batches } = setup();
  const before = section();
  assert.equal(toolbar.tag, 'ui-toolbar');
  assert.equal(toolbar.dataset.slot, 'toolbar');
  assert.equal(toolbar.getAttribute('aria-label'), 'Alignment and relations');
  assert.equal(summary.getAttribute('aria-live'), 'polite');
  assert.deepEqual(buttons.map((part) => part.getAttribute('aria-label')),
    ['Align left', 'Align right', 'Align top', 'Align bottom', 'Repair relations']);
  for (const part of buttons) {
    assert.equal(part.tag, 'ui-button');
    assert.equal(part.children[0].dataset.slot, 'button');
    assert.equal(part.children[0].textContent, part.getAttribute('aria-label'));
    checkDisabled(part, true);
    press(part);
  }
  assert.equal(summary.textContent, 'No blocks selected');
  for (const selected of [[], ['a'], ['a', 'c']]) {
    sync({ section: before, frame: 'wide', selected, readOnly: true });
    for (const part of buttons) {
      checkDisabled(part, true);
      assert.equal(part.children[0].title, 'Read-only');
      press(part);
    }
    assert.equal(summary.textContent,
      ['No blocks selected', '1 block selected', '2 blocks selected'][selected.length]);
  }
  assert.deepEqual(batches, []);
});

test('explains disabled alignment when fewer than two blocks are selected', () => {
  const { buttons, sync } = setup();
  const before = section();
  for (const selected of [[], ['a']]) {
    sync({ section: before, frame: 'wide', selected });
    for (const part of buttons.slice(0, -1)) {
      checkDisabled(part, true);
      assert.equal(part.children[0].title, 'Select 2 or more blocks to align');
    }
  }
});

/** @type {Record<string, Record<string, number[]>>} */
const alignedAreas = {
  'Align left': { b: [4, 2, 7, 4], c: [8, 2, 12, 6] },
  'Align right': { a: [1, 8, 3, 11], b: [4, 9, 7, 11] },
  'Align top': { b: [1, 4, 4, 6], c: [1, 7, 5, 11] },
  'Align bottom': { a: [10, 2, 12, 5], b: [9, 4, 12, 6] },
};

for (const [label, areas] of Object.entries(alignedAreas)) {
  test(`${label} submits one applicable batch in reading order and disables after alignment`, () => {
    const { button, press, sync, batches } = setup();
    const before = section();
    const selected = Object.freeze(['c', 'a', 'b']);
    sync({ section: before, frame: 'wide', selected });
    checkDisabled(button(label), false);
    assert.equal(button(label).children[0].title, '');
    press(label);
    assert.deepEqual(batches, [Object.entries(areas).map(([id, area]) => ({
      op: 'place', section: before.id, frame: 'wide', id, area,
    }))]);
    const after = applyBatch(before, batches[0]);
    assert.equal(after.layout.frames.wide.places.b.z, 2);
    assert.deepEqual(before, section());
    sync({ section: after, frame: 'wide', selected });
    checkDisabled(button(label), true);
    assert.equal(button(label).children[0].title, 'Blocks are already aligned');
    press(label);
    assert.equal(batches.length, 1);
  });
}

test('clears previous alignment plans when selection or frame becomes ineligible', () => {
  const { button, press, sync, batches } = setup();
  const before = section();
  const valid = { section: before, frame: 'wide', selected: ['a', 'b'] };
  for (const update of [{ selected: [] }, { selected: ['a'] }, { selected: ['a', 'missing'] },
    { selected: ['a', 'a'] }, { frame: 'compact' }, { frame: 'missing' }, { section: null }, { readOnly: true }]) {
    sync(valid);
    checkDisabled(button('Align left'), false);
    sync({ ...valid, ...update });
    for (const label of Object.keys(alignedAreas)) {
      checkDisabled(button(label), true);
      press(label);
    }
  }
  assert.deepEqual(batches, []);
});

test('repairs declared relations without a selection and clears the plan once repaired or locked', () => {
  const { button, press, sync, batches } = setup();
  const label = 'Repair relations';
  const before = section();
  sync({ section: before, frame: 'wide' });
  checkDisabled(button(label), true);
  assert.equal(button(label).children[0].title, 'No relation issues to repair');
  before.layout.relations.push({ rel: 'align', edge: 'left', blocks: ['a', 'b'] });
  sync({ section: before, frame: 'wide' });
  checkDisabled(button(label), false);
  assert.equal(button(label).children[0].title, '');
  sync({ section: before, frame: 'wide', readOnly: true });
  checkDisabled(button(label), true);
  assert.equal(button(label).children[0].title, 'Read-only');
  press(label);
  sync({ section: before, frame: 'wide' });
  press(label);
  assert.equal(batches.length, 1);
  const after = applyBatch(before, batches[0]);
  const { a, b } = after.layout.frames.wide.places;
  assert.equal(a.area[1], b.area[1]);
  assert.deepEqual(after.layout.relations, before.layout.relations);
  sync({ section: after, frame: 'wide' });
  checkDisabled(button(label), true);
  assert.equal(button(label).children[0].title, 'No relation issues to repair');
  press(label);
  assert.equal(batches.length, 1);
});

test('can align and repair a derived frame with caller-supplied places', () => {
  const { button, press, sync, batches } = setup();
  const before = section();
  before.layout.relations.push({ rel: 'align', edge: 'left', blocks: ['a', 'b'] });
  const derived = structuredClone(before.layout.frames.wide.places);
  const state = { section: before, frame: 'compact', selected: ['a', 'b', 'c'] };
  sync(state);
  for (const label of ['Align left', 'Repair relations']) checkDisabled(button(label), true);
  sync({ ...state, derived });
  for (const [i, label] of ['Align left', 'Repair relations'].entries()) {
    checkDisabled(button(label), false);
    press(label);
    const ops = batches[i];
    assert.equal(ops[0].frame, 'compact');
    assert.deepEqual(ops[0].derived, derived);
    assert.ok(ops.slice(1).every((op) => op.derived === undefined));
    const after = applyBatch(before, ops);
    assert.deepEqual(after.layout.frames.wide, before.layout.frames.wide);
    assert.ok(after.layout.frames.compact.places);
  }
  assert.equal(batches.length, 2);
});
