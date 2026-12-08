import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { applyTurnInto } from '../ops/turn-into.js';
import { createLayersPanel } from './layers-panel.js';

/** @typedef {import('../model/types.js').Section} Section */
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
  const view = createLayersPanel(doc, { onSelect: (ids) => selections.push(ids), onOp: (op) => ops.push(op) });
  const panel = /** @type {Part} */ (/** @type {unknown} */ (view.panel));
  const [list, earlier, later, conversion] = panel.children;
  const [select, turn, losses] = conversion.children;
  return { ...view, panel, list, earlier, later, conversion, select, turn, losses, selections, ops };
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
  assert.deepEqual(validateSection(after), []);
  assert.deepEqual(after.layout, before.layout);
  assert.deepEqual(after.blocks.map(({ id }) => id), before.blocks.map(({ id }) => id));
  assert.deepEqual(applyTurnInto(after, inverse).section, before);
  return after;
}

test('renders all layers in authored order with literal labels, metadata, and selection state', () => {
  const { panel, list, sync } = setup();
  const before = section();
  sync({ section: before, selected: ['legacy', 'title'] });
  assert.equal(panel.getAttribute('aria-label'), 'Layers');
  assert.equal(list.tag, 'ol');
  assert.deepEqual(list.children.map(({ children: [button, detail] }) => [
    button.tag, button.dataset.blockId, button.getAttribute('aria-label'), button.children[0].textContent,
    detail.textContent, button.children[0].dataset.variant, button.hasAttribute('data-selected'),
    button.getAttribute('aria-current'),
    button.children[0].getAttribute('aria-current'),
  ]), [
    ['ui-button', 'title', '<Plans & notes>', '<Plans & notes>', ' · heading · doc.hero.title',
      'solid', true, 'true', 'true'],
    ['ui-button', 'photo', 'photo', 'photo', ' · figure', undefined, false, null, null],
    ['ui-button', 'legacy', 'legacy', 'legacy', ' · legacy', 'solid', true, 'true', 'true'],
  ]);
  assert.deepEqual(before, section());
});

test('selects a layer by id even in read-only mode and keeps existing nodes on sync', () => {
  const { list, sync, selections } = setup();
  const before = section();
  sync({ section: before, selected: ['title'] });
  const [title, photo, legacy] = list.children;
  press(photo.children[0]);
  sync({ section: before, selected: ['photo'], readOnly: true });
  press(title.children[0]);
  assert.deepEqual(selections, [['photo'], ['title']]);
  assert.deepEqual(list.children, [title, photo, legacy]);
  assert.equal(photo.children[0].getAttribute('aria-current'), 'true');
  assert.equal(title.children[0].getAttribute('aria-current'), null);

  const next = section();
  next.blocks = [next.blocks[2], { ...next.blocks[0], heading: 'Updated title', binding: undefined }];
  sync({ section: next });
  assert.deepEqual(list.children, [legacy, title]);
  assert.equal(title.children[0].getAttribute('aria-label'), 'Updated title');
  assert.equal(title.children[1].textContent, ' · heading');
  press(photo.children[0]);
  sync({ section: null });
  press(title.children[0]);
  assert.deepEqual(selections, [['photo'], ['title']]);
  assert.deepEqual(list.children, []);
});

test('reorder controls stay disabled while applyOp has no reading-order operation', () => {
  const { earlier, later, sync, ops } = setup();
  const before = section();
  assert.deepEqual([earlier, later].map((button) => button.getAttribute('aria-label')), ['Move earlier', 'Move later']);
  for (const selected of [[], ['title'], ['photo'], ['legacy'], ['title', 'photo']]) {
    for (const readOnly of [false, true]) {
      sync({ section: before, selected, readOnly });
      for (const button of [earlier, later]) {
        assert.equal(button.tag, 'ui-button');
        assert.ok(button.hasAttribute('disabled'));
        assert.ok(button.children[0].hasAttribute('data-disabled'));
        press(button);
      }
    }
  }
  assert.deepEqual(ops, []);
});

