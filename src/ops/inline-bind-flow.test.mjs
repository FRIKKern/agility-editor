import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldPath, validateBindings } from '../model/binding.js';
import { planInlineBindFlow } from './inline-bind-flow.js';
import { OpRefused } from './place.js';

/** @typedef {Parameters<typeof planInlineBindFlow>[0]} State */
/** @typedef {Parameters<typeof planInlineBindFlow>[2]} Options */
/** @typedef {State['surfaces']['web']['blocks'][number]} Block */
const surfaces = /** @type {const} */ (['web', 'email', 'tui']);

/** @param {Partial<Block>} [block] @returns {State} */
function fixture(block = {}) {
  const section = (id, heading) => ({ id, layout: { id }, blocks: [
    { id: 'selected', type: 'heading', heading, ...structuredClone(block) },
    { id: 'peer', type: 'text', text: 'Other content' },
  ] });
  return { schema: { type: 'page', fields: [] }, doc: {}, surfaces: {
    web: section('wide', 'Source title'), email: section('message', 'Message title'), tui: section('cell', 'Pane'),
  } };
}

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

const refuse = (code) => (error) => error instanceof OpRefused && error.code === code;

test('previews, applies, reverses and replays one creation across Web, Email and TUI', () => {
  const start = fixture();
  start.schema.fields.push({ name: 'existing', type: 'text', title: 'Existing' });
  start.doc.existing = 'Keep this value';
  start.surfaces.web.blocks[1].binding = { field: 'existing', mode: 'text' };
  start.surfaces.tui.blocks.reverse();
  const before = freeze(start);
  const snapshot = structuredClone(before);
  const tx = planInlineBindFlow(before, 'selected');
  const preview = tx.preview();
  const field = { name: 'source_title', type: 'text', title: 'Source title' };
  const binding = { field: field.name, mode: 'text' };
  assert.deepEqual(preview.field, field);
  assert.deepEqual(preview.binding, binding);
  assert.equal(preview.initialValue, 'Source title');
  assert.equal(preview.rollbackVerified, true);
  assert.deepEqual(before, snapshot);

  const after = tx.apply(before);
  assert.deepEqual(after.schema.fields, [...before.schema.fields, field]);
  assert.deepEqual(after.doc, { existing: 'Keep this value', source_title: 'Source title' });
  for (const surface of surfaces) {
    const section = after.surfaces[surface];
    const original = before.surfaces[surface];
    assert.deepEqual(section.blocks.map(({ id }) => id), original.blocks.map(({ id }) => id));
    assert.deepEqual(section.blocks.find(({ id }) => id === 'selected').binding, binding);
    assert.equal(section.blocks.find(({ id }) => id === 'selected').heading,
      original.blocks.find(({ id }) => id === 'selected').heading);
    assert.equal(section.blocks.find(({ id }) => id === 'peer'), original.blocks.find(({ id }) => id === 'peer'));
    assert.equal(section['layout'], original['layout']);
    assert.deepEqual(validateBindings(section, after.doc, after.schema), []);
    assert.equal(preview.surfaces[surface].heading, 'Source title');
    assert.deepEqual(preview.surfaces[surface].binding, binding);
  }
  assert.deepEqual(before, snapshot);
  const restored = tx.inverse(freeze(after));
  assert.deepEqual(restored, before);
  assert.deepEqual(tx.apply(restored), after);
});

/** @type {{ block: Partial<Block>, type: string, slot: string, value: unknown, options?: Options }[]} */
const seeds = [
  { block: { heading: '' }, type: 'text', slot: 'heading', value: '' },
  { block: { type: 'counter', content: 0 }, type: 'number', slot: 'content', value: 0 },
  { block: { type: 'toggle', value: false }, type: 'boolean', slot: 'content', value: false },
  { block: { type: 'button', href: '/article' }, type: 'url', slot: 'href', value: '/article' },
  { block: { type: 'figure', src: '/cover.png', alt: 'A cover' }, type: 'image', slot: 'content',
    value: { src: '/cover.png', alt: 'A cover' } },
  { block: { type: 'paragraph', text: 'Intro' }, options: { type: 'rich-text' }, type: 'portableDoc', slot: 'content',
    value: { blocks: [{ type: 'text', text: 'Intro' }] } },
];

