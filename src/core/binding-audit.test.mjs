import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBindingOp } from '../ops/binding.js';
import { applyFieldCreation, planFieldCreation } from '../ops/field-create.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { auditBindings } from './binding-audit.js';

/** @typedef {Parameters<typeof auditBindings>[0]} Input */
/** @param {import('../model/binding.js').FieldSchema['type']} [type] */
const field = (name, type = 'text') => ({ name, type, title: name });
const bound = (type, id, field = id, attrs = {}) => ({ id, type, binding: { field, ...attrs } });
const heading = (id, name = id, attrs = {}) => bound('heading', id, name, attrs);
const tree = (...blocks) => ({ blocks });
const section = (id, ...blocks) => ({ id, type: /** @type {const} */ ('section'), blocks });

/** @returns {Input} */
const input = (surfaces, fields, doc = {}, overlays = undefined) =>
  ({ surfaces, doc, schema: { type: 'page', fields }, overlays });

const codes = ({ issues }) => issues.map(({ code }) => code);
const fixType = (target, ...fieldTypes) => ({ kind: 'fix-type', target, fieldTypes });
const textChoice = (field) => ({ field, mode: 'text' });

function freeze(data) {
  if (data && typeof data === 'object') Object.values(Object.freeze(data)).forEach(freeze);
  return data;
}

test('accepts Tier 1 checkpoints and a layout overlay', () => {
  const web = section('intro',
    { ...heading('title', 'story.title'), intent: { role: 'headline', boundFieldRefs: ['story.title'] } },
    { ...bound('action', 'visit', 'visit', { mode: 'link' }), label: 'Visit' },
    { id: 'details', type: 'paragraph', text: 'Opening times' },
  );
  const state = input({ web }, [field('story.title'), field('visit', 'url')], {
    story: { title: 'Visit' }, visit: '/visit',
  });
  state.surfaces.email = transformWebToMail(web, state);
  state.surfaces.tui = transformWebToTui(web);
  const [title, link, details] = web.blocks;
  state.overlays = { web: { ...web, blocks: [title, { ...link, href: '/visit', label: 'Open' }, details] } };
  assert.deepEqual(auditBindings(freeze(state)), { ok: true, issues: [] });
});

test('reports missing fields and usable choices', () => {
  const block = heading('title', 'story.new');
  const state = input({ web: tree(section('intro', block)) },
    [field('z'), field('image', 'image'), field('a', 'string')], { a: 'Visit' });
  const result = auditBindings(state);
  assert.deepEqual(result, { ok: false, issues: [{
    code: 'missing-schema', surface: 'web', stage: 1, blockId: 'title', field: 'story.new',
    path: 'web.blocks[0].blocks[0].binding', actions: [
      { kind: 'bind', candidates: [textChoice('a'), textChoice('z')] },
      { kind: 'create-field', field: 'story.new', fieldTypes: ['text', 'string'] },
      { kind: 'detach' },
    ],
  }] });
  const [bind] = result.issues[0].actions;
  assert.equal(bind.kind, 'bind');
  const picked = applyBindingOp({ ...state, section: tree(block) },
    { op: 'bind-field', id: block.id, ...bind.candidates[0] }).state;
  assert.deepEqual(auditBindings({ ...picked, surfaces: { web: picked.section } }).issues, []);
});

test('offers inline creation for an unbound element', () => {
  const section = tree({ id: 'message', type: 'field-bound', content: 'Welcome' });
  const state = input({ web: section }, []);
  const [issue] = auditBindings(state).issues;
  assert.equal(issue.code, 'binding-missing');
  const [, create] = issue.actions;
  assert.equal(create.kind, 'create-field');
  assert.ok(create.fieldTypes.includes('text'));
  const target = { ...state, section };
  const applied = applyFieldCreation(target, planFieldCreation(target, issue.blockId, { type: 'text' })).state;
  assert.deepEqual(auditBindings({ ...applied, surfaces: { web: applied.section } }).issues, []);
});

