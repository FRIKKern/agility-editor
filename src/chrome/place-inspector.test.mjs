import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPinned, validateSection } from '../model/place.js';
import { applyOp } from '../ops/place.js';
import { resolvePlaces } from '../canvas/grid.js';
import { createPlaceInspector } from './place-inspector.js';

// Use real event dispatch without loading BarkUI or starting a browser.
class NodeStub extends EventTarget {
  attributes = new Map();
  dataset = {};
  /** @type {NodeStub[]} */ children = [];
  value = '';
  hidden = false;
  readOnly = false;
  textContent = '';
  type = '';

  constructor(localName) {
    super();
    this.localName = localName;
  }

  setAttribute(key, value) { this.attributes.set(key, value); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attributes.delete(key);
  }

  append(...children) { this.children.push(...children); }

  get valueAsNumber() {
    return /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(this.value) ? Number(this.value) : NaN;
  }
}

/** @returns {import('../model/types.js').Section} */
function fresh(cols = 4) {
  return {
    type: 'section', id: 'story',
    blocks: [{ id: 'title', type: 'heading' }, { id: 'photo', type: 'image' }, { id: 'chart', type: 'figure' },
      { id: 'intro', type: 'paragraph' }, { id: 'details', type: 'paragraph' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: {
        wide: { cols: 12, ref: true, places: {
          title: { area: [1, 2, 4, 7], z: 2 }, photo: { area: [2, 8, 6, 13], focal: [0.29, 0.675] },
          chart: { area: [6, 1, 9, 7], z: -1 },
        } },
        compact: { cols },
      },
    },
  };
}

const APPLY = 'Apply layout', PIN = 'Pin frame', RESET = 'Reset to derived layout';
const LAYOUT = ['Row', 'Column', 'Row span', 'Column span', 'Layer'];
const FOCAL = ['Focal X (%)', 'Focal Y (%)'];

function roundTrip(base, op) {
  const before = structuredClone(base);
  const { section, inverse } = applyOp(base, op);
  assert.deepEqual(base, before);
  assert.deepEqual(validateSection(section), []);
  assert.notDeepEqual(section, before);
  const undone = applyOp(section, inverse);
  assert.deepEqual(undone.section, before);
  assert.deepEqual(applyOp(undone.section, undone.inverse).section, section);
  return section;
}

function mount() {
  const doc = {
    createElement: (tag) => new NodeStub(tag),
    createElementNS(namespace, tag) {
      assert.equal(namespace, 'http://www.w3.org/1999/xhtml');
      return new NodeStub(tag);
    },
  };
  /** @type {import('../model/types.js').Section} */ let base, next;
  const ops = [];
  const { panel, sync } = createPlaceInspector(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
    onOp(op) {
      next = roundTrip(base, op);
      ops.push(op);
    },
  });
  const root = /** @type {NodeStub} */ (/** @type {unknown} */ (panel));
  const fields = root.children.filter(({ localName }) => localName === 'ui-field');
  const field = (label) => fields.find(({ children }) => children[0].textContent === label);
  const input = (label) => field(label).children[1].children[0];
  const button = (label) => root.children.find((node) => node.getAttribute('aria-label') === label);
  return {
    root, field, input, button, ops,
    get next() { return next; },
    /** @param {import('../model/types.js').Section | null} section */
    sync(section, frame = 'wide', id = 'title', readOnly = false) {
      base = section;
      sync({ section, frame, block: section?.blocks.find((block) => block.id === id) ?? null, readOnly });
    },
    visible: () => fields.filter(({ hidden }) => !hidden).map(({ children }) => children[0].textContent),
    status: () => root.children.find(({ dataset }) => dataset.slot === 'agility-place-status').textContent,
    disabled(label) {
      const host = button(label);
      assert.equal(host.hasAttribute('disabled'), host.children[0].hasAttribute('data-disabled'));
      return host.hasAttribute('disabled');
    },
    press: (label) => button(label).children[0].dispatchEvent(new Event('click')),
    edit(label, value) {
      const control = input(label);
      control.value = value;
      control.dispatchEvent(new Event('input'));
    },
    invalid(label, expected) {
      const wrapper = field(label), error = wrapper.children[2];
      assert.equal(wrapper.hasAttribute('invalid'), expected, label);
      assert.equal(input(label).hasAttribute('data-invalid'), expected, label);
      assert.equal(error.hidden, !expected, label);
      if (expected) assert.ok(error.textContent, label);
    },
  };
}