for (const { block, type, slot, value, options } of seeds) {
  test(`seeds and projects ${type} on every surface`, () => {
    const source = fixture(block);
    const tx = planInlineBindFlow(source, 'selected', { label: '  Article  ', ...options });
    const preview = tx.preview();
    const next = tx.apply(source);
    assert.deepEqual(next.schema.fields, [{ name: 'article', type, title: 'Article' }]);
    assert.deepEqual(next.doc, { article: value });
    for (const surface of surfaces) assert.deepEqual(preview.surfaces[surface][slot], value);
    assert.deepEqual(tx.inverse(next), source);
  });
}

test('reserves schema roots, aliases, stored slots, nested bindings and explicit references on all surfaces', () => {
  const before = fixture();
  const aliased = { name: 'other', key: 'cafe_menu_2', title: 'Other', type: /** @type {const} */ ('text') };
  before.schema.fields.push({ name: 'cafe_menu.title', title: 'Title', type: 'text' }, aliased);
  Object.defineProperty(before.doc, 'cafe_menu_3', { get() { assert.fail('read a reserved value'); } });
  before.doc.cafe_menu_4 = undefined;
  before.surfaces.web.blocks[1].binding = { field: 'cafe_menu_5' };
  before.surfaces.email.blocks[1].blocks = [{ id: 'nested', type: 'text', binding: { field: 'cafe_menu_6.copy' } }];
  before.surfaces.tui.blocks[1].intent = { boundFieldRefs: ['cafe_menu_7.copy'] };
  const options = { label: ' Café / Menu! ' };
  const tx = planInlineBindFlow(before, 'selected', options);
  assert.deepEqual(tx.preview(), planInlineBindFlow(before, 'selected', options).preview());
  assert.equal(tx.preview().field.name, 'cafe_menu_8');
  const after = tx.apply(before);
  assert.equal(after.doc.cafe_menu_8, 'Source title');
  assert.deepEqual(Object.getOwnPropertyDescriptor(after.doc, 'cafe_menu_3'),
    Object.getOwnPropertyDescriptor(before.doc, 'cafe_menu_3'));
  assert.deepEqual(tx.inverse(after), before);
  for (const [label, key] of [['12 Sections', 'field_12_sections'], ['constructor', 'field_constructor'],
    ['✨', 'field']]) {
    const { field } = planInlineBindFlow(before, 'selected', { label }).preview();
    assert.deepEqual(fieldPath(field.name), [key]);
  }
});

test('refuses a missing, ambiguous, read-only or bound target in the dry run', () => {
  /** @type {[string, (state: State) => unknown][]} */
  const cases = [
    ['field-state', (state) => delete state.surfaces.email],
    ['block', (state) => state.surfaces.email.blocks.shift()],
    ['block', (state) => state.surfaces.tui.blocks.push(state.surfaces.tui.blocks[0])],
    ['read-only', (state) => state.readOnly = true],
    ['read-only', (state) => state.surfaces.tui['readOnly'] = true],
    ['read-only', (state) => state.surfaces.email.blocks[0].bindable = false],
    ['binding', (state) => state.surfaces.tui.blocks[0].binding = { field: 'existing' }],
    ['schema-data', (state) => state.schema['metadata'] = undefined],
  ];
  for (const [code, conflict] of cases) {
    const state = fixture();
    conflict(state);
    const snapshot = structuredClone(state);
    assert.throws(() => planInlineBindFlow(freeze(state), 'selected'), refuse(code));
    assert.deepEqual(state, snapshot);
  }
});

test('refuses an incompatible later attachment after staging the earlier surfaces', () => {
  const state = fixture();
  state.surfaces.tui.blocks[0].type = 'button';
  const before = structuredClone(state);
  assert.throws(() => planInlineBindFlow(freeze(state), 'selected'), refuse('binding-type'));
  assert.deepEqual(state, before);
  assert.throws(() => planInlineBindFlow(fixture({ type: 'figure' }), 'selected'), refuse('binding-value'));
});

