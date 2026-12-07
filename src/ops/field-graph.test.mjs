import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFieldGraph, fieldBlastRadius, planFieldCascade } from './field-graph.js';
import { transformWebToMail } from './mail-transform.js';
import { transformWebToTui } from './tui-transform.js';

/** @typedef {import('../model/binding.js').FieldSchema['type']} Type */
/** @param {string} name @param {Type} type */
const field = (name, type = 'string') => ({ name, type, title: name });
const schema = (...fields) => ({ type: 'article', fields });
const section = (...blocks) => ({ type: /** @type {const} */ ('section'), id: 'article', blocks });
const local = (id, type = 'text', text = 'First edition') => ({ id, type, text });
/** @param {string} id @param {string} name @param {string} [type]
 * @param {import('../model/binding.js').FieldBinding['mode']} [mode]
 */
const bound = (id, name, type = 'text', mode = undefined) => ({
  ...local(id, type), binding: { field: name, ...(mode === undefined ? {} : { mode }) },
});
const refs = (...boundFieldRefs) => ({ intent: { boundFieldRefs } });
const actions = (plan) => plan.impacts.map(({ surface, id, action }) => [surface, id, action]);

function freeze(data) {
  for (const child of Object.values(data))
    if (child !== null && typeof child === 'object') freeze(child);
  return Object.freeze(data);
}

test('indexes both directions through native email and TUI projections', () => {
  const fields = schema(field('story.title'), field('summary'), field('unused'));
  const web = section({ ...bound('hero', 'story.title', 'heading', 'text'), ...refs('story.title', 'summary') },
    bound('teaser', 'summary'), local('divider'));
  const email = transformWebToMail(web, { schema: fields });
  const tui = transformWebToTui(web);
  const graph = buildFieldGraph(fields, { tui, email, web });

  const radius = fieldBlastRadius(graph, 'story.title');
  assert.deepEqual(radius.surfaces, ['web', 'email', 'tui']);
  assert.deepEqual(radius.ids, ['hero']);
  assert.deepEqual(radius.edges.map(({ path, token, direct }) => [path, token, direct]), [
    ['web.blocks[0]', 'doc.story.title', true],
    ['email.chunks[0].nodes[0]', 'doc.story.title', true],
    ['tui.nodes[0].block', 'doc.story.title', true],
  ]);
  for (const surface of radius.surfaces) {
    const elements = graph.byElement[surface];
    assert.deepEqual(elements.get('hero').edges.map(({ field }) => field).sort(), ['story.title', 'summary']);
    assert.deepEqual(elements.get('divider').edges, []);
  }
  assert.deepEqual(graph.orphanFields, ['unused']);
  assert.deepEqual(graph.conflicts, [{ code: 'fan-out', field: 'summary', ids: ['hero', 'teaser'] }]);
});

test('tracks nested blocks and exact paths, even with a literal doc segment', () => {
  const web = section({ ...section(bound('__proto__', 'doc.title')), id: 'nested' }, bound('title', 'title'));
  const graph = buildFieldGraph(schema(field('title'), field('doc.title')), { web });
  const edge = graph.byElement.web.get('__proto__').edges[0];

  assert.deepEqual(edge, { surface: 'web', id: '__proto__', path: 'web.blocks[0].blocks[0]',
    field: 'doc.title', token: 'doc.doc.title', direct: true });
  assert.deepEqual(fieldBlastRadius(graph, 'unknown').edges, []);
});

test('distinguishes orphan fields, dangling bindings and invalid references', () => {
  const graph = buildFieldGraph(schema(field('unused'), field('title')), { web: section(
    bound('missing', 'missing'), bound('unsafe', 'constructor.field'), bound('wrong-type', 'title', 'image'),
    { ...local('ref'), ...refs('undeclared', 'undeclared', 'bad path') },
    { ...local('invalid-intent'), intent: { boundFieldRefs: 'unused' } },
  ) });

  assert.deepEqual(graph.orphanFields, ['unused']);
  assert.deepEqual(graph.danglingFields, ['missing', 'undeclared']);
  assert.deepEqual(graph.findings.map(({ code }) => code), [
    'binding-field', 'binding-path', 'binding-type', 'binding-path', 'intent-refs',
  ]);
  assert.equal(graph.byField.get('undeclared').length, 1);
  assert.deepEqual(graph.byElement.web.get('invalid-intent').edges, []);
});

