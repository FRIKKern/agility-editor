import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { applyMoveBlock } from '../ops/move-block.js';
import { applyTurnInto } from '../ops/turn-into.js';
import { createLayersPanel } from './layers-panel.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/move-block.js').MoveBlockOp} MoveBlockOp */
/** @typedef {import('../ops/turn-into.js').TurnIntoOp} TurnIntoOp */

class Part extends EventTarget {
  attributes = new Map();
  /** @type {Part[]} */ children = [];
  /** @type {Part | null} */ parent = null;
  dataset = {};
  textContent = '';
  hidden = false;
  closed = 0;
  /** @type {{ value: string, label: string }[]} */ items = [];
  /** @type {string | null} */ #value = null;

  constructor(tag) { super(); this.tag = tag; }
  get value() { return this.#value; }
  set value(value) { if (!this.hasAttribute('disabled')) this.#value = value; }
  close() { this.closed++; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }

  /** @param {Part} child @param {Part | null} next */
  insertBefore(child, next) {
    child.remove();
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
    child.parent = this;
  }

  remove() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }

  append(...children) { for (const child of children) this.insertBefore(child, null); }
  replaceChildren() { for (const child of [...this.children]) child.remove(); }
}

/** @returns {Section} */
function section() {
  return {
    type: 'section', id: 'section',
    blocks: [
      { id: 'title', type: 'heading', heading: '<Plans & notes>', level: 3,
        binding: { field: 'hero.title', mode: 'text' }, notes: { status: 'draft' } },
      { id: 'photo', type: 'figure', caption: 'Portrait', src: '/portrait.png', alt: 'Portrait' },
      { id: 'legacy', type: 'legacy' },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 12, ref: true, places: {
        photo: { area: [1, 1, 3, 4] }, title: { area: [6, 1, 7, 5] },
      } } },
      relations: [],
    },
  };
}

function setup() {
  const doc = /** @type {Document} */ (/** @type {unknown} */ ({ createElement: (tag) => new Part(tag) }));
  /** @type {string[][]} */ const selections = [];
  /** @type {TurnIntoOp[]} */ const ops = [];
  /** @type {MoveBlockOp[]} */ const moves = [];
  const { panel: root, sync } = createLayersPanel(doc, {
    onSelect: (ids) => selections.push(ids), onOp: (op) => op.op === 'move-block' ? moves.push(op) : ops.push(op),
  });
  const panel = /** @type {Part} */ (/** @type {unknown} */ (root));
  const [list, empty, earlier, later, conversion] = panel.children;
  const [select, turn, losses] = conversion.children;
  return { sync, panel, list, empty, earlier, later, conversion, select, turn, losses, selections, ops, moves };
}

/** @param {Part} button */
function press(button) {
  button.children[0].dispatchEvent(new Event('click'));
}

/** @param {Part} select @param {string | null} value */
async function choose(select, value) {
  select.dispatchEvent(new CustomEvent('valuechange', { detail: { value } }));
  select.value = value;
  await Promise.resolve();
}

/** @param {Section} before @param {TurnIntoOp} op */
function applyConversion(before, op) {
  const { section: after, inverse } = applyTurnInto(before, op);
  deepEqual(validateSection(after), []);
  deepEqual(after.layout, before.layout);
  deepEqual(after.blocks.map(({ id }) => id), before.blocks.map(({ id }) => id));
  deepEqual(applyTurnInto(after, inverse).section, before);
  return after;
}

test('renders layers in reading order with literal labels and selection state', () => {
  const { panel, list, sync } = setup();
  const before = section();
  sync({ section: before, selected: ['legacy', 'title'] });
  equal(panel.getAttribute('aria-label'), 'Layers');
  equal(list.tag, 'ol');
  deepEqual(list.children.map(({ children: [button, detail] }) => {
    const [slot] = button.children;
    equal(button.tag, 'ui-button');
    equal(button.getAttribute('aria-label'), slot.textContent);
    equal(button.hasAttribute('data-selected'), slot.hasAttribute('data-selected'));
    return [button.dataset.blockId, slot.textContent, detail.textContent, slot.getAttribute('aria-current')];
  }), [
    ['title', '<Plans & notes>', ' · heading · doc.hero.title', 'true'],
    ['photo', 'Portrait', ' · figure', null],
    ['legacy', 'legacy', ' · legacy', 'true'],
  ]);
});