test('finds stale paths, renames, duplicates and types', () => {
  const state = input({ email: tree(
    heading('old', 'oldTitle'), heading('legacy', 'legacyTitle'), heading('dup', 'duplicate'),
    { id: 'body', type: 'paragraph', boundFieldRefs: [{ field: 'body', type: 'portableDoc' }] },
    heading('overlap', 'story.title.subtitle'), heading('unsupported', 'unsupported'),
  ) }, [
    { ...field('newTitle'), key: 'oldTitle' }, field('duplicate'), field('duplicate', 'number'), field('body'),
    field('story.title'), { ...field('unsupported'), type: 'obsolete' },
  ], { legacyTitle: 'Retained', body: 'Visit' });
  const { issues } = auditBindings(state);
  assert.deepEqual(issues.map(({ blockId }) => blockId), ['old', 'legacy', 'dup', 'body', 'overlap', 'unsupported']);
  assert.ok(issues.every(({ code }) => code === 'stale-schema'));
  assert.equal(issues[0].actions[0].kind, 'bind');
  assert.equal(issues[0].actions[0].field, 'newTitle');
  assert.ok(issues[1].actions.some(({ kind }) => kind === 'create-field'));
  assert.deepEqual(issues[2].actions[0], fixType('field', 'text', 'string'));
  assert.deepEqual(issues[3].actions[0], fixType('binding', 'text'));
  assert.ok(issues[4].actions.every(({ kind }) => kind !== 'create-field'));
});

test('checks modes and types with an unchanged overlay', () => {
  const state = input({ tui: tree(
    heading('heading', 'picture'), bound('action', 'action', 'a'),
    heading('mode', 'a', { mode: 'rich' }), bound('cards', 'cards', 'a'),
    bound('field-bound', 'toggle', 'flag'),
    bound('button', 'url', 'link'),
  ) }, [field('picture', 'image'), field('a'), field('flag', 'boolean'), field('link', 'url')], {
    picture: '/asset.png', a: 'Studio', flag: 1, link: 'bad link',
  });
  const result = auditBindings({ ...state, overlays: state.surfaces });
  assert.deepEqual(codes(result), [
    'binding-type', 'binding-type', 'binding-type', 'binding-type', 'binding-value', 'binding-value',
  ]);
  const fixes = result.issues.map(({ actions }) => actions[0]);
  assert.deepEqual(fixes[1], fixType('binding', 'url'));
  assert.deepEqual(fixes[3], fixType('binding'));
  assert.deepEqual(fixes[4], fixType('value', 'boolean'));
});

test('requires fallback for empty values and keeps false and zero', () => {
  const result = auditBindings(input({ web: tree(
    { ...heading('unset'), text: 'A stored projection' }, heading('blank', 'blank', { fallback: ' ' }),
    heading('fallback', 'blank', { fallback: 'Details to come' }), heading('null', 'nullable'),
    bound('paragraph', 'rich'),
    bound('figure', 'media'),
    bound('field-bound', 'flag'),
    bound('field-bound', 'count'),
  ) }, [field('unset'), field('blank'), field('nullable'), field('rich', 'portableDoc'),
    field('media', 'image'), field('flag', 'boolean'), field('count', 'number')], {
    blank: '\t\n\u200b', nullable: null, rich: { blocks: [] }, media: { src: ' ' }, flag: false, count: 0,
  }));
  assert.deepEqual(result.issues.map(({ code, blockId, actions }) => [code, blockId, actions]),
    ['unset', 'blank', 'null', 'rich', 'media'].map((id) => ['binding-empty', id, [{ kind: 'add-fallback' }]]));
});

test('flags blank strings in non-string fields', () => {
  const web = tree(bound('field-bound', 'value'), bound('field-bound', 'fallback', 'value', { fallback: 'Pending' }));
  for (const type of /** @type {const} */ (['number', 'boolean', 'portableDoc'])) {
    const fix = fixType('value', type);
    for (const value of ['', ' ', '\u200b']) {
      const { issues } = auditBindings(input({ web }, [field('value', type)], { value }));
      assert.deepEqual(issues.map(({ code, actions }) => [code, actions[0]]), Array(2).fill(['binding-value', fix]));
    }
  }
});

test('scopes roles across surfaces and permits aliases', () => {
  const role = (id, name = 'a') => ({ ...heading(id, name), intent: { role: 'lead' } });
  const parts = (...blocks) => tree(section('intro', ...blocks), section('extra', role('extra', 'b')));
  const state = input({ web: parts(role('main'), role('alias'), heading('b'), role('conflict', 'b')),
    email: parts(role('mail')), tui: parts(role('tui', 'b')) }, [field('a'), field('b')], { a: 'Visit', b: 'Dates' });
  const { issues } = auditBindings(state);
  assert.deepEqual(issues.map(({ code, surface, blockId }) => [code, surface, blockId]), [
    ['binding-role-conflict', 'web', 'conflict'], ['binding-role-conflict', 'tui', 'tui'],
  ]);
  for (const { actions } of issues) {
    assert.equal(actions[0].kind, 'bind');
    assert.equal(actions[0].field, 'a');
    assert.deepEqual(actions[1], { kind: 'detach' });
  }
});

