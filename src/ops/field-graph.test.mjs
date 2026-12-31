import { deepEqual, equal, throws } from 'node:assert/strict';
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
const codes = ({ findings }) => findings.map(({ code }) => code);
const changeType = (graph, field, type, doc = {}) => planFieldCascade(graph, { kind: 'type-change', field, type }, doc);
/** @param {import('./field-graph.js').Surface} [surface] */
const promote = (graph, field, id, surface = 'web') => planFieldCascade(graph, { kind: 'promote', field, id, surface });

function freeze(data) {
  for (const child of Object.values(data))
    if (child !== null && typeof child === 'object') freeze(child);
  return Object.freeze(data);
}

test('indexes both directions through native projections', () => {
  const fields = schema(field('story.title'), field('summary'), field('unused'));
  const web = section({ ...bound('hero', 'story.title', 'heading', 'text'), ...refs('story.title', 'summary') },
    bound('teaser', 'summary'), local('divider'));
  const email = transformWebToMail(web, { schema: fields });
  const tui = transformWebToTui(web);
  const graph = buildFieldGraph(fields, { tui, email, web });

  const radius = fieldBlastRadius(graph, 'story.title');
  deepEqual(radius.surfaces, ['web', 'email', 'tui']);
  deepEqual(radius.ids, ['hero']);
  deepEqual(radius.edges.map(({ path, token, direct }) => [path, token, direct]), [
    ['web.blocks[0]', 'doc.story.title', true],
    ['email.chunks[0].nodes[0]', 'doc.story.title', true],
    ['tui.nodes[0].block', 'doc.story.title', true],
  ]);
  for (const surface of radius.surfaces) {
    const elements = graph.byElement[surface];
    deepEqual(elements.get('hero').edges.map(({ field }) => field).sort(), ['story.title', 'summary']);
    deepEqual(elements.get('divider').edges, []);
  }
  deepEqual(graph.orphanFields, ['unused']);
  deepEqual(graph.conflicts, [{ code: 'fan-out', field: 'summary', ids: ['hero', 'teaser'] }]);
});

test('tracks nested blocks and literal doc segments', () => {
  const web = section({ ...section(bound('__proto__', 'doc.title')), id: 'nested' }, bound('title', 'title'));
  const graph = buildFieldGraph(schema(field('title'), field('doc.title')), { web });
  const edge = graph.byElement.web.get('__proto__').edges[0];

  deepEqual(edge, { surface: 'web', id: '__proto__', path: 'web.blocks[0].blocks[0]',
    field: 'doc.title', token: 'doc.doc.title', direct: true });
  deepEqual(fieldBlastRadius(graph, 'unknown').edges, []);
});

test('finds orphans, dangling bindings and invalid references', () => {
  const graph = buildFieldGraph(schema(field('unused'), field('title')), { web: section(
    bound('missing', 'missing'), bound('unsafe', 'constructor.field'), bound('wrong-type', 'title', 'image'),
    { ...local('ref'), ...refs('undeclared', 'undeclared', 'bad path') },
    { ...local('invalid-intent'), intent: { boundFieldRefs: 'unused' } },
  ) });

  deepEqual(graph.orphanFields, ['unused']);
  deepEqual(graph.danglingFields, ['missing', 'undeclared']);
  deepEqual(codes(graph), [
    'binding-field', 'binding-path', 'binding-type', 'binding-path', 'intent-refs',
  ]);
  equal(graph.byField.get('undeclared').length, 1);
  deepEqual(graph.byElement.web.get('invalid-intent').edges, []);
});

test('refuses ambiguous graph inputs', () => {
  throws(() => buildFieldGraph(schema(field('title'), field('title'))), { code: 'field-name' });
  const duplicate = section(local('same'), local('same'));
  throws(() => buildFieldGraph(schema(), { web: duplicate }), { code: 'block-id' });
});

test('refuses malformed surface containers', () => {
  for (const input of [{ web: null }, { web: 'bad' }, { email: { chunks: null } }, { tui: { nodes: null } }]) {
    throws(() => buildFieldGraph(schema(), /** @type {any} */ (input)), { name: 'OpRefused', code: 'surface' });
  }
});

