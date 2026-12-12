import assert from 'node:assert/strict';
import test from 'node:test';
import { dryRunFieldPipeline, explainPipelineRejection, runFieldPipeline } from './field-pipeline.js';

const field = (name, type, extra = {}) => ({ name, type, title: name, ...extra });
const bound = (id, ref = 'story.title') => ({ id, type: 'heading', binding: { field: ref } });
const edit = (extra = {}) => ({ op: 'doc.field', field: 'story.title', value: 'New title', ifRev: 7, ...extra });

function fixture() {
  return {
    rev: 7,
    doc: { story: { title: 'Old title', body: 'Old body' }, other: { preserved: true } },
    schema: { type: 'page', fields: [
      field('story.title', 'text', { required: true }), field('story.body', 'text'),
      field('details.active', 'boolean'), field('photo', 'image'), field('article', 'portableDoc'),
    ] },
    surfaces: {
      tui: { blocks: [{ id: 'list', type: 'cards', items: [bound('nested')] },
        { id: 'summary', type: 'text', intent: { boundFieldRefs: ['story.body', 'story.title', 'story.body'] } }] },
      web: { blocks: [bound('z-title'), bound('a-title'),
        { id: 'copy', type: 'text', slots: { body: { binding: { field: 'story.body' } } } },
        { id: 'meta', type: 'heading', boundFieldRefs: ['story.title'], binding: { field: 'story.title' } }] },
      email: { blocks: [{ id: 'subject', type: 'heading', title: { binding: { field: 'story.title' } } }] },
    },
  };
}

const titleHits = { web: ['a-title', 'meta', 'z-title'], email: ['subject'], tui: ['nested', 'summary'] };

/** @param {ReturnType<typeof runFieldPipeline>} result */
function success(result) {
  assert.equal(result.ok, true, JSON.stringify(explainPipelineRejection(result)));
  return result;
}

/** @param {ReturnType<typeof runFieldPipeline>} result */
function rejection(result, code, path, commandIndex = null) {
  assert.equal(result.ok, false);
  assert.equal(result.reason, code);
  assert.equal(result.path, path);
  assert.equal(result.failedIndex, commandIndex);
  const diagnostic = explainPipelineRejection(result);
  assert.deepEqual(diagnostic, { code, path, message: result.message, commandIndex });
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(diagnostic));
  assert.equal(Object.hasOwn(result, 'state'), false);
  return diagnostic;
}

function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) assertFrozen(child);
}

test('applies sequential writes with sorted, unique invalidation', () => {
  const doc = fixture();
  const commands = [edit({ field: 'story.body', value: 'New body', blockId: 'copy', slot: 'body' }),
    edit({ ifRev: 8, blockId: 'a-title' }), edit({ ifRev: 9, value: 'Final title' }),
    edit({ ifRev: 10, field: 'details.active', value: false })];
  const original = structuredClone({ doc, commands });
  const result = success(runFieldPipeline(doc, commands));
  assert.equal(result.rev, 11);
  assert.deepEqual(result.state.doc, { story: { title: 'Final title', body: 'New body' },
    details: { active: false }, other: { preserved: true } });
  assert.deepEqual(result.fields, ['details.active', 'story.body', 'story.title']);
  assert.deepEqual(result.invalidated, { ...titleHits, web: ['a-title', 'copy', 'meta', 'z-title'] });
  assert.deepEqual(result.state.surfaces, doc.surfaces);
  assert.deepEqual({ doc, commands }, original);
  assertFrozen(result);
});

test('rolls back earlier writes when a later step is rejected', () => {
  const doc = fixture();
  const commands = [edit(), edit({ ifRev: 8, field: 'story.body', value: 19 })];
  const before = structuredClone(doc);
  rejection(runFieldPipeline(doc, commands), 'binding-value', '/commands/1/value', 1);
  assert.deepEqual(doc, before);
});

