import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectBlock, resolveBlockValue } from '../model/binding.js';
import { applyBindingOp } from '../ops/binding.js';
import { filterCompatibleFields, planInlineFieldInsertion, rankFieldSuggestions } from './field-autocomplete.js';

/** @import { FieldSchema } from '../model/binding.js' */
/** @typedef {Parameters<typeof rankFieldSuggestions>[1]} Context */

/** @param {string} name @param {FieldSchema['type']} [type] @param {string} [title] @returns {FieldSchema} */
const field = (name, type = 'string', title = name) => ({ name, type, title });

/** @param {FieldSchema[]} fields */
const schema = (...fields) => ({ type: 'page', fields });

test('ranks paths, labels, prefixes and type-compatible fallbacks deterministically', () => {
  const fields = [field('unrelated'), field('title', 'text'), field('story.title'), field('card', 'image', 'Title'),
    field('another', 'string', 'Title'), field('title_text', 'text'), field('summary', 'text', 'Title update')];
  /** @type {Context} */
  const context = { slot: 'heading', surface: 'email', query: '  DOC.Title  ' };
  const rows = rankFieldSuggestions(schema(...fields), context);
  assert.deepEqual(rows.map((row) => row.kind === 'field' && [row.reference, row.match]), [
    ['doc.title', 'exact'], ['doc.another', 'exact'], ['doc.story.title', 'exact'],
    ['doc.summary', 'prefix'], ['doc.title_text', 'prefix'], ['doc.unrelated', 'compatible'],
  ]);
  assert.deepEqual(rankFieldSuggestions(schema(...fields.toReversed()), context), rows);
  const bare = rankFieldSuggestions(schema(field('story.contest', 'string', 'Résumé Story')),
    { ...context, query: 'resume sto' });
  assert.equal(bare[0].kind === 'field' && bare[0].match, 'prefix');
});

test('uses dots as path separators for qualified queries', () => {
  const doc = schema(field('hero'), field('hero.title', 'text'), field('hero.teaser'), field('hero_title'));
  /** @type {Context} */
  const context = { slot: 'heading', surface: 'email', query: 'doc.hero.' };
  const rows = rankFieldSuggestions(doc, context);
  assert.deepEqual(rows.map(({ reference }) => reference), ['doc.hero.teaser', 'doc.hero.title', 'doc.hero',
    'doc.hero_title']);
  assert.equal(rankFieldSuggestions(doc, { ...context, query: 'doc.hero.title' })[0].reference, 'doc.hero.title');
});

test('matches each Universal Block slot and infers the corresponding new field type and mode', () => {
  const all = schema(field('title'), field('body', 'text'), field('story', 'portableDoc'),
    field('photo', 'image'), field('destination', 'url'), field('visible', 'boolean'), field('count', 'number'));
  const cases = /** @type {const} */ ([
    ['heading', ['string', 'text'], 'string', 'text'],
    ['text', ['string', 'text', 'portableDoc'], 'text', 'text'],
    ['media', ['image'], 'image', 'media'],
    ['action', ['url'], 'url', 'link'],
    ['portableDoc', ['portableDoc'], 'portableDoc', 'rich'],
  ]);
  for (const [slot, types, type, mode] of cases) {
    assert.deepEqual(filterCompatibleFields(all, slot).map((entry) => entry.type), types);
    const rows = rankFieldSuggestions(all, { slot, query: 'doc.' });
    assert.equal(rows.length, types.length + 1);
    const proposal = rows.at(-1);
    assert.equal(proposal.kind, 'new');
    assert.equal(proposal.field.type, type);
    assert.equal(proposal.mode, mode);
  }
  assert.deepEqual(rankFieldSuggestions(all, { slot: 'text', surface: 'email' }).map((row) => row.mode),
    ['text', 'rich', 'text']);
});

