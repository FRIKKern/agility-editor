import assert from 'node:assert/strict';
import test from 'node:test';
import { applySchemaMigration, createFieldFromBlock, diffFieldSchemas, planSchemaMigration } from './field-schema.js';

/** @typedef {import('../model/binding.js').FieldSchema['type']} FieldType */
/** @param {string} name @param {FieldType} type */
const field = (name, type = 'string') => ({ name, type, title: name });
const schema = (...fields) => ({ type: 'page', fields });

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('creates a required field from local content', () => {
  const before = freeze(schema());
  const blocks = freeze([{ id: 'heading', type: 'heading', heading: 'Good morning', level: 2 }]);
  const plan = createFieldFromBlock(before, blocks, 'heading', { ...field('header.title'), required: true });
  assert.deepEqual(plan.changes, [{ kind: 'added', field: 'header.title', to: 'header.title' }]);
  const result = applySchemaMigration(before, blocks, plan);
  assert.equal(result.schema.fields[0].default, 'Good morning');
  assert.equal(result.schema.fields[0].required, true);
  assert.deepEqual(result.docBlocks[0], { ...blocks[0], binding: { field: 'header.title' } });
  assert.throws(() => createFieldFromBlock(before, blocks, 'heading', field('cover', 'image')));
  assert.throws(() => createFieldFromBlock(result.schema, result.docBlocks, 'heading', field('alias')),
    { code: 'create-field' });
});

test('sorts changes and renames bindings across frames', () => {
  const before = schema(field('obsolete'), field('hero.title'), field('count', 'number'));
  const after = schema(
    { ...field('count', 'number'), required: true },
    field('published', 'boolean'),
    field('hero.heading', 'text'),
  );
  const frame = (area) => ({ places: { a: { area } } });
  const layout = { mode: 'place', frames: { wide: frame([1, 1, 3, 5]), compact: frame([2, 1, 4, 3]) } };
  const blocks = freeze([
    { id: 'z', type: 'text', text: 'Local', binding: { field: 'hero.title' } },
    { id: 'section', type: 'section', layout, blocks: [
      { id: 'a', type: 'heading', heading: 'Title', binding: { field: 'hero.title', fallback: '', mode: 'text' } },
      { id: 'b', type: 'counter', content: 2, binding: { field: 'count' } },
    ] },
  ]);
  const renames = { 'hero.title': 'hero.heading' };
  const diff = diffFieldSchemas(before, after, blocks, renames);
  assert.deepEqual(diff.changes.map(({ field, kind }) => [field, kind]), [
    ['count', 'constraint-tightened'], ['hero.title', 'renamed'], ['hero.title', 'type-changed'],
    ['obsolete', 'removed'], ['published', 'added'],
  ]);
  assert.deepEqual(diff.impacts.map(({ blockId, to, status }) => [blockId, to, status]), [
    ['a', 'hero.heading', 'retained'], ['b', 'count', 'retained'], ['z', 'hero.heading', 'retained'],
  ]);
  const reordered = schema(...after.fields.toReversed());
  assert.deepEqual(diffFieldSchemas(before, reordered, blocks.toReversed(), renames), diff);
  assert.ok(diffFieldSchemas(before, after, blocks).changes.some(({ kind, field }) =>
    kind === 'removed' && field === 'hero.title'));

  const plan = planSchemaMigration(before, after, blocks, { renames });
  const result = applySchemaMigration(before, blocks, plan);
  assert.deepEqual(result.docBlocks[0].binding, { field: 'hero.heading' });
  assert.deepEqual(result.docBlocks[1].blocks[0].binding, { field: 'hero.heading', fallback: '', mode: 'text' });
  assert.equal(result.docBlocks[1].blocks[1], blocks[1].blocks[1]);
  assert.equal(result.docBlocks[1].layout, layout);
});

test('rejects ambiguous renames and ids', () => {
  const before = schema(field('a'), field('b'));
  const after = schema(field('c'));
  for (const renames of [{ a: 'c', b: 'c' }, { a: 'b', b: 'a' }, { a: 'missing' }, { missing: 'c' }]) {
    assert.throws(() => diffFieldSchemas(before, after, [], renames), { code: 'rename' });
  }
  const block = { id: 'same', type: 'text', binding: { field: 'a' } };
  assert.throws(() => diffFieldSchemas(before, after, [block, block]), { code: 'block-id' });
  assert.throws(() => diffFieldSchemas(before, after, [{ ...block, binding: { field: 'missing' } }]),
    { code: 'binding-field' });
});