test('rechecks current targets and the reserved key in both preview and apply', () => {
  const original = fixture();
  const tx = planInlineBindFlow(original, 'selected');
  /** @type {[string, (state: State) => unknown][]} */
  const changes = [
    ['field-exists', (state) => state.doc.source_title = 'Competing value'],
    ['field-exists', (state) => state.surfaces.tui.blocks[1].binding = { field: 'source_title.detail' }],
    ['field-exists', (state) => state.schema.fields.push({ name: 'source_title.detail', type: 'text', title: 'New' })],
    ['stale', (state) => state.surfaces.web.blocks[0].heading = 'Edited source'],
    ['stale', (state) => state.surfaces.email.blocks[0].type = 'text'],
    ['stale', (state) => state.surfaces.tui['id'] = 'changed'],
  ];
  for (const [code, change] of changes) {
    const current = structuredClone(original);
    change(current);
    const snapshot = structuredClone(current);
    assert.throws(() => tx.preview(freeze(current)), refuse(code));
    assert.throws(() => tx.apply(current), refuse(code));
    assert.deepEqual(current, snapshot);
  }
  original.surfaces.web.blocks[0].heading = 'Edited in place';
  assert.throws(() => tx.preview(), refuse('stale'));
});

test('keeps independent edits through commit and undo and preserves binding slot presence', () => {
  const original = fixture();
  Object.defineProperty(original.surfaces.email.blocks[0], 'binding', { value: undefined });
  const tx = planInlineBindFlow(original, 'selected');
  const latest = { ...original, doc: { added: 'Concurrent value' }, surfaces: { ...original.surfaces } };
  const after = tx.apply(latest);
  const peer = { id: 'new-peer', type: 'text', text: 'Independent edit' };
  after.surfaces.tui.blocks.push(peer);
  after.schema.fields.push({ name: 'added', type: 'text', title: 'Concurrent declaration' });
  const restored = tx.inverse(after);
  assert.equal(restored.surfaces.tui.blocks.at(-1), peer);
  assert.deepEqual(restored.doc, { added: 'Concurrent value' });
  assert.deepEqual(restored.schema.fields, [{ name: 'added', type: 'text', title: 'Concurrent declaration' }]);
  assert.equal(Object.hasOwn(restored.surfaces.web.blocks[0], 'binding'), false);
  assert.deepEqual(Object.getOwnPropertyDescriptor(restored.surfaces.email.blocks[0], 'binding'),
    Object.getOwnPropertyDescriptor(original.surfaces.email.blocks[0], 'binding'));
  const again = tx.apply(restored);
  assert.deepEqual(again.schema.fields, [...restored.schema.fields, after.schema.fields[0]]);
  assert.deepEqual(again.surfaces, after.surfaces);
});

test('refuses undo after edits to the seeded value, declaration, attachments or a new reference', () => {
  const before = fixture();
  const tx = planInlineBindFlow(before, 'selected');
  /** @type {((state: State) => unknown)[]} */
  const changes = [
    (state) => state.doc.source_title = 'Edited value',
    (state) => state.schema.fields[0].title = 'Edited declaration',
    (state) => state.surfaces.web.blocks[0].binding.fallback = 'Edited fallback',
    (state) => state.surfaces.tui.blocks[0].heading = 'Edited target',
    (state) => state.surfaces.email.blocks[1].binding = { field: 'source_title' },
    (state) => state.surfaces.tui.blocks[1].intent = { boundFieldRefs: ['source_title'] },
  ];
  for (const change of changes) {
    const after = tx.apply(structuredClone(before));
    change(after);
    const snapshot = structuredClone(after);
    assert.throws(() => tx.inverse(freeze(after)), refuse('stale'));
    assert.deepEqual(after, snapshot);
  }
  const after = tx.apply(before);
  assert.deepEqual(tx.inverse(structuredClone(after)), before);
});

test('isolates preview and undo snapshots from later mutations', () => {
  const content = { blocks: [{ type: 'text', text: 'Intro' }] };
  const before = fixture({ type: 'paragraph', content });
  const tx = planInlineBindFlow(before, 'selected', { label: 'Story' });
  const shown = tx.preview();
  const projected = /** @type {typeof content} */ (shown.surfaces.web.content);
  projected.blocks[0].text = 'Preview edit';
  const next = tx.apply(structuredClone(before));
  assert.deepEqual(next.doc.story, content);
  const restored = tx.inverse(next);
  const local = /** @type {typeof content} */ (restored.surfaces.email.blocks[0].content);
  local.blocks[0].text = 'Restored edit';
  assert.throws(() => tx.apply(restored), refuse('stale'));
  assert.deepEqual(tx.inverse(next), before);
});