test('uses named BarkUI controls and shows numeric fields only for a selected block', () => {
  const i = mount();
  assert.ok(i.root.hidden);
  i.sync(fresh(), 'wide', null);
  assert.deepEqual(i.visible(), []);
  assert.ok(i.disabled(APPLY));
  i.sync(fresh());
  assert.deepEqual(i.visible(), LAYOUT);
  assert.deepEqual(LAYOUT.map((label) => i.input(label).value), ['1', '2', '3', '5', '2']);
  for (const label of [...LAYOUT, ...FOCAL]) {
    const field = i.field(label), control = i.input(label);
    assert.deepEqual(field.children.map((part) => part.localName), ['ui-field-label', 'ui-input', 'ui-field-error']);
    assert.equal(control.dataset.slot, 'input');
    assert.equal(control.getAttribute('aria-label'), label);
    assert.equal(control.type, 'number');
    assert.equal(field.children[1].getAttribute('aria-label'), label);
  }
  for (const label of [APPLY, PIN, RESET]) {
    assert.equal(i.button(label).localName, 'ui-button');
    assert.equal(i.button(label).children[0].dataset.slot, 'button');
    assert.equal(i.button(label).children[0].textContent, label);
  }
});

test('applies changed grid lines and a signed integer layer in the compact frame a wide-only section has', () => {
  const i = mount(), section = fresh();
  delete section.layout.frames.compact;
  i.sync(section, 'compact');
  assert.ok(i.disabled(APPLY));
  i.edit('Row', '3');
  i.edit('Column span', '6');
  i.edit('Layer', '-3');
  i.press(APPLY);
  assert.deepEqual(i.ops, [{ op: 'place', section: 'story', frame: 'compact', id: 'title', area: [3, 1, 6, 7], z: -3,
    derived: resolvePlaces(section, 'compact') }]);
  i.sync(i.next, 'compact');
  assert.ok(i.disabled(APPLY));
});

test('rejects empty, fractional, out-of-bounds and overflowing grid values inline', () => {
  const i = mount();
  i.sync(fresh());
  for (const [label, invalid] of [
    ['Row', '0'], ['Row', '1.2'], ['Row', '1e308'], ['Column', '0'], ['Column', '13'],
    ['Row span', '0'], ['Row span', '1.5'], ['Column span', '0'], ['Column span', '13'],
    ['Layer', ''], ['Layer', '1.5'], ['Layer', '1e999'],
  ]) {
    const before = i.input(label).value;
    const issue = label === 'Row' && invalid === '1e308' ? 'Row span' : label;
    i.edit(label, invalid);
    i.invalid(issue, true);
    if (invalid === '1e308') assert.equal(i.field(issue).children[2].textContent, 'Use a smaller row or row span.');
    assert.ok(i.disabled(APPLY));
    i.press(APPLY);
    i.edit(label, before);
    i.invalid(issue, false);
  }
  i.edit('Row', '2');
  i.input('Layer').value = '';
  i.press(APPLY);
  assert.ok(i.disabled(APPLY));
  assert.deepEqual(i.ops, []);
});

test('checks the combined column span and permits the last line in each frame width', () => {
  for (const [frame, cols] of /** @type {[string, number][]} */ ([['wide', 12], ['compact', 4], ['compact', 1]])) {
    const i = mount(), section = fresh(cols), places = resolvePlaces(section, frame);
    i.sync(section, frame);
    i.edit('Row', '2');
    i.edit('Column', String(cols));
    i.edit('Column span', '2');
    i.invalid('Column span', true);
    i.invalid('Column', cols > 1);
    assert.ok(i.disabled(APPLY));
    i.edit('Column span', '1');
    i.invalid('Column span', false);
    i.press(APPLY);
    const op = i.ops[0];
    assert.deepEqual(op.area, [2, cols, 5, cols + 1]);
    assert.deepEqual(op.derived, frame === 'compact' ? places : undefined);
    const after = i.next.layout.frames[frame];
    assert.ok(isPinned(after));
    assert.deepEqual(after.places, { ...places, title: { ...places.title, area: op.area } });
  }
});

