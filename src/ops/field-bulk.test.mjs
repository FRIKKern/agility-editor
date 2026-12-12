import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBulkFieldEdit, planBulkFieldEdit, rollbackBulkFieldEdit } from './field-bulk.js';
import { transformWebToMail } from './mail-transform.js';
import { transformWebToTui } from './tui-transform.js';

/** @typedef {import('./field-bulk.js').FieldEdit} FieldEdit */

const heading = (id) => ({ id, type: 'heading', binding: { field: 'story.title' } });
const ref = (id, ...boundFieldRefs) => ({ id, type: 'field-bound', intent: { boundFieldRefs } });
const titleEdit = { field: 'story.title', value: 'New' };
const planTitle = (state) => planBulkFieldEdit(state, [titleEdit]);
/** @returns {import('./field-schema.js').DynamicField} */
function field(name, type, constraints = undefined) {
  return { name, type, title: name, ...(constraints && { constraints }) };
}
const descriptors = Object.getOwnPropertyDescriptors;

function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const key of Reflect.ownKeys(value)) assertFrozen(Object.getOwnPropertyDescriptor(value, key).value);
}

function fixture() {
  return {
    doc: { story: { title: '  Old Old  ', summary: '  Summary  ' }, offer: { count: 2 }, visible: true },
    schema: { type: 'page', fields: [
      field('story.title', 'text', { minLength: 3, maxLength: 24 }),
      field('story.summary', 'string'), field('offer.count', 'number', { min: 0, max: 10 }),
      field('visible', 'boolean'), field('new.first', 'text'), field('new.second', 'text'),
      field('image', 'image'), field('article', 'portableDoc'), field('link', 'url'),
    ] },
    surfaces: {
      tui: { blocks: [ref('pane', 'story.title')] },
      mail: { blocks: [ref('card', 'story.title', 'offer.count')] },
      web: { blocks: [heading('z'), {
        id: 'parent', type: 'section', blocks: [{ ...heading('a'), intent: { boundFieldRefs: ['story.title'] } }],
      }] },
    },
  };
}

test('previews transforms and deduplicates targets', () => {
  const state = fixture();
  /** @type {FieldEdit[]} */ const edits = [
    { field: 'story.title', transform: { op: 'replace', from: 'Old', to: '$&' } },
    { field: 'story.summary', transform: { op: 'trim' } },
    { field: 'offer.count', expected: 2, transform: { op: 'add', amount: 3 } },
  ];
  const plan = planBulkFieldEdit(state, edits);
  assertFrozen(plan);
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

test('lists targets in native projections', () => {
  const { doc, schema } = fixture();
  const web = { id: 'page', type: /** @type {const} */ ('section'), blocks: [heading('hero')] };
  const surfaces = { web, email: transformWebToMail(web, { doc, schema }), tui: transformWebToTui(web) };
  const { changes } = planTitle({ doc, schema, surfaces });
  assert.deepEqual(changes[0].targets.map(({ surface, blockId }) => [surface, blockId]),
    [['web', 'hero'], ['email', 'hero'], ['tui', 'hero']]);
});

test('applies a bulk plan once without source mutation', () => {
  const state = fixture();
  Object.freeze(state.doc.story);
  Object.freeze(state.doc);
  Object.freeze(state);
  const edits = Object.freeze([titleEdit, { field: 'visible', value: false }]);
  const plan = planBulkFieldEdit(state, edits);
  const { state: next, ledger } = applyBulkFieldEdit(state, plan);
  assert.deepEqual(next.doc, { story: { title: 'New', summary: '  Summary  ' }, offer: { count: 2 }, visible: false });
  assert.equal(next.surfaces, state.surfaces);
  assert.ok(Object.isFrozen(next.doc.story));
  assert.throws(() => applyBulkFieldEdit(next, plan), { code: 'stale' });
  const restored = rollbackBulkFieldEdit(next, ledger);
  assert.deepEqual(restored, state);
  assert.deepEqual(descriptors(restored.doc.story), descriptors(state.doc.story));
});

test('restores missing and nullish parents', () => {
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
    assert.deepEqual(descriptors(restored.doc), descriptors(doc));
  }
});

test('restores signed zero and descriptors alongside newer edits', () => {
  const state = fixture();
  Object.defineProperty(state.doc.offer, 'count', { value: -0, enumerable: false, writable: false });
  const plan = planBulkFieldEdit(state, [{ field: 'offer.count', value: 0 }, titleEdit]);
  const { state: next, ledger } = applyBulkFieldEdit(state, plan);
  assert.equal(next.doc.offer.count, 0);
  const current = { ...next, doc: {
    ...next.doc, visible: false, story: { ...next.doc.story, summary: 'New summary' },
  } };
  const restored = rollbackBulkFieldEdit(current, ledger);
  assert.equal(restored.doc.story.summary, 'New summary');
  assert.equal(restored.doc.visible, false);
  assert.deepEqual(Object.getOwnPropertyDescriptor(restored.doc.offer, 'count'),
    Object.getOwnPropertyDescriptor(state.doc.offer, 'count'));
});

test('rollback is atomic when a created parent has changed', () => {
  const state = fixture();
  const plan = planBulkFieldEdit(state, [{ field: 'new.first', value: 'First' }, titleEdit]);
  const { state: next, ledger } = applyBulkFieldEdit(state, plan);
  const doc = { ...next.doc, new: { first: 'First', second: 'Added later' } };
  const current = { ...next, doc };
  assert.throws(() => rollbackBulkFieldEdit(current, ledger), { code: 'stale' });
  assert.equal(current.doc.story.title, 'New');
  assert.deepEqual(current.doc.new, { first: 'First', second: 'Added later' });
  assert.throws(() => rollbackBulkFieldEdit(next, { ...ledger }), { code: 'field-ledger' });
});

test('apply rechecks values, schema and targets', () => {
  const state = fixture();
  const plan = planBulkFieldEdit(state, [{ field: 'offer.count', value: 5 }, titleEdit]);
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
    [[titleEdit, { ...titleEdit, value: 'Other' }], 'field-conflict'],
    [[{ ...titleEdit, field: 'story.__proto__.x' }], 'binding-path'],
    [[{ ...titleEdit, field: 'constructor.prototype.x' }], 'binding-path'],
    [[{ ...titleEdit, field: 'missing' }], 'binding-field'],
    [[{ field: 'offer.count', expected: 4, value: 5 }], 'field-conflict'],
    [[{ field: 'offer.count', value: '4' }], 'binding-value'],
    [[{ field: 'offer.count', transform: { op: 'add', amount: 10 } }], 'field-constraints'],
    [[{ field: 'story.title', value: 'x' }], 'field-constraints'],
    [[{ field: 'link', value: 'javascript:void(0)' }], 'binding-value'],
    [[{ field: 'visible', transform: { op: 'trim' } }], 'field-transform'],
  ];
  for (const [edits, code] of cases) assert.throws(() => planBulkFieldEdit(state, edits), { code });
  assert.throws(() => planTitle({ ...state, doc: { story: [] } }), { code: 'binding-path' });
  assert.throws(() => planTitle({ ...state, readOnly: true }), { code: 'read-only' });
});