test('offers named BarkUI conversion controls and applies each offered heading conversion with an exact ledger',
  async () => {
    const { conversion, select, turn, losses, sync, ops } = setup();
    const before = section();
    sync({ section: before, selected: ['title'] });
    assert.equal(conversion.hidden, false);
    assert.equal(select.tag, 'ui-select');
    assert.equal(select.getAttribute('aria-label'), 'Target block type');
    const [trigger] = select.children;
    assert.equal(trigger.tag, 'ui-select-trigger');
    assert.equal(trigger.children[0].getAttribute('aria-label'), 'Target block type');
    assert.equal(turn.getAttribute('aria-label'), 'Turn into');
    assert.equal(select.value, null);
    assert.deepEqual(select.items, ['paragraph', 'quote', 'callout'].map((type) => ({ value: type, label: type })));
    press(turn);
    assert.deepEqual(ops, []);

    for (const [index, { value: type }] of select.items.entries()) {
      await choose(select, type);
      assert.equal(turn.hasAttribute('disabled'), false);
      assert.equal(losses.getAttribute('aria-live'), 'polite');
      assert.equal(losses.textContent, 'Fields to remove: level, notes');
      press(turn);
      const op = ops[index];
      assert.deepEqual(op, { op: 'turn-into', section: before.id, id: 'title', type,
        map: { heading: 'text' }, drops: ['level', 'notes'] });
      assert.deepEqual(applyConversion(before, op).blocks[0], {
        id: 'title', type, text: '<Plans & notes>', binding: before.blocks[0].binding,
      });
    }
    assert.equal(ops.length, 3);
    assert.deepEqual(before, section());
  });

test('keeps a valid choice on refresh and clears it when switching blocks or sections', async () => {
  const { sync, select, turn, ops } = setup();
  const before = section();
  sync({ section: before, selected: ['title'] });
  await choose(select, 'quote');
  const refreshed = section();
  refreshed.blocks[0].draft = 'Pending';
  sync({ section: refreshed, selected: ['title'] });
  assert.equal(select.value, 'quote');
  press(turn);
  assert.deepEqual(ops[0].drops, ['draft', 'level', 'notes']);
  assert.equal(applyConversion(refreshed, ops[0]).blocks[0].type, 'quote');

  sync({ section: { ...refreshed, id: 'other' }, selected: ['title'] });
  assert.equal(select.value, null);
  press(turn);
  sync({ section: before, selected: ['photo'] });
  assert.equal(select.value, null);
  assert.deepEqual(select.items, [{ value: 'image', label: 'image' }]);
  await choose(select, 'image');
  press(turn);
  assert.deepEqual(applyConversion(before, ops[1]).blocks[1], {
    id: 'photo', type: 'image', src: '/portrait.png', alt: 'Portrait',
  });
  assert.equal(ops.length, 2);
});

test('locks or hides conversion for read-only, unknown targets, and missing or multiple blocks', async () => {
  const { conversion, select, sync, turn, ops } = setup();
  const before = section();
  sync({ section: before, selected: ['title'] });
  await choose(select, 'paragraph');
  sync({ section: before, selected: ['title'], readOnly: true });
  assert.equal(conversion.hidden, false);
  assert.ok(select.hasAttribute('disabled'));
  assert.ok(turn.hasAttribute('disabled'));
  press(turn);
  sync({ section: before, selected: ['title'] });
  await choose(select, 'image');
  assert.ok(turn.hasAttribute('disabled'));
  press(turn);
  for (const selected of [[], ['missing'], ['legacy'], ['title', 'photo']]) {
    sync({ section: before, selected });
    assert.equal(conversion.hidden, true);
    assert.deepEqual(select.items, []);
    assert.ok(turn.hasAttribute('disabled'));
    press(turn);
  }
  assert.ok(select.closed > 0);
  assert.deepEqual(ops, []);
});

test('converts nested shared fields and carries compatible bindings without a field mapping', async () => {
  const { sync, select, turn, ops } = setup();
  const before = section();
  const body = { text: 'Details' };
  const binding = { field: 'hero.photo', mode: 'media' };
  before.blocks = [
    { id: 'title', type: 'callout', slots: { body, summary: 'Short version' } },
    { id: 'photo', type: 'figure', binding },
  ];
  sync({ section: before, selected: ['title'] });
  await choose(select, 'cards');
  press(turn);
  assert.deepEqual(ops[0].map, { 'slots.body': 'slots.body' });
  assert.deepEqual(ops[0].drops, ['slots.summary']);
  assert.deepEqual(applyConversion(before, ops[0]).blocks[0], { id: 'title', type: 'cards', slots: { body } });
  sync({ section: before, selected: ['photo'] });
  await choose(select, 'image');
  press(turn);
  assert.deepEqual(ops[1].map, {});
  assert.deepEqual(ops[1].drops, []);
  assert.deepEqual(applyConversion(before, ops[1]).blocks[1], { id: 'photo', type: 'image', binding });
  assert.equal(ops.length, 2);
});