test('dry run returns the same candidate or rejection without touching any input', () => {
  const state = fixture(), commands = [edit()], options = { surfaces: ['tui', 'mail', 'email'] };
  const original = structuredClone({ state, commands, options });
  const result = success(runFieldPipeline(state, commands, options));
  const simulated = dryRunFieldPipeline(state, commands, options);
  assert.deepEqual(simulated, { ...result, dryRun: true });
  assert.deepEqual(simulated.ok && simulated.invalidated, { ...titleHits, web: [] });
  const stale = [edit({ ifRev: 8 })];
  assert.deepEqual(dryRunFieldPipeline(state, stale), { ...runFieldPipeline(state, stale), dryRun: true });
  assert.deepEqual({ state, commands, options }, original);
  assertFrozen(simulated);
  assert.equal(explainPipelineRejection(simulated), null);
  assert.equal(success(runFieldPipeline(state, [])).rev, 7);
});

test('enforces safe integer revision fences and explains the stale step', () => {
  const state = fixture(), commands = [edit(), edit()];
  const problem = rejection(runFieldPipeline(state, commands), 'revision-conflict', '/commands/1/ifRev', 1);
  assert.deepEqual(problem, {
    code: 'revision-conflict', path: '/commands/1/ifRev', message: 'Expected revision 8, received 7', commandIndex: 1,
  });
  for (const fence of [undefined, null, '7', 7.5, -1, Number.MAX_SAFE_INTEGER + 1])
    rejection(runFieldPipeline(state, [edit({ ifRev: fence })]), 'revision', '/commands/0/ifRev', 0);
  state.rev = Number.MAX_SAFE_INTEGER;
  rejection(runFieldPipeline(state, [edit({ ifRev: state.rev })]), 'revision', '/commands/0/ifRev', 0);
  rejection(runFieldPipeline({ ...state, rev: 1.1 }, []), 'revision', '/rev');
});

test('blocks projection writes from every source', () => {
  const state = fixture();
  for (const command of [edit({ source: 'projection' }), edit({ readOnly: true })])
    rejection(runFieldPipeline(state, [command]), 'projection-loopback', '/commands/0', 0);
  rejection(runFieldPipeline(state, [edit()], { readOnly: true }), 'projection-loopback', '/commands/0', 0);
  Object.assign(state.surfaces.email, { readOnly: true });
  Object.assign(state.surfaces.tui.blocks[0], { source: 'projection' });
  Object.assign(state.surfaces.web.blocks[2].slots.body, { editable: false });
  for (const source of [{ surface: 'mail' }, { surface: 'tui', blockId: 'nested' },
    { blockId: 'copy', slot: 'body', field: 'story.body' }])
    rejection(runFieldPipeline(state, [edit(source)]), 'projection-loopback', '/commands/0', 0);
  rejection(runFieldPipeline(state, [edit({ blockId: 'copy', field: 'story.body' })]),
    'binding-field', '/commands/0/field', 0);
  assert.deepEqual(success(runFieldPipeline(state, [edit()])).invalidated, titleHits);
  state.schema.fields[0] = field('story.title', 'text', { readonly: true });
  rejection(runFieldPipeline(state, [edit()]), 'read-only', '/commands/0/field', 0);
});

test('rejects structural slots while allowing fields with the same name', () => {
  const state = fixture();
  for (const slot of ['items', 'blocks', 'constructor', 'missing', 4])
    rejection(runFieldPipeline(state, [edit({ slot })]), 'slot', '/commands/0/slot', 0);
  state.schema.fields.push(field('items', 'number'));
  const result = success(runFieldPipeline(state, [edit({ field: 'items', value: 2 })]));
  assert.equal(result.state.doc.items, 2);
  rejection(runFieldPipeline(state, [edit({ blockId: 'a-title', field: 'items', value: 2 })]),
    'binding-field', '/commands/0/field', 0);
});

test('normalizes mail keys and sources and refuses both aliases together', () => {
  const state = fixture(), { email, ...others } = state.surfaces;
  const legacy = { ...state, surfaces: { mail: email, ...others } };
  const commands = [edit({ surface: 'mail', blockId: 'subject', slot: 'title' })];
  const result = success(runFieldPipeline(legacy, commands));
  assert.deepEqual(result.state.surfaces, state.surfaces);
  assert.deepEqual(result.invalidated, titleHits);
  rejection(runFieldPipeline({ ...state, surfaces: { ...state.surfaces, mail: email } }, commands),
    'surface-alias-conflict', '/surfaces/email');
});