test('selects by id in read-only mode, keeps existing rows, and shows an empty state', () => {
  const { list, empty, sync, selections } = setup();
  const before = section();
  sync({ section: before, selected: ['title'] });
  const [title, photo, legacy] = list.children;
  equal(empty.hidden, true);
  press(photo.children[0]);
  sync({ section: before, selected: ['photo'], readOnly: true });
  press(title.children[0]);
  deepEqual(selections, [['photo'], ['title']]);
  deepEqual(list.children, [title, photo, legacy]);
  ok(photo.children[0].children[0].hasAttribute('data-selected'));
  ok(!title.children[0].children[0].hasAttribute('data-selected'));

  const next = section();
  next.blocks = [next.blocks[2], { ...next.blocks[0], heading: 'Updated title', binding: undefined }];
  sync({ section: next });
  deepEqual(list.children, [legacy, title]);
  equal(title.children[0].getAttribute('aria-label'), 'Updated title');
  equal(title.children[1].textContent, ' · heading');
  press(photo.children[0]);
  sync({ section: { ...next, blocks: [] } });
  press(title.children[0]);
  deepEqual(selections, [['photo'], ['title']]);
  deepEqual(list.children, []);
  equal(empty.dataset.slot, 'agility-layers-empty');
  equal(empty.textContent, 'No blocks in this section.');
  equal(empty.hidden, false);
});

test('moves only editable single selections and restores the original order with the inverse', () => {
  const { earlier, later, list, sync, moves } = setup();
  const before = section();
  const selected = ['photo'];
  const buttons = [earlier, later];
  deepEqual(buttons.map((part) => part.getAttribute('aria-label')), ['Move earlier', 'Move later']);
  for (const update of [{ selected: [] }, { selected: ['title', 'photo'] }, { readOnly: true }]) {
    sync({ section: before, selected, ...update });
    for (const part of buttons) {
      ok(part.children[0].hasAttribute('data-disabled'));
      press(part);
    }
  }
  deepEqual(moves, []);
  sync({ section: before, selected });
  const [title, photo, legacy] = list.children;
  for (const [button, to, order] of /** @type {const} */ ([
    [earlier, 0, [photo, title, legacy]], [later, 2, [title, legacy, photo]],
  ])) {
    press(button);
    const op = moves.at(-1);
    deepEqual(op, { op: 'move-block', id: 'photo', to });
    const { section: after, inverse } = applyMoveBlock(before, op);
    deepEqual(validateSection(after), []);
    deepEqual(after.layout, before.layout);
    sync({ section: after, selected });
    deepEqual(list.children, order);
    for (const part of buttons) {
      equal(part.hasAttribute('disabled'), part === button);
      equal(part.children[0].hasAttribute('data-disabled'), part === button);
    }
    press(button);
    const restored = applyMoveBlock(after, inverse).section;
    deepEqual(validateSection(restored), []);
    deepEqual(restored, before);
    sync({ section: restored, selected });
  }
  deepEqual(list.children, [title, photo, legacy]);
  equal(moves.length, 2);
});