test('refuses ambiguous graph inputs', () => {
  assert.throws(() => buildFieldGraph(schema(field('title'), field('title'))), { code: 'field-name' });
  const duplicate = section(local('same'), local('same'));
  assert.throws(() => buildFieldGraph(schema(), { web: duplicate }), { code: 'block-id' });
  assert.throws(() => buildFieldGraph(schema(), { web: null }), { code: 'surface' });
});

test('renames bindings and references in a detached preview', () => {
  const fields = freeze(schema({ ...field('story.title'), key: 'heading-key' }, field('other')));
  const web = freeze(section(bound('hero', 'story.title'), bound('aside', 'story.title')));
  const email = freeze(section({ ...local('hero'), ...refs('story.title') }));
  const tui = freeze(section(bound('hero', 'story.title')));
  const graph = buildFieldGraph(fields, { web, email, tui });
  const doc = freeze({ story: { title: 'Live title' } });
  const request = /** @type {const} */ ({ kind: 'rename', field: 'story.title', to: 'story.heading' });
  const plan = planFieldCascade(graph, request, doc);

  assert.deepEqual(actions(plan), [
    ['web', 'hero', 'retarget'], ['web', 'aside', 'retarget'], ['email', 'hero', 'retarget'],
    ['tui', 'hero', 'retarget'],
  ]);
  assert.deepEqual(plan.radius.conflicts, [{ code: 'fan-out', field: 'story.title', ids: ['hero', 'aside'] }]);
  assert.deepEqual(plan.findings, []);
  assert.deepEqual(plan.schema.fields, [{ ...fields.fields[0], name: 'story.heading' }, fields.fields[1]]);
  plan.radius.edges[0].field = 'other';
  plan.schema.fields[1].title = 'Changed';
  assert.equal(graph.byField.get('story.title')[0].field, 'story.title');
  assert.equal(graph.schema.fields[1].title, 'other');
});

test('checks rename destinations', () => {
  const fields = schema(field('title'), field('subtitle'), field('story.body'));
  const graph = buildFieldGraph(fields, { web: section(bound('hero', 'title'), bound('stale', 'alias')) });
  const rename = (to, doc = {}) => planFieldCascade(graph, { kind: 'rename', field: 'title', to }, doc);
  assert.equal(rename('subtitle').findings[0].code, 'field-name');
  assert.equal(rename('story').findings[0].code, 'field-overlap');
  assert.equal(rename('alias').findings[0].code, 'field-target-in-use');
  assert.equal(rename('story.caption', { story: { caption: null } }).findings[0].code, 'field-value-exists');
  assert.equal(rename('category.title', { category: [] }).findings[0].code, 'binding-path');
  assert.deepEqual(rename('title.more', { title: 'Introduction' }).findings, []);
  assert.deepEqual(rename('title').impacts, []);
  assert.throws(() => rename('prototype.alias'), { code: 'field-name' });
  assert.throws(() => planFieldCascade(graph, { kind: 'delete', field: 'unknown' }), { code: 'binding-field' });
});

test('type changes check consumers and live values', () => {
  const graph = buildFieldGraph(schema(field('body')), {
    web: section(bound('story', 'body', 'paragraph', 'text'), bound('hero', 'body', 'heading')),
    email: section({ ...local('quote'), ...refs('body') }),
    tui: section(bound('hero', 'body', 'heading')),
  });
  const plan = planFieldCascade(graph, { kind: 'type-change', field: 'body', type: 'portableDoc' }, { body: 'News' });

  assert.equal(plan.schema.fields[0].type, 'portableDoc');
  assert.deepEqual(actions(plan), [
    ['web', 'story', 'retain'], ['web', 'hero', 'needs-decision'], ['email', 'quote', 'refresh'],
    ['tui', 'hero', 'needs-decision'],
  ]);
  assert.deepEqual(plan.findings.map(({ code, path }) => [code, path]), [
    ['binding-value', 'body'], ['binding-type', 'web.blocks[1]'], ['binding-type', 'tui.blocks[0]'],
  ]);
  const compatible = planFieldCascade(graph, { kind: 'type-change', field: 'body', type: 'text' }, { body: '' });
  assert.deepEqual(compatible.findings, []);
  assert.deepEqual(planFieldCascade(graph, { kind: 'type-change', field: 'body', type: 'string' }).impacts, []);
});