test('pins the full suggestion and resets only a pinned non-reference frame', () => {
  const i = mount(), section = fresh(), derived = resolvePlaces(section, 'compact');
  i.sync(section, 'compact', null);
  assert.equal(i.status(), 'Derived frame');
  assert.ok(!i.button(PIN).hidden && !i.disabled(PIN));
  assert.ok(i.button(RESET).hidden && i.disabled(RESET));
  i.press(PIN);
  assert.deepEqual(i.ops, [{ op: 'pin-frame', section: 'story', frame: 'compact',
    pin: { by: 'owner', reason: 'Pin frame' }, places: derived }]);
  i.sync(i.next, 'compact', null);
  assert.equal(i.status(), 'Pinned frame');
  assert.ok(i.button(PIN).hidden && i.disabled(PIN));
  assert.ok(!i.button(RESET).hidden && !i.disabled(RESET));
  i.sync(i.next, 'compact', null, true);
  assert.ok(i.disabled(RESET));
  i.press(RESET);
  i.sync(i.next, 'compact', null);
  i.press(RESET);
  assert.deepEqual(i.ops[1], { op: 'pin-frame', section: 'story', frame: 'compact', pin: null });
  assert.deepEqual(i.next, section);
  i.sync(i.next, 'wide');
  assert.ok(i.button(RESET).hidden && i.disabled(RESET));
  assert.equal(i.ops.length, 2);
});

test('edits media focal points as percentages and commutes with another block’s move', () => {
  const i = mount(), section = fresh(), wide = section.layout.frames.wide;
  i.sync(section);
  i.edit('Row', '3');
  i.press(APPLY);
  const moved = i.next;
  i.sync(section, 'wide', 'photo');
  assert.deepEqual(i.visible(), [...LAYOUT, ...FOCAL]);
  assert.deepEqual(FOCAL.map((label) => i.input(label).value), ['29', '67.5']);
  for (const [label, value] of [[FOCAL[0], '-0.1'], [FOCAL[1], '100.1'], [FOCAL[1], '']]) {
    const before = i.input(label).value;
    i.edit(label, value);
    i.invalid(label, true);
    assert.ok(i.disabled(APPLY));
    i.edit(label, before);
    i.invalid(label, false);
  }
  i.edit(FOCAL[0], '0');
  i.edit(FOCAL[1], '100');
  i.press(APPLY);
  const [move, focal] = i.ops;
  assert.deepEqual(i.ops.slice(1), [{ op: 'place', section: 'story', frame: 'wide', id: 'photo',
    area: wide.places.photo.area, focal: [0, 1] }]);
  assert.deepEqual(roundTrip(i.next, move), roundTrip(moved, focal));
});

test('combines figure focal and geometry edits on both derived and explicitly pinned frames', () => {
  for (const pin of [null, { by: 'owner', reason: 'Keep the chart placement' }]) {
    const i = mount(), section = fresh(), places = resolvePlaces(section, 'compact');
    const compact = section.layout.frames.compact;
    if (pin) Object.assign(compact, { pin, places });
    i.sync(section, 'compact', 'chart');
    assert.deepEqual(FOCAL.map((label) => i.input(label).value), ['50', '50']);
    i.edit('Row', '9');
    i.edit('Layer', '-2');
    i.edit(FOCAL[0], '12.5');
    i.press(APPLY);
    const chart = { area: [9, 1, 12, 5], z: -2, focal: [0.125, 0.5] };
    assert.deepEqual(i.ops, [{ op: 'place', section: 'story', frame: 'compact', id: 'chart',
      ...chart, ...(!pin && { derived: places }) }]);
    assert.deepEqual(i.next.layout.frames.compact, { ...compact, places: { ...places, chart } });
  }
});

test('keeps read-only actions locked and resyncs when a block loses selection', () => {
  const i = mount(), section = fresh();
  i.sync(section, 'compact', 'details');
  i.edit('Row', '8');
  i.sync(structuredClone(section), 'compact', 'details', true);
  assert.equal(i.input('Row').value, '8');
  assert.ok(LAYOUT.every((label) => i.input(label).readOnly));
  for (const label of [APPLY, PIN, RESET]) {
    assert.ok(i.disabled(label));
    i.press(label);
  }
  i.sync(section, 'compact', 'details');
  i.sync(section, 'wide', 'details');
  assert.equal(i.input('Row').value, '10');
  i.edit('Row', '11');
  i.sync(section, 'wide', null);
  assert.ok(i.disabled(APPLY));
  i.press(APPLY);
  assert.deepEqual(i.ops, []);
});