test('renames bindings and references in a detached preview', () => {
  const fields = freeze(schema({ ...field('title'), key: 'heading-key' }, field('other')));
  const web = freeze(section(bound('hero', 'title'), bound('aside', 'title')));
  const email = freeze(section({ ...local('hero'), ...refs('title') }));
  const tui = freeze(section(bound('hero', 'title')));
  const graph = buildFieldGraph(fields, { web, email, tui });
  const plan = planFieldCascade(graph, { kind: 'rename', field: 'title', to: 'story.heading' });

  deepEqual(actions(plan), [
    ['web', 'hero', 'retarget'], ['web', 'aside', 'retarget'], ['email', 'hero', 'retarget'],
    ['tui', 'hero', 'retarget'],
  ]);
  deepEqual(plan.radius.conflicts, [{ code: 'fan-out', field: 'title', ids: ['hero', 'aside'] }]);
  deepEqual(plan.findings, []);
  deepEqual(plan.schema.fields, [{ ...fields.fields[0], name: 'story.heading' }, fields.fields[1]]);
  plan.radius.edges[0].field = 'other';
  plan.schema.fields[1].title = 'Changed';
  equal(graph.byField.get('title')[0].field, 'title');
  equal(graph.schema.fields[1].title, 'other');
});

test('checks rename destinations', () => {
  const fields = schema(field('title'), field('subtitle'), field('story.body'));
  const graph = buildFieldGraph(fields, { web: section(bound('hero', 'title'), bound('stale', 'alias')) });
  const rename = (to, doc = {}) => planFieldCascade(graph, { kind: 'rename', field: 'title', to }, doc);
  equal(rename('subtitle').findings[0].code, 'field-name');
  equal(rename('story').findings[0].code, 'field-overlap');
  equal(rename('alias').findings[0].code, 'field-target-in-use');
  equal(rename('story.caption', { story: { caption: null } }).findings[0].code, 'field-value-exists');
  equal(rename('category.title', { category: [] }).findings[0].code, 'binding-path');
  deepEqual(rename('title.more', { title: 'Introduction' }).findings, []);
  deepEqual(rename('title').impacts, []);
  throws(() => rename('prototype.alias'), { code: 'field-name' });
  throws(() => planFieldCascade(graph, { kind: 'delete', field: 'unknown' }), { code: 'binding-field' });
});

test('type changes check consumers and live values', () => {
  const graph = buildFieldGraph(schema(field('body')), {
    web: section(bound('story', 'body', 'paragraph', 'text'), bound('hero', 'body', 'heading')),
    email: section({ ...local('quote'), ...refs('body') }),
    tui: section(bound('hero', 'body', 'heading')),
  });
  const plan = changeType(graph, 'body', 'portableDoc', { body: 'News' });

  equal(plan.schema.fields[0].type, 'portableDoc');
  deepEqual(actions(plan), [
    ['web', 'story', 'retain'], ['web', 'hero', 'needs-decision'], ['email', 'quote', 'refresh'],
    ['tui', 'hero', 'needs-decision'],
  ]);
  deepEqual(plan.findings.map(({ code, path }) => [code, path]), [
    ['binding-value', 'body'], ['binding-type', 'web.blocks[1]'], ['binding-type', 'tui.blocks[0]'],
  ]);
  const compatible = changeType(graph, 'body', 'text', { body: '' });
  deepEqual(compatible.findings, []);
  deepEqual(changeType(graph, 'body', 'string').impacts, []);
});

test('type changes keep compatible length bounds', () => {
  const constraints = { minLength: 4, maxLength: 6 };
  const web = section(...['/x', '/home', '/archive'].map((text) => ({
    ...bound(text, 'body', 'field-bound'), text,
  })));
  for (const [from, to] of /** @type {const} */ ([['string', 'text'], ['text', 'string'], ['url', 'text']])) {
    const graph = buildFieldGraph(schema({ ...field('body', from), constraints }), { web });
    const plan = changeType(graph, 'body', to);
    deepEqual(plan.schema.fields[0].constraints, constraints);
    deepEqual(plan.impacts.map(({ action }) => action), ['needs-decision', 'retain', 'needs-decision']);
  }
});