test('rejects unsafe paths, unknown operations and invalid typed values', () => {
  const state = fixture();
  rejection(runFieldPipeline(state, [edit({ op: 'other' })]), 'op', '/commands/0/op', 0);
  for (const name of ['absent', '__proto__.x', 'story.constructor', null, 2])
    rejection(runFieldPipeline(state, [edit({ field: name })]), 'binding-field', '/commands/0/field', 0);
  for (const [name, value] of [['story.title', ' '], ['details.active', 1], ['article', { blocks: {} }]])
    rejection(runFieldPipeline(state, [edit({ field: name, value })]), 'binding-value', '/commands/0/value', 0);
  rejection(runFieldPipeline(state, [edit({ value: Infinity })]), 'invalid-data', '/commands/0/value', 0);
  rejection(runFieldPipeline({ ...state, doc: { story: [] } }, [edit()]), 'invalid-data', '/commands/0/field', 0);
  rejection(runFieldPipeline(state, null), 'invalid-data', '/commands');
  rejection(runFieldPipeline(state, [edit()], []), 'invalid-data', '/options');
});

test('inspects data descriptors without invoking accessor or inherited properties', () => {
  let reads = 0;
  const trap = () => { reads++; throw new Error('Unexpected property read'); };
  const getter = (target, key) => Object.defineProperty(target, key, { enumerable: true, get: trap });
  const state = fixture();
  rejection(runFieldPipeline(getter(state, 'doc'), [edit()]), 'invalid-data', '/doc');
  rejection(runFieldPipeline(fixture(), [edit(), getter(edit({ ifRev: 8 }), 'value')]),
    'invalid-data', '/commands/1/value', 1);
  rejection(runFieldPipeline(fixture(), getter([edit()], 0)), 'invalid-data', '/commands/0', 0);
  rejection(runFieldPipeline(fixture(), [edit()], getter({}, 'surfaces')), 'invalid-data', '/options/surfaces');
  const image = getter({ src: '/test' }, 'alt');
  rejection(runFieldPipeline(fixture(), [edit({ field: 'photo', value: image })]),
    'invalid-data', '/commands/0/value/alt', 0);
  rejection(runFieldPipeline(fixture(), [Object.create(getter({}, 'op'))]), 'invalid-data', '/commands/0', 0);
  assert.equal(reads, 0);
});

test('rejects sparse or nonstandard arrays at every input boundary', () => {
  class ExtendedArray extends Array {}
  const sparse = Array(1_000_000), lastOnly = Array(1_000_000);
  lastOnly[lastOnly.length - 1] = edit();
  const masked = Object.assign([, edit()], { extra: edit() });
  for (const invalid of [sparse, lastOnly, masked, new ExtendedArray(edit())]) {
    rejection(runFieldPipeline(fixture(), invalid), 'invalid-data', '/commands');
    rejection(runFieldPipeline(fixture(), [edit()], { surfaces: invalid }), 'invalid-data', '/options/surfaces');
    rejection(runFieldPipeline(fixture(), [edit({ field: 'article', value: { blocks: invalid } })]),
      'invalid-data', '/commands/0/value/blocks', 0);
    const state = fixture();
    state.surfaces.email.blocks = invalid;
    rejection(runFieldPipeline(state, [edit()]), 'invalid-data', '/surfaces/email/blocks');
  }
});

test('accepts null prototypes and freezes detached output', () => {
  const state = fixture();
  const photo = Object.assign(Object.create(null), { src: '/photo', alt: 'A view' });
  const article = { blocks: [{ text: 'A line' }] };
  const commands = [Object.assign(Object.create(null), edit({ field: 'photo', value: photo })),
    edit({ field: 'article', value: article, ifRev: 8 })];
  const result = success(runFieldPipeline(Object.assign(Object.create(null), state), commands));
  assertFrozen(result);
  assert.throws(() => { result.state.doc.article.blocks[0].text = 'Changed'; }, TypeError);
  assert.throws(() => { result.invalidated.web.push('new'); }, TypeError);
  photo.alt = 'Caller edit';
  article.blocks[0].text = 'Caller edit';
  assert.equal(result.state.doc.photo.alt, 'A view');
  assert.equal(result.state.doc.article.blocks[0].text, 'A line');
  const cyclic = { blocks: [] };
  cyclic.blocks.push(cyclic);
  rejection(runFieldPipeline(fixture(), [edit({ field: 'article', value: cyclic })]),
    'invalid-data', '/commands/0/value/blocks/0', 0);
});