test('normalizes the mail alias and honors inline creation capabilities and read-only context', () => {
  const doc = schema(field('title'));
  const email = rankFieldSuggestions(doc, { slot: 'heading', surface: 'email' });
  assert.deepEqual(rankFieldSuggestions(doc, { slot: 'heading', surface: 'mail' }), email);
  assert.deepEqual(email.map(({ kind, surface }) => [kind, surface]), [['field', 'email']]);
  for (const surface of /** @type {const} */ (['web', 'tui'])) {
    assert.deepEqual(rankFieldSuggestions(doc, { slot: 'heading', surface }).map(({ kind }) => kind), ['field', 'new']);
    assert.deepEqual(rankFieldSuggestions(doc, { slot: 'heading', surface, readOnly: true }).map(({ kind }) => kind),
      ['field']);
  }
  assert.deepEqual(rankFieldSuggestions({ ...doc, readOnly: true }, { slot: 'heading' }).map(({ kind }) => kind),
    ['field']);
  assert.deepEqual(rankFieldSuggestions(doc, { slot: 'heading', surface: /** @type {any} */ ('constructor') }), []);
});

test('sanitizes contextual slugs and reserves nested field roots and document value names', () => {
  const doc = schema(field('RESUME_STORY.title'), field('resume_story_2.caption', 'image'));
  const values = Object.create(null);
  Object.defineProperty(values, 'resume_story_3', { get() { throw new Error('getter ran'); } });
  const [row] = rankFieldSuggestions(doc, { slot: 'media', query: 'doc. Résumé Story!', values }).slice(-1);
  assert.deepEqual(row, { kind: 'new', label: '+ New field', field: field('resume_story_4', 'image', 'Résumé Story!'),
    reference: 'doc.resume_story_4', mode: 'media', surface: 'web' });

  const cases = [
    ['doc.', 'Primary Action', 'primary_action'], ['doc.123Go!', '', 'field_123_go'],
    ['doc.constructor', '', 'link'], ['doc.???', '', 'link'],
  ];
  for (const [query, label, name] of cases) {
    const [proposal] = rankFieldSuggestions(schema(), { slot: 'action', query, label });
    assert.equal(proposal.field.name, name);
  }
});

test('plans an existing binding using the canonical reference and applies it through the binding ops', () => {
  const state = { schema: schema(field('story.title')), doc: { story: { title: 'Live title' } },
    section: { blocks: [{ id: 'lead', type: 'heading', heading: 'Local title' }] } };
  const context = { slot: /** @type {const} */ ('heading'), query: 'doc.story.t', blockId: 'lead',
    surface: /** @type {const} */ ('mail') };
  const [row] = rankFieldSuggestions(state.schema, context);
  const plan = planInlineFieldInsertion(state.schema, context, row);
  assert.equal(plan.suggestion.reference, 'doc.story.title');
  assert.equal(plan.suggestion.surface, 'email');
  assert.deepEqual(plan.forward, [{ op: 'bind-field', id: 'lead', field: 'story.title', mode: 'text' }]);
  const { state: bound, inverse } = applyBindingOp(state, plan.forward[0]);
  assert.equal(projectBlock(bound.section.blocks[0], bound.doc).heading, 'Live title');
  assert.deepEqual(applyBindingOp(bound, inverse).state, state);
});

test('plans creation before attachment and preserves the local slot value until the field is written', () => {
  const state = { schema: schema(), doc: {}, section: { blocks: [{ id: 'cta', type: 'action', href: '/local' }] } };
  const context = { slot: /** @type {const} */ ('action'), blockId: 'cta', query: 'doc.event signup',
    surface: /** @type {const} */ ('tui') };
  const [proposal] = rankFieldSuggestions(state.schema, context);
  const plan = planInlineFieldInsertion(state.schema, context, proposal);
  assert.deepEqual(plan.forward, [
    { op: 'add-doc-field', field: field('event_signup', 'url', 'event signup') },
    { op: 'bind-field', id: 'cta', field: 'event_signup', mode: 'link' },
  ]);
  const added = applyBindingOp(state, plan.forward[0]);
  const bound = applyBindingOp(added.state, plan.forward[1]);
  const block = bound.state.section.blocks[0];
  assert.equal(resolveBlockValue(block, bound.state.doc), '/local');
  const written = applyBindingOp(bound.state, { op: 'set-bound-value', id: 'cta', value: '/signup' }).state;
  assert.equal(projectBlock(written.section.blocks[0], written.doc).href, '/signup');
  const detached = applyBindingOp(bound.state, bound.inverse).state;
  assert.deepEqual(applyBindingOp(detached, added.inverse).state, state);
});

