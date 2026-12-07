import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBulkFieldEdit, planBulkFieldEdit, rollbackBulkFieldEdit } from './field-bulk.js';
import { transformWebToMail } from './mail-transform.js';
import { transformWebToTui } from './tui-transform.js';

/** @typedef {import('./field-bulk.js').FieldEdit} FieldEdit */

const heading = (id) => ({ id, type: 'heading', binding: { field: 'story.title' } });
const ref = (id, ...boundFieldRefs) => ({ id, type: 'field-bound', intent: { boundFieldRefs } });

function fixture() {
  return {
    doc: { story: { title: '  Old Old  ', summary: '  Summary  ' }, offer: { count: 2 }, visible: true },
    schema: { type: 'page', fields: /** @satisfies {import('./field-schema.js').DynamicField[]} */ ([
      { name: 'story.title', type: 'text', title: 'Title', constraints: { minLength: 3, maxLength: 24 } },
      { name: 'story.summary', type: 'string', title: 'Summary' },
      { name: 'offer.count', type: 'number', title: 'Count', constraints: { min: 0, max: 10 } },
      { name: 'visible', type: 'boolean', title: 'Visible' },
      { name: 'new.first', type: 'text', title: 'First' },
      { name: 'new.second', type: 'text', title: 'Second' },
      { name: 'image', type: 'image', title: 'Image' },
      { name: 'article', type: 'portableDoc', title: 'Article' },
      { name: 'link', type: 'url', title: 'Link' },
    ]) },
    surfaces: {
      tui: { blocks: [ref('pane', 'story.title')] },
      mail: { blocks: [ref('card', 'story.title', 'offer.count')] },
      web: { blocks: [heading('z'), {
        id: 'parent', type: 'section', blocks: [{ ...heading('a'), intent: { boundFieldRefs: ['story.title'] } }],
      }] },
    },
  };
}

test('previews transformations and deduplicates canonical targets', () => {
  const state = fixture();
  /** @type {FieldEdit[]} */ const edits = [
    { field: 'story.title', transform: { op: 'replace', from: 'Old', to: '$&' } },
    { field: 'story.summary', transform: { op: 'trim' } },
    { field: 'offer.count', expected: 2, transform: { op: 'add', amount: 3 } },
  ];
  const plan = planBulkFieldEdit(state, edits);
  assert.deepEqual(plan.changes, planBulkFieldEdit(state, [...edits].reverse()).changes);
  assert.deepEqual(plan.changes.map(({ field, before, after }) => [field, before, after]), [
    ['offer.count', 2, 5], ['story.summary', '  Summary  ', 'Summary'], ['story.title', '  Old Old  ', '  $& $&  '],
  ]);
  assert.deepEqual(plan.changes[2].targets.map(({ surface, blockId }) => [surface, blockId]), [
    ['web', 'a'], ['web', 'z'], ['email', 'card'], ['tui', 'pane'],
  ]);
  const { mail, ...surfaces } = state.surfaces;
  const canonical = { ...state, surfaces: { ...surfaces, email: mail } };
  assert.deepEqual(plan.changes, planBulkFieldEdit(canonical, edits).changes);
  assert.deepEqual(state, fixture());
});

test('lists binding targets in native surface projections', () => {
  const { doc, schema } = fixture();
  const web = { id: 'page', type: /** @type {const} */ ('section'), blocks: [heading('hero')] };
  const surfaces = { web, email: transformWebToMail(web, { doc, schema }), tui: transformWebToTui(web) };
  const { changes } = planBulkFieldEdit({ doc, schema, surfaces }, [{ field: 'story.title', value: 'New' }]);
  assert.deepEqual(changes[0].targets.map(({ surface, blockId }) => [surface, blockId]),
    [['web', 'hero'], ['email', 'hero'], ['tui', 'hero']]);
});

test('applies a bulk plan once without mutating the source', () => {
  const state = fixture();
  Object.freeze(state.doc.story);
  Object.freeze(state.doc);
  Object.freeze(state);
  const edits = Object.freeze([{ field: 'story.title', value: 'New' }, { field: 'visible', value: false }]);
  const plan = planBulkFieldEdit(state, edits);
  const { state: next, ledger } = applyBulkFieldEdit(state, plan);
  assert.deepEqual(next.doc, { story: { title: 'New', summary: '  Summary  ' }, offer: { count: 2 }, visible: false });
  assert.equal(next.surfaces, state.surfaces);
  assert.ok(Object.isFrozen(next.doc.story));
  assert.throws(() => applyBulkFieldEdit(next, plan), { code: 'stale' });
  const restored = rollbackBulkFieldEdit(next, ledger);
  assert.deepEqual(restored, state);
  assert.deepEqual(Object.getOwnPropertyDescriptors(restored.doc.story),
    Object.getOwnPropertyDescriptors(state.doc.story));
});

