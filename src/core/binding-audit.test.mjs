import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBindingOp } from '../ops/binding.js';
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
const fixType = (target, ...fieldTypes) => ({ kind: 'fix-type', target, fieldTypes });
const textChoice = (field) => ({ field, mode: 'text' });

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

for (const surface of /** @type {const} */ (['web', 'email'])) {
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
