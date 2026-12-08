import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFieldBranch, mergeFieldBranch, stageBranchEdits } from './field-branch.js';

const field = (name, type = 'text') => ({ name, type, title: name });
const setField = (field, value) => ({ op: 'set-doc-field', field, value });
const bind = (field = 'article.title', surface = 'web', id = 'hero') => ({ op: 'bind-field', id, surface, field });
const section = () => ({ blocks: [
  { id: 'hero', type: 'heading', text: 'Authored title' },
  { id: 'story', type: 'paragraph', text: 'Authored story' },
] });

function main(rev = 7) {
  return {
    rev,
    doc: { article: { title: 'Original', summary: 'Intro' }, score: 1, items: 'Existing data' },
    schema: { type: 'article', fields: [
      field('article.title'), field('article.summary'), field('score', 'number'), field('items'),
      field('story', 'portableDoc'), field('media', 'image'), field('note.label'),
    ] },
    surfaces: { web: section(), email: section(), tui: section() },
  };
}

/** @param {unknown} [base] */
const branchAt = (base = main()) => createFieldBranch(base, 'draft');
const snapshot = (value) => JSON.parse(JSON.stringify(value));
const rejected = (result, code, path) => assert.deepEqual(result, { ok: false, code, path });
const rejectsEdit = (branch, edit, code) => assert.throws(() => stageBranchEdits(branch, [edit]), { code });

function frozen(value) {
  if (value && typeof value === 'object') {
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) frozen(child);
  }
}

function merged(result) {
  if (!result.ok) assert.fail(JSON.stringify(result));
  return result.state;
}

test('captures a detached base revision', () => {
  const base = main(), branch = branchAt(base);
  assert.equal(branch.name, 'draft');
  assert.equal(branch.baseRev, 7);
  assert.deepEqual(branch.edits, []);
  assert.deepEqual(branch.state, base);
  base.doc.article.title = 'Later edit';
  assert.deepEqual(branch.base.doc.article, { title: 'Original', summary: 'Intro' });
  assert.throws(() => createFieldBranch(base, ' '), { code: 'branch-name' });
});

test('stages shared fields and surface bindings', () => {
  const base = main(), before = snapshot(base), branch = branchAt(base);
  const mounted = stageBranchEdits(branch, [
    setField('article.title', 'Draft title'), setField('note.label', 'New label'),
    bind(), bind('article.title', 'email'), bind('article.title', 'tui'),
  ]);
  const draft = stageBranchEdits(mounted, [{ op: 'unbind-field', surface: 'tui', id: 'hero' }]);
  assert.deepEqual(draft.state.doc.article, { title: 'Draft title', summary: 'Intro' });
  assert.deepEqual(draft.state.doc.note, { label: 'New label' });
  for (const surface of ['web', 'email'])
    assert.equal(draft.state.surfaces[surface].blocks[0].binding.field, 'article.title');
  assert.deepEqual(draft.state.surfaces.tui.blocks[0], before.surfaces.tui.blocks[0]);
  assert.equal(mounted.state.surfaces.tui.blocks[0].binding.field, 'article.title');
  assert.deepEqual(merged(mergeFieldBranch(base, draft)), { ...draft.state, rev: 8 });
  assert.deepEqual(base, before);
});

test('normalizes mail aliases', () => {
  const base = main();
  const { email, ...other } = base.surfaces;
  const legacy = { ...base, surfaces: { ...other, mail: email } };
  const branch = createFieldBranch(legacy, 'draft', { surface: 'mail' });
  const draft = stageBranchEdits(branch, [
    { op: 'bind-field', id: 'hero', field: 'article.title' },
    bind('article.summary', 'mail', 'story'),
  ]);
  assert.equal(branch.surface, 'email');
  assert.equal(JSON.stringify(branch.state), JSON.stringify(branchAt(base).state));
  const state = merged(mergeFieldBranch(legacy, draft));
  const fields = state.surfaces.email.blocks.map((block) => block.binding.field);
  assert.deepEqual(fields, ['article.title', 'article.summary']);
  assert.equal(Object.hasOwn(state.surfaces, 'mail'), false);
});