test('checks schema and values even for unreferenced fields', () => {
  const graph = buildFieldGraph(schema({ ...field('quantity', 'number'), default: 0, constraints: { min: 0 } }));
  const plan = planFieldCascade(graph, { kind: 'type-change', field: 'quantity', type: 'boolean' }, { quantity: 0 });
  assert.equal(plan.schema, null);
  assert.deepEqual(plan.impacts, []);
  assert.deepEqual(plan.findings.map(({ code }) => code), ['field-constraints', 'binding-value']);
});

test('deletion lists bindings and references to resolve', () => {
  const graph = buildFieldGraph(schema(field('caption'), field('unused')), {
    web: section(bound('photo', 'caption')), email: section({ ...local('email-note'), ...refs('caption') }),
  });
  const plan = planFieldCascade(graph, { kind: 'delete', field: 'caption' });
  assert.equal(plan.to, null);
  assert.deepEqual(plan.schema.fields, [field('unused')]);
  assert.deepEqual(actions(plan), [['web', 'photo', 'detach'], ['email', 'email-note', 'remove-reference']]);
  assert.deepEqual(plan.findings.map(({ code, path }) => [code, path]), [
    ['orphan-binding', 'web.blocks[0]'], ['orphan-binding', 'email.blocks[0]'],
  ]);
  const unused = planFieldCascade(graph, { kind: 'delete', field: 'unused' });
  assert.deepEqual(unused.impacts, []);
  assert.deepEqual(unused.findings, []);
});

test('promotion seeds the field from the selected copy', () => {
  const web = freeze(section(local('hero', 'heading', 'Web copy')));
  const email = transformWebToMail(section(local('hero', 'heading', 'Email copy')));
  const tui = transformWebToTui(web);
  const graph = buildFieldGraph(schema(), { web, email, tui });
  const request = freeze({ kind: 'promote', field: field('story.title'), surface: 'email', id: 'hero' });
  const plan = planFieldCascade(graph, request);

  assert.equal(plan.from, null);
  assert.deepEqual(plan.schema.fields, [{ ...field('story.title'), default: 'Email copy' }]);
  assert.deepEqual(actions(plan), [['web', 'hero', 'bind'], ['email', 'hero', 'bind'], ['tui', 'hero', 'bind']]);
  assert.deepEqual(plan.radius.surfaces, ['web', 'email', 'tui']);
  assert.deepEqual(plan.findings, []);
  assert.equal(graph.byField.has('story.title'), false);
});

test('promotion reports incompatible peers and name collisions', () => {
  const graph = buildFieldGraph(schema(field('existing')), {
    web: section(local('hero')), email: section(bound('hero', 'existing')),
    tui: section(local('hero', 'image'), bound('stale', 'replacement')),
  });
  const promote = (name, type = /** @type {Type} */ ('string')) => planFieldCascade(graph, {
    kind: 'promote', surface: 'web', id: 'hero', field: field(name, type),
  });
  const plan = promote('replacement');
  assert.deepEqual(actions(plan), [
    ['web', 'hero', 'bind'], ['email', 'hero', 'needs-decision'], ['tui', 'hero', 'needs-decision'],
  ]);
  assert.deepEqual(plan.findings.map(({ code }) => code), ['create-field', 'binding-type', 'field-target-in-use']);
  assert.deepEqual(plan.radius.conflicts, [{ code: 'fan-out', field: 'replacement', ids: ['stale', 'hero'] }]);
  assert.equal(promote('existing').schema, null);
  assert.equal(promote('asset', 'image').schema, null);
  assert.throws(() => planFieldCascade(graph, {
    kind: 'promote', field: field('newField'), surface: 'email', id: 'absent',
  }), { code: 'block-id' });
});

test('snapshots model data for later promotion', () => {
  const fields = schema(field('caption'));
  const web = section({ id: 'asset', type: 'image', content: { src: '/image.png', alt: 'Original' } });
  const graph = buildFieldGraph(fields, { web });
  web.blocks[0].content.alt = 'Edited';
  fields.fields[0].title = 'Edited';
  const plan = planFieldCascade(graph, {
    kind: 'promote', field: field('picture', 'image'), surface: 'web', id: 'asset',
  });
  assert.deepEqual(plan.schema.fields[1].default, { src: '/image.png', alt: 'Original' });
  assert.equal(plan.schema.fields[0].title, 'caption');
  const hits = { count: 0 };
  const unsafe = section({ ...local('unsafe'), get text() { hits.count++; return ''; } });
  assert.throws(() => buildFieldGraph(schema(), { web: unsafe }), { code: 'graph-data' });
  assert.equal(hits.count, 0);
});