test('restores missing and nullish parents after sibling writes', () => {
  for (const parent of [{}, { new: undefined }, { new: null }, { new: { first: undefined } }]) {
    const source = fixture();
    const doc = Object.assign(Object.create(null), source.doc, parent);
    const state = { ...source, doc };
    const plan = planBulkFieldEdit(state, [
      { field: 'new.second', value: 'Second' }, { field: 'new.first', expected: undefined, value: 'First' },
    ]);
    assert.deepEqual(plan.changes.map(({ present }) => present), [Object.hasOwn(parent.new ?? {}, 'first'), false]);
    const { state: next, ledger } = applyBulkFieldEdit(state, plan);
    assert.deepEqual(next.doc.new, { first: 'First', second: 'Second' });
    const restored = rollbackBulkFieldEdit(next, ledger);
    assert.equal(Object.getPrototypeOf(restored.doc), null);
    assert.deepEqual(Object.getOwnPropertyDescriptors(restored.doc), Object.getOwnPropertyDescriptors(doc));
  }
});

test('restores signed zero and hidden descriptors alongside newer edits', () => {
  const state = fixture();
  Object.defineProperty(state.doc.offer, 'count', { value: -0, enumerable: false, writable: false });
  const plan = planBulkFieldEdit(state, [{ field: 'offer.count', value: 0 }, { field: 'story.title', value: 'New' }]);
  const result = applyBulkFieldEdit(state, plan);
  assert.equal(result.state.doc.offer.count, 0);
  const current = { ...result.state, doc: {
    ...result.state.doc, visible: false, story: { ...result.state.doc.story, summary: 'New summary' },
  } };
  const restored = rollbackBulkFieldEdit(current, result.ledger);
  assert.equal(restored.doc.story.summary, 'New summary');
  assert.equal(restored.doc.visible, false);
  assert.deepEqual(Object.getOwnPropertyDescriptor(restored.doc.offer, 'count'),
    Object.getOwnPropertyDescriptor(state.doc.offer, 'count'));
});

test('rollback is atomic when a created parent has changed', () => {
  const state = fixture();
  const plan = planBulkFieldEdit(state, [
    { field: 'new.first', value: 'First' }, { field: 'story.title', value: 'New' },
  ]);
  const result = applyBulkFieldEdit(state, plan);
  const current = { ...result.state, doc: {
    ...result.state.doc, new: { first: 'First', second: 'Added later' },
  } };
  assert.throws(() => rollbackBulkFieldEdit(current, result.ledger), { code: 'stale' });
  assert.equal(current.doc.story.title, 'New');
  assert.deepEqual(current.doc.new, { first: 'First', second: 'Added later' });
  assert.throws(() => rollbackBulkFieldEdit(result.state, { ...result.ledger }), { code: 'field-ledger' });
});

test('apply rechecks values, schema and targets', () => {
  const state = fixture();
  const plan = planBulkFieldEdit(state, [{ field: 'offer.count', value: 5 }, { field: 'story.title', value: 'New' }]);
  const newer = fixture();
  const apply = () => applyBulkFieldEdit(newer, plan);
  newer.doc.story.title = 'Concurrent title';
  assert.throws(apply, { code: 'stale' });
  assert.equal(newer.doc.offer.count, 2);
  newer.doc.story.title = state.doc.story.title;
  newer.schema.fields[0].constraints.maxLength = 25;
  assert.throws(apply, { code: 'stale' });
  newer.schema.fields[0].constraints.maxLength = 24;
  newer.surfaces.web.blocks.push(heading('new-target'));
  assert.throws(apply, { code: 'stale' });
  newer.surfaces.web.blocks.pop();
  newer.doc.visible = false;
  assert.equal(apply().state.doc.visible, false);
  assert.throws(() => applyBulkFieldEdit(newer, { ...plan }), { code: 'field-plan' });
});