test('refuses ambiguous alias maps and unsupported surface IDs', () => {
  const base = main(), ambiguous = { ...base, surfaces: { ...base.surfaces, mail: base.surfaces.email } };
  assert.throws(() => branchAt(ambiguous), { code: 'surface-alias' });
  rejected(mergeFieldBranch(ambiguous, branchAt(base)), 'surface-alias', 'main.surfaces.email');
  for (const id of [null, 'print']) rejectsEdit(branchAt(base), bind('article.title', id), 'branch-surface');
});

test('merges disjoint main edits', () => {
  const base = main();
  const draft = stageBranchEdits(branchAt(base), [setField('article.title', 'Draft'), bind()]);
  const latest = main(9);
  latest.doc.article.summary = 'New summary';
  latest.surfaces.web.blocks[0].text = 'New authored title';
  latest.surfaces.web.blocks.reverse();
  latest.surfaces.email.blocks[0].binding = { field: 'article.summary' };
  const state = merged(mergeFieldBranch(latest, snapshot(draft), { rev: 12 }));
  assert.equal(state.rev, 12);
  assert.deepEqual(state.doc.article, { title: 'Draft', summary: 'New summary' });
  assert.deepEqual(state.surfaces.web.blocks[1], {
    id: 'hero', type: 'heading', text: 'New authored title', binding: { field: 'article.title' },
  });
  assert.deepEqual(state.surfaces.email, latest.surfaces.email);
});

test('reports sorted conflicts atomically', () => {
  const base = main(), latest = main(8);
  latest.doc.article.title = 'Main title';
  latest.doc.score = 3;
  latest.surfaces.email.blocks[0].binding = { field: 'article.summary' };
  const edits = [bind('article.title', 'mail'), setField('score', 2), setField('article.title', 'Branch title'),
    setField('article.summary', 'Independent edit')];
  const expected = { ok: false, code: 'branch-conflict', path: 'main', conflicts: [
    ['doc', 'article', 'title'], ['doc', 'score'], ['surfaces', 'email', 'blocks', 'hero', 'binding'],
  ] };
  const draft = stageBranchEdits(branchAt(base), edits);
  const result = mergeFieldBranch(latest, draft);
  assert.deepEqual(result, expected);
  assert.deepEqual(mergeFieldBranch(latest, stageBranchEdits(branchAt(base), edits.toReversed())), expected);
  frozen(result);
});

test('merges convergent and reverted changes', () => {
  const latest = main(8);
  latest.doc.score = 9;
  latest.doc.media = { src: '/cover.asset', alt: 'Map' };
  const draft = stageBranchEdits(branchAt(), [
    setField('score', 2), setField('media', { alt: 'Map', src: '/cover.asset' }), setField('score', 1),
  ]);
  assert.deepEqual(merged(mergeFieldBranch(latest, draft)).doc, latest.doc);
});

test('blocks structural slots and invalid field types', () => {
  const branch = branchAt();
  for (const edit of [setField('items', 'New items'), setField('article.items.title', 'New title'), bind('items')]) {
    rejectsEdit(branch, edit, 'field-structural');
  }
  rejectsEdit(branch, { ...bind(), slot: 'items' }, 'branch-edit');
  rejectsEdit(branch, bind('score'), 'binding-type');
  for (const edit of [setField('score', '2'), setField('story', []), setField('media', { src: '/map', alt: false })])
    rejectsEdit(branch, edit, 'field-value');
  rejectsEdit(branch, setField('article.__proto__.title', 'Draft'), 'binding-path');
  const base = main();
  base.schema.fields[0].type = 'invented';
  assert.throws(() => branchAt(base), { code: 'field-schema' });
});

test('rolls back after a late refusal', () => {
  const base = main(), branch = branchAt(base), before = snapshot(branch);
  assert.throws(() => stageBranchEdits(branch, [setField('score', 2), bind('article.title', 'tui', 'missing')]), {
    code: 'branch-block',
  });
  assert.deepEqual(branch, before);
  const draft = stageBranchEdits(branch, [setField('article.title', 'New title'), bind('article.summary')]);
  const latest = main(8);
  latest.schema.fields = latest.schema.fields.filter(({ name }) => name !== 'article.summary');
  const latestBefore = snapshot(latest), draftBefore = snapshot(draft);
  rejected(mergeFieldBranch(latest, draft), 'binding-field', 'main.field');
  assert.deepEqual(latest, latestBefore);
  assert.deepEqual(draft, draftBefore);
});

