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
const heading = (id, name, attrs = {}) => ({ id, type: 'heading', binding: { field: name, ...attrs } });
const tree = (...blocks) => ({ blocks });

/** @returns {Input} */
function input(surfaces, fields, doc = {}, overlays = undefined) {
  return { surfaces, doc, schema: { type: 'page', fields }, overlays };
}

const codes = (result) => result.issues.map(({ code }) => code);

function freeze(data) {
  if (data && typeof data === 'object') Object.values(Object.freeze(data)).forEach(freeze);
  return data;
}

test('accepts native Tier 1 checkpoints and a presentation-only overlay', () => {
  const web = {
    type: /** @type {const} */ ('section'), id: 'intro', blocks: [
      { ...heading('title', 'story.title'), intent: { role: 'headline', boundFieldRefs: ['story.title'] } },
      { id: 'visit', type: 'action', label: 'Visit', binding: { field: 'visit', mode: /** @type {const} */ ('link') } },
      { id: 'details', type: 'paragraph', text: 'Opening times' },
    ],
  };
  const state = input({ web }, [field('story.title'), field('visit', 'url')], {
    story: { title: 'Workshop' }, visit: '/visit',
  });
  state.surfaces.email = transformWebToMail(web, state);
  state.surfaces.tui = transformWebToTui(web);
  const [title, link, details] = web.blocks;
  state.overlays = { web: { ...web, blocks: [title, { ...link, href: '/visit', label: 'Open' }, details] } };
  const before = structuredClone(state);
  assert.deepEqual(auditBindings(freeze(state)), { ok: true, issues: [] });
  assert.deepEqual(state, before);
});

test('reports missing schema and usable picker choices', () => {
  const block = heading('headline', 'story.missing');
  const section = tree(block);
  const state = input({ web: tree({ id: 'intro', type: 'section', ...section }) },
    [field('zTitle'), field('image', 'image'), field('aTitle', 'string')], { aTitle: 'Workshop' });
  const result = auditBindings(state);
  assert.deepEqual(result, { ok: false, issues: [{
    code: 'missing-schema', surface: 'web', stage: 1, blockId: 'headline', field: 'story.missing',
    path: 'web.blocks[0].blocks[0].binding', actions: [
      { kind: 'bind', candidates: [{ field: 'aTitle', mode: 'text' }, { field: 'zTitle', mode: 'text' }] },
      { kind: 'create-field', field: 'story.missing', fieldTypes: ['text', 'string'] },
      { kind: 'detach' },
    ],
  }] });
  const [bind] = result.issues[0].actions;
  assert.equal(bind.kind, 'bind');
  const target = { ...state, section };
  const picked = applyBindingOp(target, { op: 'bind-field', id: block.id, ...bind.candidates[0] }).state;
  assert.deepEqual(auditBindings({ ...picked, surfaces: { web: picked.section } }).issues, []);

});

