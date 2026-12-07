import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldPath, projectBlock, validateBindings } from '../model/binding.js';
import { applyFieldCreation, planFieldCreation, undoFieldCreation } from './field-create.js';

/** @param {Record<string, unknown>} block @returns {import('./binding.js').BindingState} */
function fixture(block) {
  const section = { id: 'canvas', layout: { mode: 'place' }, blocks: [{ id: 'selected', type: 'text', ...block }] };
  return {
    section,
    schema: { type: 'page', fields: [] },
    doc: {},
  };
}

const rich = { blocks: [{ type: 'text', text: 'Story', marks: ['em'] }] };
const image = { src: '/cover.png', alt: 'A cover' };

test('infers each canvas field type and seeds its corresponding schema type and binding mode', () => {
  const examples = [
    { block: { type: 'heading', heading: 'Hello', text: 'Old' }, type: 'text', schema: 'text', mode: 'text',
      seed: 'Hello', key: 'hello', slot: 'heading' },
    { block: { type: 'paragraph', text: 'Preview', content: rich }, type: 'rich-text', schema: 'portableDoc',
      mode: 'rich', seed: rich, key: 'preview', slot: 'content' },
    { block: { type: 'action', label: 'Read more', href: '/story' }, type: 'url', schema: 'url', mode: 'link',
      seed: '/story', key: 'read_more', slot: 'href' },
    { block: { type: 'figure', ...image, caption: 'Page cover' }, type: 'media', schema: 'image', mode: 'media',
      seed: image, key: 'a_cover', slot: 'content' },
    { block: { type: 'metric', content: 0 }, type: 'number', schema: 'number', mode: 'value',
      seed: 0, key: 'metric', slot: 'content' },
    { block: { type: 'toggle', value: false, text: 'Enabled' }, type: 'boolean', schema: 'boolean', mode: 'value',
      seed: false, key: 'enabled', slot: 'content' },
  ];
  for (const { block, type, schema, mode, seed, key, slot } of examples) {
    const before = fixture(block);
    const plan = planFieldCreation(before, 'selected');
    assert.deepEqual(planFieldCreation(before, 'selected'), plan);
    assert.equal(plan.type, type);
    assert.equal(plan.field.type, schema);
    assert.equal(plan.field.name, key);
    assert.deepEqual(plan.binding, { field: key, mode });
    assert.deepEqual(plan.initialValue, seed);
    const { state } = applyFieldCreation(before, plan);
    assert.deepEqual(state.schema.fields, [plan.field]);
    assert.deepEqual(state.doc, { [key]: seed });
    assert.deepEqual(state.section.blocks[0].binding, plan.binding);
    assert.deepEqual(projectBlock(state.section.blocks[0], state.doc)[slot], seed);
    assert.deepEqual(validateBindings(state.section, state.doc, state.schema), []);
    if (seed && typeof seed === 'object') assert.notStrictEqual(state.doc[key], plan.initialValue);
  }
});

test('keeps literal text, recognizes typed content on custom blocks and honors compatible overrides', () => {
  const text = fixture({ type: 'paragraph', text: 'https://example.test/' });
  const richPlan = planFieldCreation(text, 'selected', { label: ' Article body ', type: 'rich-text' });
  assert.equal(planFieldCreation(text, 'selected').type, 'text');
  assert.equal(richPlan.field.title, 'Article body');
  assert.deepEqual(richPlan.initialValue, { blocks: [{ type: 'text', text: 'https://example.test/' }] });
  assert.equal(planFieldCreation(fixture({ type: 'heading', heading: '' }), 'selected').initialValue, '');
  const metric = fixture({ type: 'custom', content: '1.5e2' });
  assert.equal(planFieldCreation(metric, 'selected').initialValue, '1.5e2');
  assert.equal(planFieldCreation(metric, 'selected', { type: 'number' }).initialValue, 150);
  const flag = fixture({ type: 'custom', content: 'false' });
  assert.equal(planFieldCreation(flag, 'selected', { type: 'boolean' }).initialValue, false);
  const link = fixture({ type: 'custom', content: '/here' });
  assert.equal(planFieldCreation(link, 'selected').type, 'url');
  const media = fixture({ type: 'custom', content: image });
  const plan = planFieldCreation(media, 'selected');
  assert.equal(plan.type, 'media');
  assert.notStrictEqual(plan.initialValue, media.section.blocks[0].content);
  const { state } = applyFieldCreation(media, plan);
  assert.equal(projectBlock(state.section.blocks[0], state.doc).src, image.src);
});

test('uses a safe deterministic key across schema paths, field keys, doc slots and existing bindings', () => {
  const before = fixture({ type: 'heading', label: 'Café / Menu!', heading: 'Original' });
  before.schema.fields.push({ name: 'cafe_menu.title', title: 'Nested', type: 'text' });
  const keyed = { name: 'other', key: 'cafe_menu_2', title: 'Other', type: /** @type {const} */ ('text') };
  before.schema.fields.push(keyed);
  Object.defineProperty(before.doc, 'cafe_menu_3', { get() { assert.fail('getter was called'); } });
  before.doc.cafe_menu_4 = undefined;
  before.section.blocks.push({ id: 'peer', type: 'text', binding: { field: 'cafe_menu_5.caption' } });
  const plan = planFieldCreation(before, 'selected');
  assert.equal(plan.field.name, 'cafe_menu_6');
  const { state } = applyFieldCreation(before, plan);
  assert.equal(state.doc.cafe_menu_6, 'Original');
  assert.equal(Object.hasOwn(state.doc, 'cafe_menu_4'), true);
  assert.deepEqual(Object.getOwnPropertyDescriptor(state.doc, 'cafe_menu_3'),
    Object.getOwnPropertyDescriptor(before.doc, 'cafe_menu_3'));
  for (const [label, key] of [['12 Choices', 'field_12_choices'], ['constructor', 'field_constructor'],
    ['prototype', 'field_prototype'], ['✨', 'field']]) {
    const { field } = planFieldCreation(before, 'selected', { label });
    assert.equal(field.name, key);
    assert.deepEqual(fieldPath(field.name), [key]);
  }
});