test('requires monotonic and consistent revisions', () => {
  const base = main(), draft = stageBranchEdits(branchAt(base), [setField('score', 2)]);
  for (const rev of [-1, 7.5]) assert.throws(() => branchAt(main(rev)), { code: 'branch-revision' });
  const reused = main();
  reused.doc.article.summary = 'Unexpected edit';
  for (const [latest, options] of [
    [main(6), {}], [base, { rev: 7 }], [base, { rev: 8.5 }], [reused, {}], [main(Number.MAX_SAFE_INTEGER), {}],
  ]) rejected(mergeFieldBranch(latest, draft, options), 'branch-revision', 'main.rev');
  rejected(mergeFieldBranch(base, { ...draft, baseRev: 6 }), 'branch-revision', 'branch.baseRev');
});

test('rejects accessors without invoking them', () => {
  let reads = 0;
  const accessor = (value, key) => Object.defineProperty(value, key, {
    enumerable: true, get() { reads++; throw new Error('unexpected read'); },
  });
  const base = main(), branch = branchAt(base);
  assert.throws(() => branchAt(accessor(main(), 'rev')), { code: 'branch-data' });
  assert.throws(() => createFieldBranch(base, 'draft', accessor({}, 'surface')), { code: 'branch-data' });
  assert.throws(() => stageBranchEdits(accessor({ ...branch }, 'edits'), []), { code: 'branch-data' });
  rejectsEdit(branch, accessor({}, 'op'), 'branch-data');
  assert.throws(() => stageBranchEdits(branch, accessor([bind()], 0)), { code: 'branch-data' });
  rejectsEdit(branch, setField('media', accessor({}, 'src')), 'branch-data');
  assert.throws(() => branchAt(Object.defineProperty(main(), 'extra', { value: true })), { code: 'branch-data' });
  assert.equal(mergeFieldBranch(base, branch, accessor({}, 'rev')).ok, false);
  assert.equal(mergeFieldBranch(accessor(main(8), 'doc'), branch).ok, false);
  assert.equal(reads, 0);
});

test('accepts null prototypes and rejects non-JSON data', () => {
  const base = main();
  Object.setPrototypeOf(base, null);
  Object.setPrototypeOf(base.doc, null);
  const draft = stageBranchEdits(branchAt(base), [Object.assign(Object.create(null), setField('score', 2))]);
  assert.equal(merged(mergeFieldBranch(base, draft)).doc.score, 2);
  const inherited = Object.create({ get score() { return assert.fail('unexpected inherited read'); } });
  const cycle = {};
  Object.assign(cycle, { cycle });
  for (const value of [inherited, new Date(), cycle, Infinity, undefined, Symbol('data')])
    rejectsEdit(draft, setField('media', value), 'branch-data');
  assert.throws(() => branchAt(Object.create(main())), { code: 'branch-data' });
  rejectsEdit(draft, Object.create(bind()), 'branch-data');
});

test('rejects sparse and nonstandard arrays', () => {
  class EditList extends Array {}
  const sparse = Array(1_000_000);
  sparse[999_999] = bind();
  const masked = Array(2);
  Object.assign(masked, { 1: bind(), extra: bind() });
  for (const list of [sparse, masked, new EditList(bind()), Object.setPrototypeOf([], null)]) {
    const branch = branchAt();
    assert.throws(() => stageBranchEdits(branch, list), { code: 'branch-data' });
    rejectsEdit(branch, setField('story', { blocks: list }), 'branch-data');
    assert.throws(() => branchAt({ ...main(), doc: { story: { blocks: list } } }), { code: 'branch-data' });
  }
});

test('deeply freezes detached outputs', () => {
  const base = main(), branch = branchAt(base), value = { blocks: [{ type: 'text', text: 'Draft' }] };
  const draft = stageBranchEdits(branch, [setField('story', value)]);
  const result = mergeFieldBranch(base, draft), state = merged(result);
  frozen(branch);
  frozen(draft);
  frozen(result);
  assert.equal(Object.isFrozen(base.doc.article), false);
  assert.equal(Object.isFrozen(value.blocks), false);
  value.blocks[0].text = 'Caller edit';
  assert.deepEqual(state.doc.story, { blocks: [{ type: 'text', text: 'Draft' }] });
  assert.throws(() => Object.assign(state.surfaces.tui.blocks[0], { text: 'Mutation' }), TypeError);
});