test('rejects invalid surfaces and bindings', () => {
  const state = fixture(), { surfaces } = state;
  for (const key of ['email', 'print', Symbol('web')]) {
    const input = { ...state, surfaces: { ...surfaces, [key]: surfaces.mail } };
    assert.throws(() => planTitle(input), { name: 'OpRefused', code: 'surface' });
  }
  surfaces.web.blocks.push(heading('a'));
  assert.throws(() => planTitle(state), { code: 'block-id' });
  surfaces.web.blocks.pop();
  surfaces.web.blocks[0].type = 'image';
  assert.throws(() => planTitle(state), { code: 'binding-type' });
});

test('rejects inherited data, sparse arrays and accessors without invoking getters', () => {
  const state = fixture(), { schema } = state;
  const refused = { code: 'field-data' };
  let calls = 0;
  const accessor = (owner, key) => Object.defineProperty(owner, key, {
    enumerable: true, get() { calls++; },
  });
  for (const input of [
    Object.create(state),
    accessor({ ...state }, 'schema'),
    { ...state, doc: { story: accessor({}, 'title') } },
    { ...state, schema: { ...schema, fields: [accessor({ ...schema.fields[0] }, 'constraints')] } },
    { ...state, surfaces: accessor({}, 'mail') },
    { ...state, surfaces: { web: { blocks: accessor([heading('a')], 0) } } },
    { ...state, surfaces: { web: { blocks: [accessor(heading('a'), 'binding')] } } },
  ]) assert.throws(() => planTitle(input), refused);
  for (const edits of [
    Array(1), [Object.create(titleEdit)], accessor([titleEdit], 0),
    [accessor({ ...titleEdit }, 'value')], [{ field: 'image', value: accessor({}, 'src') }],
  ]) assert.throws(() => planBulkFieldEdit(state, edits), refused);
  const { state: next, ledger } = applyBulkFieldEdit(state, planTitle(state));
  const doc = { ...next.doc, story: accessor({ ...next.doc.story }, 'title') };
  assert.throws(() => rollbackBulkFieldEdit({ ...next, doc }, ledger), refused);
  assert.equal(calls, 0);
});

test('freezes detached plan values and rollback snapshots', () => {
  const state = fixture();
  const before = { src: '/old.png', alt: 'Old image' };
  Object.assign(state.doc, { image: before });
  const after = { src: '/new.png', alt: 'New image' };
  const content = { blocks: [{ type: 'text', text: 'Article' }] };
  const plan = planBulkFieldEdit(state, [{ field: 'image', value: after }, { field: 'article', value: content }]);
  after.alt = 'Edited request';
  content.blocks[0].text = 'Edited request';
  assertFrozen(plan);
  const result = applyBulkFieldEdit(state, plan);
  assert.ok(Object.isFrozen(result));
  assertFrozen(result.ledger);
  assert.equal(result.state.doc.article.blocks[0].text, 'Article');
  assert.deepEqual(result.state.doc.image, { src: '/new.png', alt: 'New image' });
  before.alt = 'Edited source';
  const restored = rollbackBulkFieldEdit(result.state, result.ledger);
  assert.deepEqual(restored.doc.image, { src: '/old.png', alt: 'Old image' });
  assert.equal(Object.hasOwn(restored.doc, 'article'), false);
});