test('registers, seeds and binds atomically, then restores the same slots in one undo and redo', () => {
  const before = fixture({ type: 'paragraph', content: rich, binding: undefined });
  before.section.blocks.push({ id: 'peer', type: 'text', text: 'Independent' });
  before.doc.kept = { value: 'Original' };
  before.schema.fields.push({ name: 'kept.value', type: 'text', title: 'Keep' });
  const snapshot = structuredClone(before);
  Object.freeze(before.section.blocks[0]);
  Object.freeze(before.section.blocks);
  Object.freeze(before.doc);
  Object.freeze(before.schema.fields);
  const plan = planFieldCreation(before, 'selected', { label: 'Story' });
  const done = applyFieldCreation(before, plan);
  assert.equal(done.state.doc.kept, before.doc.kept);
  assert.equal(done.state.section.blocks[1], before.section.blocks[1]);
  assert.equal(done.state.section['layout'], before.section['layout']);
  assert.deepEqual(done.state.doc.story, rich);
  assert.deepEqual(before, snapshot);

  const clonedSection = { ...done.state, section: structuredClone(done.state.section) };
  const undone = undoFieldCreation(clonedSection, done.inverse);
  assert.deepEqual(undone.state, before);
  assert.equal(undone.state.section.blocks[0], before.section.blocks[0]);
  assert.equal(Object.hasOwn(undone.state.doc, 'story'), false);
  assert.deepEqual(applyFieldCreation(undone.state, undone.inverse).state, done.state);
});

test('refuses missing, ambiguous, locked, bound or invalid targets and overrides', () => {
  const before = fixture({ type: 'heading', heading: 'Title' });
  const snapshot = structuredClone(before);
  assert.throws(() => planFieldCreation(before, 'missing'), { code: 'block' });
  assert.throws(() => planFieldCreation(before, 'selected', { label: ' ' }), { code: 'field-label' });
  assert.throws(() => planFieldCreation(before, 'selected', { type: 'number' }), { code: 'binding-type' });
  const duplicate = { ...before.section, blocks: [before.section.blocks[0], before.section.blocks[0]] };
  assert.throws(() => planFieldCreation({ ...before, section: duplicate }, 'selected'), { code: 'block' });
  assert.deepEqual(before, snapshot);

  const cases = [
    { block: { text: 'Locked', locked: true }, code: 'read-only' },
    { block: { text: 'Bound', binding: { field: 'old' } }, code: 'binding' },
    { block: { type: 'button', href: 'javascript:ignored()' }, code: 'binding-value' },
    { block: { type: 'image', caption: 'No source' }, code: 'binding-value' },
    { block: { type: 'number', content: Infinity }, code: 'binding-value' },
    { block: { type: 'cards', text: 'Container' }, code: 'binding-type' },
    { block: { type: 'paragraph', content: { blocks: [{ fn() {} }] } }, code: 'binding-value' },
  ];
  for (const { block, code } of cases) {
    const state = fixture(block);
    assert.throws(() => planFieldCreation(state, 'selected'), { code });
    assert.deepEqual(state.doc, {});
    assert.deepEqual(state.schema.fields, []);
  }
});

test('stale plans and inverses refuse changed slots without affecting unrelated edits', () => {
  const before = fixture({ type: 'heading', heading: 'Title' });
  const plan = planFieldCreation(before, 'selected');
  const occupied = { ...before, doc: { title: 'Concurrent value' } };
  assert.throws(() => applyFieldCreation(occupied, plan), { code: 'field-exists' });
  assert.deepEqual(occupied.doc, { title: 'Concurrent value' });
  const changed = fixture({ type: 'heading', heading: 'New title' });
  assert.throws(() => applyFieldCreation(changed, plan), { code: 'stale' });

  const done = applyFieldCreation(before, plan);
  assert.throws(() => applyFieldCreation(done.state, plan), { code: 'binding' });
  const edited = { ...done.state, doc: { ...done.state.doc, title: 'Edited' } };
  assert.throws(() => undoFieldCreation(edited, done.inverse), { code: 'stale' });
  assert.equal(edited.doc.title, 'Edited');
  const peer = { type: 'text', id: 'peer', binding: { field: 'title' } };
  const section = { ...done.state.section, blocks: [...done.state.section.blocks, peer] };
  assert.throws(() => undoFieldCreation({ ...done.state, section }, done.inverse), { code: 'stale' });
  const unrelated = { ...done.state, doc: { ...done.state.doc, other: 'Keep' } };
  const undone = applyFieldCreation(unrelated, done.inverse);
  assert.deepEqual(undone.state.doc, { other: 'Keep' });
  assert.deepEqual(undone.state.schema, before.schema);
  assert.deepEqual(undone.state.section, before.section);
});