test('removal requires a decision for every binding', () => {
  const before = schema(field('headline'), field('summary'));
  const after = schema(field('summary'));
  const blocks = [
    { id: 'a', type: 'heading', heading: 'Local', binding: { field: 'headline', fallback: 'Fallback' } },
    { id: 'b', type: 'heading', heading: 'Other', binding: { field: 'headline' } },
  ];
  const detach = { blockId: 'a', from: 'headline', to: null };
  const move = { blockId: 'b', from: 'headline', to: 'summary' };
  assert.deepEqual(diffFieldSchemas(before, after, blocks).impacts.map(({ status }) => status),
    ['needs-decision', 'needs-decision']);
  for (const ledger of [[], [detach]]) {
    assert.throws(() => planSchemaMigration(before, after, blocks, { ledger }), { code: 'orphan-binding' });
  }
  for (const ledger of [[detach, detach], [{ ...move, from: 'summary' }], [{ ...move, to: 'missing' }]]) {
    assert.throws(() => planSchemaMigration(before, after, blocks, { ledger }), { code: 'ledger' });
  }
  const plan = planSchemaMigration(before, after, blocks, { ledger: [move, detach] });
  const result = applySchemaMigration(before, blocks, plan);
  assert.deepEqual(result.docBlocks, [
    { id: 'a', type: 'heading', heading: 'Fallback', text: 'Fallback', content: 'Fallback' },
    { ...blocks[1], binding: { field: 'summary' } },
  ]);
  assert.deepEqual(plan.impacts.map(({ to, status }) => [to, status]), [[null, 'unbound'], ['summary', 'retained']]);
});

test('requires decisions for incompatible changes', () => {
  const before = schema(field('score', 'number'));
  const blocks = [{ id: 'a', type: 'counter', content: 2, binding: { field: 'score', mode: 'value' } }];
  const changed = schema(field('score', 'boolean'));
  const tight = schema({ ...field('score', 'number'), constraints: { min: 4 } });
  for (const after of [changed, tight]) {
    assert.throws(() => planSchemaMigration(before, after, blocks), { code: 'orphan-binding' });
    const to = { blockId: 'a', from: 'score', to: 'score' };
    assert.throws(() => planSchemaMigration(before, after, blocks, { ledger: [to] }), { code: 'ledger' });
    const value = after === changed ? false : 4;
    const plan = planSchemaMigration(before, after, blocks, { ledger: [{ ...to, value }] });
    assert.equal(applySchemaMigration(before, blocks, plan).docBlocks[0].content, value);
  }
});

test('refuses stale and incomplete plans atomically', () => {
  const before = freeze(schema(field('a'), field('b')));
  const after = schema(field('c'));
  const blocks = freeze([
    { id: 'x', type: 'heading', heading: 'Title', binding: { field: 'a' } },
    { id: 'y', type: 'text', text: 'Other', binding: { field: 'b' } },
  ]);
  const snapshot = structuredClone({ before, blocks });
  const opts = { renames: { a: 'c' }, ledger: [{ blockId: 'y', from: 'b', to: null }] };
  const plan = planSchemaMigration(before, after, blocks, opts);
  opts.ledger.pop();
  after.fields[0].name = 'newName';
  const invalid = structuredClone(plan);
  invalid.opts.ledger = [];
  assert.throws(() => applySchemaMigration(before, blocks, invalid), { code: 'orphan-binding' });
  assert.throws(() => applySchemaMigration(before, [...blocks, { id: 'z', type: 'text' }], plan),
    { code: 'stale-plan' });
  assert.throws(() => applySchemaMigration(schema(...before.fields.toReversed()), blocks, plan),
    { code: 'stale-plan' });
  assert.deepEqual({ before, blocks }, snapshot);
  const result = applySchemaMigration(before, blocks, freeze(plan));
  assert.equal(result.docBlocks[0].binding.field, 'c');
  assert.equal(result.docBlocks[1].text, 'Other');
  result.schema.fields[0].title = 'New title';
  assert.equal(plan.after.fields[0].title, 'c');
});