test('offers inline creation for an unbound field element', () => {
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

test('finds stale paths, renames, duplicates and stale type metadata', () => {
  const state = input({ email: tree(
    heading('old', 'oldTitle'), heading('legacy', 'legacyTitle'), heading('dup', 'duplicate'),
    { id: 'body', type: 'paragraph', boundFieldRefs: [{ field: 'body', type: 'portableDoc' }] },
    heading('overlap', 'story.title.subtitle'), heading('unsupported', 'unsupported'),
  ) }, [
    { ...field('newTitle'), key: 'oldTitle' }, field('duplicate'), field('duplicate', 'number'), field('body'),
    field('story.title'), { ...field('unsupported'), type: 'obsolete' },
  ], { legacyTitle: 'Retained', body: 'Workshop' });
  const { issues } = auditBindings(state);
  assert.deepEqual(issues.map(({ code, blockId }) => [code, blockId]),
    ['old', 'legacy', 'dup', 'body', 'overlap', 'unsupported'].map((id) => ['stale-schema', id]));
  assert.equal(issues[0].actions[0].kind, 'bind');
  assert.equal(issues[0].actions[0].field, 'newTitle');
  assert.ok(issues[1].actions.some(({ kind }) => kind === 'create-field'));
  assert.deepEqual(issues[2].actions[0], { kind: 'fix-type', target: 'field', fieldTypes: ['text', 'string'] });
  assert.deepEqual(issues[3].actions[0], { kind: 'fix-type', target: 'binding', fieldTypes: ['text'] });
  assert.ok(issues[4].actions.every(({ kind }) => kind !== 'create-field'));
});

test('checks slot modes and value types without inventing overlay drift', () => {
  const state = input({ tui: tree(
    heading('heading', 'picture'), { id: 'action', type: 'action', binding: { field: 'a' } },
    heading('mode', 'a', { mode: 'rich' }), { id: 'cards', type: 'cards', binding: { field: 'a' } },
    { id: 'toggle', type: 'field-bound', binding: { field: 'flag' } },
    { id: 'url', type: 'button', binding: { field: 'link' } },
  ) }, [field('picture', 'image'), field('a'), field('flag', 'boolean'), field('link', 'url')], {
    picture: '/asset.png', a: 'Studio', flag: 1, link: 'bad link',
  });
  const result = auditBindings({ ...state, overlays: state.surfaces });
  assert.deepEqual(codes(result), [
    'binding-type', 'binding-type', 'binding-type', 'binding-type', 'binding-value', 'binding-value',
  ]);
  const fixes = result.issues.map(({ actions }) => actions[0]);
  assert.deepEqual(fixes[1], { kind: 'fix-type', target: 'binding', fieldTypes: ['url'] });
  assert.deepEqual(fixes[3], { kind: 'fix-type', target: 'binding', fieldTypes: [] });
  assert.deepEqual(fixes[4], { kind: 'fix-type', target: 'value', fieldTypes: ['boolean'] });
});

test('requires fallback copy for empty values and preserves false and zero', () => {
  const result = auditBindings(input({ web: tree(
    { ...heading('unset', 'unset'), text: 'A stored projection' }, heading('blank', 'blank', { fallback: ' ' }),
    heading('fallback', 'blank', { fallback: 'Details to come' }), heading('null', 'nullable'),
    { id: 'rich', type: 'paragraph', binding: { field: 'rich' } },
    { id: 'media', type: 'figure', binding: { field: 'media' } },
    { id: 'flag', type: 'field-bound', binding: { field: 'flag' } },
    { id: 'count', type: 'field-bound', binding: { field: 'count' } },
  ) }, [field('unset'), field('blank'), field('nullable'), field('rich', 'portableDoc'),
    field('media', 'image'), field('flag', 'boolean'), field('count', 'number')], {
    blank: '\t\n\u200b', nullable: null, rich: { blocks: [] }, media: { src: ' ' }, flag: false, count: 0,
  }));
  assert.deepEqual(result.issues.map(({ code, blockId, actions }) => [code, blockId, actions]),
    ['unset', 'blank', 'null', 'rich', 'media'].map((id) => ['binding-empty', id, [{ kind: 'add-fallback' }]]));
});

test('scopes roles by section across surfaces and permits aliases', () => {
  const title = (id, name) => ({ ...heading(id, name), intent: { role: 'headline' } });
  const sections = (...intro) => tree({ id: 'intro', ...tree(...intro) }, {
    id: 'secondary', ...tree(title('secondary-title', 'other')),
  });
  const state = input({ tui: sections(title('tui-title', 'other')), web: sections(
    title('main', 'title'), title('alias', 'title'), heading('other', 'other'), title('conflict', 'other'),
  ), email: sections(title('email-title', 'title')) }, [field('title'), field('other')], {
    title: 'Workshop', other: 'Schedule',
  });
  const result = auditBindings(state);
  assert.deepEqual(result.issues.map(({ code, surface, blockId }) => [code, surface, blockId]), [
    ['binding-role-conflict', 'web', 'conflict'], ['binding-role-conflict', 'tui', 'tui-title'],
  ]);
  for (const { actions } of result.issues) {
    assert.equal(actions[0].kind, 'bind');
    assert.equal(actions[0].field, 'title');
    assert.deepEqual(actions[1], { kind: 'detach' });
  }
});

test('uses safe field paths and own data properties', () => {
  const doc = Object.create({ inherited: 'Other content' });
  Object.defineProperty(doc, 'hidden', { get() { assert.fail('field getter ran'); } });
  Object.defineProperty(doc, 'story', { value: { name: 'Workshop' } });
  const result = auditBindings(input({ web: tree(
    heading('bad', 'story.__proto__.name'), heading('inherited', 'inherited'), heading('getter', 'hidden'),
    heading('exact', 'story.name'),
  ) }, [field('inherited'), field('hidden'), field('story.name')], doc));
  assert.deepEqual(codes(result), ['binding-path', 'binding-empty', 'binding-empty']);
});

for (const surface of /** @type {const} */ (['web', 'email', 'tui'])) {
  test(`finds ${surface} Stage 2 drops and shadowing`, () => {
    const base = tree({ id: 'section', ...tree(
      heading('lost', 'a'), heading('suppressed', 'a'), heading('literal', 'a'),
      { ...heading('shadowed', 'a'), text: 'Workshop' }, heading('fallback', 'a', { fallback: 'Visit' }),
    ) });
    const stage2 = tree({ id: 'section', ...tree(
      { ...heading('suppressed', 'a'), hidden: true },
      { id: 'literal', type: 'heading', text: 'Workshop', boundFieldRefs: ['a'] },
      { ...heading('shadowed', 'a'), text: 'Other copy' }, heading('fallback', 'a'),
    ) });
    const { issues } = auditBindings(input({ [surface]: base }, [field('a')], { a: 'Workshop' }, {
      [surface]: stage2,
    }));
    assert.deepEqual(issues.map(({ code, blockId }) => [code, blockId]), [
      ['overlay-binding-drop', 'lost'], ['overlay-binding-drop', 'suppressed'], ['overlay-binding-drop', 'literal'],
      ['overlay-binding-shadow', 'shadowed'], ['overlay-binding-shadow', 'fallback'],
    ]);
    assert.ok(issues.every((issue) => issue.surface === surface && issue.stage === 2));
    assert.deepEqual(issues[0].actions, [{ kind: 'bind', field: 'a', candidates: [{ field: 'a', mode: 'text' }] }]);
  });
}

test('detects Stage 2 schema and document overrides', () => {
  const base = { ...tree({ id: 'body', type: 'paragraph', binding: { field: 'body' } }), boundFieldRefs: ['count'] };
  const schema = [field('count', 'number'), field('body', 'portableDoc')];
  const content = { blocks: [{ type: 'text', text: 'Workshop' }] };
  const changed = { ...base, schema: { type: 'page', fields: [field('count', 'boolean'), schema[1]] },
    doc: { count: 0, body: { blocks: [] } } };
  const state = input({ tui: base }, schema, { count: 0, body: content }, { tui: changed });
  assert.deepEqual(auditBindings(state).issues.map(({ code, field }) => [code, field]), [
    ['overlay-binding-shadow', 'count'], ['overlay-binding-shadow', 'body'],
  ]);
  const same = { ...base, doc: { body: { blocks: [{ text: 'Workshop', type: 'text' }] }, count: 0 } };
  assert.deepEqual(auditBindings({ ...state, overlays: { tui: same } }).issues, []);
});

test('detects shadowing in Email snapshots', () => {
  const section = { id: 'mail', type: 'section', blocks: [heading('title', 'title')] };
  const state = input({}, [field('title')], { title: 'Workshop' });
  const email = transformWebToMail(section, state);
  const changed = structuredClone(email);
  changed.chunks[0].nodes[0].boundFields[0].value = 'Substituted';
  state.surfaces.email = email;
  state.overlays = { email: changed };
  assert.deepEqual(codes(auditBindings(state)), ['overlay-binding-shadow']);
});

test('requires a Stage 1 checkpoint', () => {
  assert.throws(() => auditBindings(input({}, [])), /checkpoint/);
  assert.throws(() => auditBindings(input({ web: tree() }, [], {}, { tui: tree() })), /tui overlay/);
});