test('refuses conflicting and invalid edits at preview', () => {
  const state = fixture();
  /** @type {[FieldEdit[], string][]} */ const cases = [
    [[], 'field-edits'],
    [[{ field: 'story.title', value: 'New' }, { field: 'story.title', value: 'Other' }], 'field-conflict'],
    [[{ field: 'story.__proto__.x', value: 'New' }], 'binding-path'],
    [[{ field: 'constructor.prototype.x', value: 'New' }], 'binding-path'],
    [[{ field: 'missing', value: 'New' }], 'binding-field'],
    [[{ field: 'offer.count', expected: 4, value: 5 }], 'field-conflict'],
    [[{ field: 'offer.count', value: '4' }], 'binding-value'],
    [[{ field: 'offer.count', transform: { op: 'add', amount: 10 } }], 'field-constraints'],
    [[{ field: 'story.title', value: 'x' }], 'field-constraints'],
    [[{ field: 'link', value: 'javascript:void(0)' }], 'binding-value'],
    [[{ field: 'visible', transform: { op: 'trim' } }], 'field-transform'],
  ];
  for (const [edits, code] of cases) assert.throws(() => planBulkFieldEdit(state, edits), { code });
  const setTitle = (input) => planBulkFieldEdit(input, [{ field: 'story.title', value: 'New' }]);
  assert.throws(() => setTitle({ ...state, doc: { story: [] } }), { code: 'binding-path' });
  assert.throws(() => setTitle({ ...state, readOnly: true }), { code: 'read-only' });
});

test('rejects duplicate surface or block IDs and incompatible bindings', () => {
  const state = fixture();
  /** @type {FieldEdit[]} */ const edits = [{ field: 'story.title', value: 'New' }];
  const { surfaces } = state;
  assert.throws(() => planBulkFieldEdit({ ...state, surfaces: { ...surfaces, email: surfaces.mail } }, edits),
    { code: 'surface' });
  surfaces.web.blocks.push(heading('a'));
  assert.throws(() => planBulkFieldEdit(state, edits), { code: 'block-id' });
  surfaces.web.blocks.pop();
  surfaces.web.blocks[0].type = 'image';
  assert.throws(() => planBulkFieldEdit(state, edits), { code: 'binding-type' });
});

test('rejects accessors across all input shapes without invoking them', () => {
  const state = fixture();
  let calls = 0;
  const accessor = (owner, key) => Object.defineProperty(owner, key, {
    enumerable: true, get() { calls++; throw new Error('accessor invoked'); },
  });
  /** @type {FieldEdit[]} */ const edits = [{ field: 'story.title', value: 'New' }];
  const unsafe = [
    accessor({ ...state }, 'schema'),
    { ...state, doc: { story: accessor({}, 'title') } },
    { ...state, schema: { ...state.schema, fields: [accessor({ ...state.schema.fields[0] }, 'constraints')] } },
    { ...state, surfaces: accessor({}, 'mail') },
    { ...state, surfaces: { web: { blocks: accessor([heading('a')], 0) } } },
    { ...state, surfaces: { web: { blocks: [accessor(heading('a'), 'binding')] } } },
  ];
  for (const input of unsafe) assert.throws(() => planBulkFieldEdit(input, edits), { code: 'field-data' });
  assert.throws(() => planBulkFieldEdit(state, accessor([...edits], 0)), { code: 'field-data' });
  assert.throws(() => planBulkFieldEdit(state, [accessor({ ...edits[0] }, 'value')]), { code: 'field-data' });
  assert.throws(() => planBulkFieldEdit(state, [{ field: 'image', value: accessor({}, 'src') }]),
    { code: 'field-data' });
  assert.equal(calls, 0);
});

test('detaches structured plan values and rollback snapshots', () => {
  const state = fixture();
  const before = { src: '/old.png', alt: 'Old image' };
  Object.assign(state.doc, { image: before });
  const after = { src: '/new.png', alt: 'New image' };
  const content = { blocks: [{ type: 'text', text: 'Article' }] };
  const plan = planBulkFieldEdit(state, [{ field: 'image', value: after }, { field: 'article', value: content }]);
  after.alt = 'Edited request';
  content.blocks[0].text = 'Edited request';
  plan.changes[0].after.blocks[0].text = 'Edited preview';
  const result = applyBulkFieldEdit(state, plan);
  assert.equal(result.state.doc.article.blocks[0].text, 'Article');
  assert.deepEqual(result.state.doc.image, { src: '/new.png', alt: 'New image' });
  before.alt = 'Edited source';
  result.ledger.entries[1].before.value.alt = 'Edited ledger preview';
  const restored = rollbackBulkFieldEdit(result.state, result.ledger);
  assert.deepEqual(restored.doc.image, { src: '/old.png', alt: 'Old image' });
  assert.equal(Object.hasOwn(restored.doc, 'article'), false);
});