test('uses safe field paths and own data properties', () => {
  const doc = Object.create({ inherited: 'Other content' });
  Object.defineProperty(doc, 'hidden', { get() { assert.fail('field getter ran'); } });
  Object.defineProperty(doc, 'story', { value: { name: 'Visit' } });
  const result = auditBindings(input({ web: tree(
    heading('bad', 'story.__proto__.name'), heading('inherited', 'inherited'), heading('getter', 'hidden'),
    heading('exact', 'story.name'),
  ) }, [field('inherited'), field('hidden'), field('story.name')], doc));
  assert.deepEqual(codes(result), ['binding-path', 'binding-empty', 'binding-empty']);
});

for (const surface of /** @type {const} */ (['web', 'email', 'tui'])) {
  test(`finds ${surface} Stage 2 drops and shadowing`, () => {
    const blocks = (...children) => tree(section('intro', ...children));
    const base = blocks(heading('lost', 'a'), heading('hidden', 'a'), heading('literal', 'a'),
      { ...heading('shadow', 'a'), text: 'Visit' }, heading('fallback', 'a', { fallback: 'Visit' }));
    const stage2 = blocks({ ...heading('hidden', 'a'), hidden: true },
      { id: 'literal', type: 'heading', text: 'Visit', boundFieldRefs: ['a'] },
      { ...heading('shadow', 'a'), text: 'Other copy' }, heading('fallback', 'a'));
    const { issues } = auditBindings(input({ [surface]: base }, [field('a')], { a: 'Visit' }, {
      [surface]: stage2,
    }));
    assert.deepEqual(issues.map(({ code, blockId }) => [code, blockId]), [
      ['overlay-binding-drop', 'lost'], ['overlay-binding-drop', 'hidden'], ['overlay-binding-drop', 'literal'],
      ['overlay-binding-shadow', 'shadow'], ['overlay-binding-shadow', 'fallback'],
    ]);
    assert.ok(issues.every((issue) => issue.surface === surface && issue.stage === 2));
    assert.deepEqual(issues[0].actions, [{ kind: 'bind', field: 'a', candidates: [textChoice('a')] }]);
  });
}

test('detects Stage 2 schema and document overrides', () => {
  const base = { ...tree(bound('paragraph', 'body')), boundFieldRefs: ['count'] };
  const schema = [field('count', 'number'), field('body', 'portableDoc')];
  const content = { blocks: [{ type: 'text', text: 'Visit' }] };
  const changed = { ...base, schema: { type: 'page', fields: [field('count', 'boolean'), schema[1]] },
    doc: { count: 0, body: { blocks: [] } } };
  const state = input({ tui: base }, schema, { count: 0, body: content }, { tui: changed });
  assert.deepEqual(auditBindings(state).issues.map(({ code, field }) => [code, field]), [
    ['overlay-binding-shadow', 'count'], ['overlay-binding-shadow', 'body'],
  ]);
  const same = { ...base, doc: { body: { blocks: [{ text: 'Visit', type: 'text' }] }, count: 0 } };
  assert.deepEqual(auditBindings({ ...state, overlays: { tui: same } }).issues, []);
});

for (const type of [undefined, 'number']) {
  test(`merges Email snapshots with ${type ?? 'implicit'} type`, () => {
    const block = heading('title', 'title', type && { type });
    const state = input({}, [field('title')], { title: 'Visit' });
    const email = transformWebToMail(section('mail', block), state);
    state.surfaces.email = email;
    const expected = type ? ['stale-schema'] : [];
    state.overlays = { email };
    assert.deepEqual(codes(auditBindings(state)), expected);
    const changed = structuredClone(email);
    changed.chunks[0].nodes[0].boundFields[0].value = 'Substituted';
    state.overlays = { email: changed };
    assert.deepEqual(codes(auditBindings(state)), [...expected, 'overlay-binding-shadow']);
  });
}

test('requires a Stage 1 checkpoint', () => {
  assert.throws(() => auditBindings(input({}, [])), /checkpoint/);
  assert.throws(() => auditBindings(input({ web: tree() }, [], {}, { tui: tree() })), /tui overlay/);
});