test('names conversion controls and previews the losses before converting a heading', async () => {
  const { conversion, select, turn, losses, sync, ops } = setup();
  const before = section();
  sync({ section: before, selected: ['title'] });
  equal(conversion.hidden, false);
  equal(select.tag, 'ui-select');
  const [trigger] = select.children;
  equal(trigger.tag, 'ui-select-trigger');
  for (const part of [select, trigger.children[0]]) equal(part.getAttribute('aria-label'), 'Convert block to');
  equal(turn.getAttribute('aria-label'), 'Turn into');
  equal(select.value, null);
  deepEqual(select.items.map(({ label }) => label), ['Paragraph', 'Quote', 'Callout']);
  equal(losses.getAttribute('aria-live'), 'polite');
  press(turn);
  await choose(select, 'paragraph');
  equal(losses.textContent, 'Converting removes: Level, Notes.');
  press(turn);
  const [op] = ops;
  deepEqual(op, { op: 'turn-into', section: before.id, id: 'title', type: 'paragraph',
    map: { heading: 'text' }, drops: ['level', 'notes'] });
  deepEqual(applyConversion(before, op).blocks[0], {
    id: 'title', type: 'paragraph', text: '<Plans & notes>', binding: before.blocks[0].binding,
  });
  equal(ops.length, 1);
});

test('keeps a choice until the selected block or section changes', async () => {
  const { sync, select, turn, losses, ops } = setup();
  const before = section();
  sync({ section: before, selected: ['title'] });
  await choose(select, 'quote');
  const refreshed = section();
  refreshed.blocks[0].draft = 'Pending';
  sync({ section: refreshed, selected: ['title'] });
  equal(select.value, 'quote');
  press(turn);
  deepEqual(ops[0].drops, ['draft', 'level', 'notes']);
  equal(applyConversion(refreshed, ops[0]).blocks[0].type, 'quote');

  sync({ section: { ...refreshed, id: 'other' }, selected: ['title'] });
  equal(select.value, null);
  press(turn);
  sync({ section: before, selected: ['photo'] });
  equal(select.value, null);
  deepEqual(select.items, [{ value: 'image', label: 'Image' }]);
  await choose(select, 'image');
  equal(losses.textContent, 'Converting removes Caption.');
  press(turn);
  deepEqual(applyConversion(before, ops[1]).blocks[1], {
    id: 'photo', type: 'image', src: '/portrait.png', alt: 'Portrait',
  });
  equal(ops.length, 2);
});

test('locks or hides ineligible conversions', async () => {
  const { conversion, select, sync, turn, ops } = setup();
  const before = section();
  sync({ section: before, selected: ['title'] });
  await choose(select, 'paragraph');
  sync({ section: before, selected: ['title'], readOnly: true });
  equal(conversion.hidden, false);
  ok(select.hasAttribute('disabled'));
  ok(turn.hasAttribute('disabled'));
  press(turn);
  sync({ section: before, selected: ['title'] });
  await choose(select, 'image');
  ok(turn.hasAttribute('disabled'));
  press(turn);
  for (const selected of [[], ['missing'], ['legacy'], ['title', 'photo']]) {
    sync({ section: before, selected });
    equal(conversion.hidden, true);
    deepEqual(select.items, []);
    ok(turn.hasAttribute('disabled'));
    press(turn);
  }
  ok(select.closed > 0);
  deepEqual(ops, []);
});

test('keeps mapped slots and compatible bindings on conversion', async () => {
  const { sync, select, turn, losses, ops } = setup();
  const before = section();
  const body = { text: 'Details' };
  const binding = { field: 'hero.photo', mode: 'media' };
  before.blocks = [
    { id: 'title', type: 'callout', slots: { body, alt: 'Portrait' } },
    { id: 'photo', type: 'figure', binding },
  ];
  sync({ section: before, selected: ['title'] });
  await choose(select, 'cards');
  equal(losses.textContent, 'Converting removes Alt text.');
  press(turn);
  deepEqual([ops[0].map, ops[0].drops], [{ 'slots.body': 'slots.body' }, ['slots.alt']]);
  deepEqual(applyConversion(before, ops[0]).blocks[0], { id: 'title', type: 'cards', slots: { body } });
  sync({ section: before, selected: ['photo'] });
  await choose(select, 'image');
  equal(losses.textContent, '');
  press(turn);
  deepEqual([ops[1].map, ops[1].drops], [{}, []]);
  deepEqual(applyConversion(before, ops[1]).blocks[1], { id: 'photo', type: 'image', binding });
  equal(ops.length, 2);
});