test('refuses stale selections, collisions, unsupported actions, and missing edit targets', () => {
  const doc = schema(field('title'));
  const context = { slot: /** @type {const} */ ('heading'), blockId: 'lead', query: 'doc.subtitle' };
  const [existing, proposal] = rankFieldSuggestions(doc, context);
  assert.equal(planInlineFieldInsertion(schema(field('title', 'text')), context, existing), null);
  assert.equal(planInlineFieldInsertion(schema(), context, existing), null);
  assert.equal(planInlineFieldInsertion(schema(field('subtitle', 'image')), context, proposal), null);
  assert.equal(planInlineFieldInsertion(doc, { ...context, readOnly: true }, existing), null);
  assert.equal(planInlineFieldInsertion(doc, { ...context, surface: 'mail' }, proposal), null);
  assert.equal(planInlineFieldInsertion(doc, { ...context, blockId: ' ' }, existing), null);
});

test('ignores inherited data and safely rejects accessor-backed, duplicate, and unsafe fields', () => {
  let reads = 0;
  const getter = { get() { reads++; throw new Error('getter ran'); } };
  const fields = [field('safe'), field('article.__proto__.title'), field('constructor'), field('prototype'),
    field('duplicate'), field('duplicate', 'image'), Object.create({ name: 'inherited', type: 'string' }),
    Object.defineProperty({}, 'name', getter), Object.defineProperty(field('virtual'), 'title', getter)];
  Object.defineProperty(fields, '10', getter);
  Object.setPrototypeOf(fields, Object.assign(Object.create(Array.prototype), { 9: field('inherited_index') }));
  assert.deepEqual(filterCompatibleFields({ fields }, 'heading'), [field('safe')]);
  assert.deepEqual(filterCompatibleFields(Object.create({ fields }), 'heading'), []);
  assert.deepEqual(filterCompatibleFields(Object.defineProperty({ fields }, 'fields', getter), 'heading'), []);

  const context = { slot: /** @type {const} */ ('heading'), blockId: 'lead' };
  const doc = schema(field('safe'));
  assert.deepEqual(rankFieldSuggestions(doc, Object.defineProperty({ ...context }, 'surface', getter)), []);
  assert.deepEqual(rankFieldSuggestions(doc, Object.defineProperty({ ...context }, 'query', getter)), []);
  const fenced = Object.defineProperty({ ...context }, 'readOnly', getter);
  const [row] = rankFieldSuggestions(doc, fenced);
  assert.equal(rankFieldSuggestions(doc, fenced).length, 1);
  assert.equal(planInlineFieldInsertion(doc, fenced, row), null);
  assert.equal(planInlineFieldInsertion(doc, context, Object.defineProperty({ ...row }, 'field', getter)), null);
  assert.equal(reads, 0);
});

test('freezes detached results without freezing or mutating caller-owned data', () => {
  const source = { ...field('title'), required: true };
  const doc = schema(source);
  const context = { slot: /** @type {const} */ ('heading'), blockId: 'lead' };
  const filtered = filterCompatibleFields(doc, 'heading');
  const ranked = rankFieldSuggestions(doc, context);
  const plan = planInlineFieldInsertion(doc, context, ranked[1]);
  for (const output of [filtered, ...filtered, ranked, ...ranked, ...ranked.map((row) => row.field),
    plan, plan.suggestion, plan.suggestion.field, plan.forward, ...plan.forward]) assert(Object.isFrozen(output));
  assert.notEqual(filtered[0], source);
  assert.equal(filtered[0].required, true);
  assert.equal(source.title, 'title');
  source.title = 'Edited';
  assert.equal(ranked[0].field.title, 'title');
  assert.deepEqual(doc.fields, [source]);
});