test('checks schema and values for unused fields', () => {
  const graph = buildFieldGraph(schema({ ...field('quantity', 'number'), default: 0, constraints: { min: 0 } }));
  const plan = changeType(graph, 'quantity', 'boolean', { quantity: 0 });
  equal(plan.schema, null);
  deepEqual(plan.impacts, []);
  deepEqual(codes(plan), ['field-constraints', 'binding-value']);
});

test('deletion flags surviving references', () => {
  const graph = buildFieldGraph(schema(field('caption'), field('unused')), {
    web: section(bound('photo', 'caption')), email: section({ ...local('email-note'), ...refs('caption') }),
  });
  const plan = planFieldCascade(graph, { kind: 'delete', field: 'caption' });
  equal(plan.to, null);
  deepEqual(plan.schema.fields, [field('unused')]);
  deepEqual(actions(plan), [['web', 'photo', 'detach'], ['email', 'email-note', 'remove-reference']]);
  deepEqual(plan.findings.map(({ code, path }) => [code, path]), [
    ['orphan-binding', 'web.blocks[0]'], ['orphan-binding', 'email.blocks[0]'],
  ]);
  const unused = planFieldCascade(graph, { kind: 'delete', field: 'unused' });
  deepEqual(unused.impacts, []);
  deepEqual(unused.findings, []);
});

test('promotion uses the selected copy', () => {
  const web = freeze(section(local('hero', 'heading', 'Web copy')));
  const email = transformWebToMail(section(local('hero', 'heading', 'Email copy')));
  const tui = transformWebToTui(web);
  const graph = buildFieldGraph(schema(), { web, email, tui });
  const plan = promote(graph, field('story.title'), 'hero', 'email');

  equal(plan.from, null);
  deepEqual(plan.schema.fields, [{ ...field('story.title'), default: 'Email copy' }]);
  deepEqual(actions(plan), [['web', 'hero', 'bind'], ['email', 'hero', 'bind'], ['tui', 'hero', 'bind']]);
  deepEqual(plan.radius.surfaces, ['web', 'email', 'tui']);
  deepEqual(plan.findings, []);
  equal(graph.byField.has('story.title'), false);
});

test('promotion flags peer and name conflicts', () => {
  const graph = buildFieldGraph(schema(field('existing')), {
    web: section(local('hero')), email: section(bound('hero', 'existing')),
    tui: section(local('hero', 'image'), bound('stale', 'replacement')),
  });
  const plan = promote(graph, field('replacement'), 'hero');
  deepEqual(actions(plan), [
    ['web', 'hero', 'bind'], ['email', 'hero', 'needs-decision'], ['tui', 'hero', 'needs-decision'],
  ]);
  deepEqual(codes(plan), ['create-field', 'binding-type', 'field-target-in-use']);
  deepEqual(plan.radius.conflicts, [{ code: 'fan-out', field: 'replacement', ids: ['stale', 'hero'] }]);
  equal(promote(graph, field('existing'), 'hero').schema, null);
  equal(promote(graph, field('asset', 'image'), 'hero').schema, null);
  throws(() => promote(graph, field('newField'), 'absent', 'email'), { code: 'block-id' });
});

test('snapshots model data for later promotion', () => {
  const fields = schema(field('caption'));
  const web = section({ id: 'asset', type: 'image', content: { src: '/image.png', alt: 'Original' } });
  const graph = buildFieldGraph(fields, { web });
  web.blocks[0].content.alt = 'Edited';
  fields.fields[0].title = 'Edited';
  const plan = promote(graph, field('picture', 'image'), 'asset');
  deepEqual(plan.schema.fields[1].default, { src: '/image.png', alt: 'Original' });
  equal(plan.schema.fields[0].title, 'caption');
  const hits = { count: 0 };
  const unsafe = section({ ...local('unsafe'), get text() { hits.count++; return ''; } });
  throws(() => buildFieldGraph(schema(), { web: unsafe }), { code: 'graph-data' });
  equal(hits.count, 0);
});
