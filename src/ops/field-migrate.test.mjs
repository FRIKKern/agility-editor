import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFieldMigration, planFieldMigration, undoFieldMigration } from './field-migrate.js';
import { transformWebToMail, verifyMailIntegrity } from './mail-transform.js';
import { OpRefused } from './place.js';
import { transformWebToTui, verifyTuiSurfaceIntegrity } from './tui-transform.js';

const field = (name, type = /** @type {import('../model/binding.js').FieldSchema['type']} */ ('string')) => ({
  name, title: name, type,
});
const block = (name, type = 'paragraph') => ({ id: name, type, binding: { field: name, fallback: 'Pending' } });
const rename = /** @type {const} */ ({ op: 'renameField', from: 'copy.title', to: 'copy.heading' });
const web = { id: 'sample', type: /** @type {const} */ ('section'), blocks: [block('copy.title')] };
const fixture = () => ({ fields: { copy: { title: 'Sample', aside: 'Other' } },
  schema: { type: 'page', fields: [field('copy.title'), field('copy.aside')] }, ...structuredClone(web) });
const refused = (code) => (error) => error instanceof OpRefused && error.code === code;

function freeze(value) {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
  return value;
}

function roundTrip(doc, surfaces, result) {
  const restored = undoFieldMigration(result.doc, result.surfaces, result.inverse);
  assert.deepEqual(restored, { doc, surfaces });
  assert.notEqual(restored.doc.fields, doc.fields);
}

test('rename rewrites document, Web, both Email aliases and projected TUI references', () => {
  const doc = fixture();
  doc.blocks[0].intent = { boundFieldRefs: ['copy.title'] };
  const section = { ...web, blocks: doc.blocks };
  const context = { doc: doc.fields, schema: doc.schema };
  const mail = transformWebToMail(section, context);
  const tui = transformWebToTui(section);
  const surfaces = freeze({ web: structuredClone(web), email: mail, mail, tui });
  freeze(doc);
  const plan = planFieldMigration(doc, surfaces, rename);
  assert.deepEqual(planFieldMigration(doc, surfaces, rename), plan);
  assert.ok(['doc', 'web', 'email', 'mail', 'tui'].every(key => plan.rewrites.some(r => r.path.startsWith(key + '.'))));
  const result = applyFieldMigration(doc, surfaces, rename);
  assert.deepEqual(result.plan, plan);
  assert.deepEqual(result.doc.fields.copy, { heading: 'Sample', aside: 'Other' });
  assert.equal(result.doc.schema.fields[0].name, 'copy.heading');
  assert.deepEqual(result.doc.blocks[0].intent.boundFieldRefs, ['copy.heading']);
  assert.equal(result.surfaces.web.blocks[0].binding.fallback, 'Pending');
  assert.equal(result.surfaces.tui.nodes[0].fieldToken, 'doc.copy.heading');
  assert.deepEqual(verifyTuiSurfaceIntegrity(result.surfaces.tui), []);
  for (const key of ['email', 'mail']) {
    const context = { doc: result.doc.fields, schema: result.doc.schema };
    const renamed = { ...section, blocks: result.doc.blocks };
    assert.deepEqual(verifyMailIntegrity(renamed, result.surfaces[key], context), { ok: true, findings: [] });
  }
  assert.equal(doc.blocks[0].binding.field, 'copy.title');
  assert.equal(surfaces.tui.nodes[0].fieldKey, 'copy.title');
  roundTrip(doc, surfaces, result);
});

test('split routes nested bindings to a chosen part and keeps the tail in the last field', () => {
  const surfaces = { web: { blocks: [{ ...web, blocks: [block('label')] }] },
    email: { blocks: [block('label')] }, tui: { blocks: [block('label')] } };
  const doc = { fields: { label: 'Work / Draft / 04' } };
  const result = applyFieldMigration(doc, surfaces, {
    op: 'splitField', from: 'label', into: ['group', 'entry'], bindTo: 'entry', separator: ' / ',
  });
  assert.deepEqual(result.doc.fields, { group: 'Work', entry: 'Draft / 04' });
  assert.equal(result.surfaces.web.blocks[0].blocks[0].binding.field, 'entry');
  assert.equal(result.surfaces.email.blocks[0].binding.field, 'entry');
  assert.equal(result.surfaces.tui.blocks[0].binding.field, 'entry');
  roundTrip(doc, surfaces, result);
});

test('merge rewrites all sources and coalesces duplicate intent references', () => {
  const doc = { fields: { part: 'Draft', version: '2' }, schema: { type: 'page',
    fields: [field('part'), field('version')] } };
  const surfaces = { mail: { blocks: [block('part'), { ...block('version'),
    intent: { boundFieldRefs: ['part', 'version'] } }] } };
  const result = applyFieldMigration(doc, surfaces, {
    op: 'mergeFields', from: ['part', 'version'], to: 'label', separator: ' / ',
  });
  assert.deepEqual(result.doc.fields, { label: 'Draft / 2' });
  assert.deepEqual(result.surfaces.mail.blocks.map(b => b.binding.field), ['label', 'label']);
  assert.deepEqual(result.surfaces.mail.blocks[1].intent.boundFieldRefs, ['label']);
  assert.deepEqual(result.plan.warnings.map(w => w.field), ['label']);
  roundTrip(doc, surfaces, result);
});

/** @type {Parameters<typeof applyFieldMigration>[2][]} */
const mailMigrations = [
  { op: 'splitField', from: 'label', into: ['group', 'entry'], separator: ' / ' },
  { op: 'mergeFields', from: ['label', 'edition'], to: 'caption', separator: ' / ' },
];

for (const migration of mailMigrations) {
  test(`${migration.op} replaces projected field metadata`, () => {
    const section = { ...web, blocks: [block('label'), block('edition')] };
    const schema = { type: 'page', fields: [
      { ...field('label'), required: true, constraints: { minLength: 3 }, default: 'Draft', key: 'storedLabel' },
      { ...field('edition'), required: false, constraints: { maxLength: 8 }, default: 'First', key: 'storedEdition' },
    ] };
    const doc = { ...section, schema, fields: { label: 'Daily / Draft', edition: 'Second' } };
    const surfaces = { mail: transformWebToMail(section, { doc: doc.fields, schema }) };
    const result = applyFieldMigration(doc, surfaces, migration);
    const migrated = { ...section, blocks: result.doc.blocks };
    const context = { doc: result.doc.fields, schema: result.doc.schema };
    assert.deepEqual(verifyMailIntegrity(migrated, result.surfaces.mail, context), { ok: true, findings: [] });
    roundTrip(doc, surfaces, result);
  });
}

test('explicit merge precedence records the discarded value and keeps it available to undo', () => {
  const doc = { fields: { chosen: false, earlier: { text: 'Draft' } } };
  const surfaces = { tui: { blocks: [block('chosen', 'toggle')] } };
  const result = applyFieldMigration(doc, surfaces, {
    op: 'mergeFields', from: ['chosen', 'earlier'], to: 'answer', take: 'chosen',
  });
  assert.deepEqual(result.doc.fields, { answer: false });
  assert.deepEqual(result.plan.conflicts, [{ field: 'earlier', before: { text: 'Draft' }, after: false }]);
  result.plan.conflicts[0].before.text = 'Amended';
  roundTrip(doc, surfaces, result);
});

test('coerce reports value and default conversions, loss, and an updated mode', () => {
  const doc = { fields: { count: '007' }, schema: { type: 'page',
    fields: [{ ...field('count'), default: '4' }] } };
  const surfaces = { tui: { blocks: [{ ...block('count', 'metric'), binding: { field: 'count', mode: 'text' } }] } };
  const migration = /** @type {const} */ ({ op: 'coerceFieldType', field: 'count', to: 'number' });
  const result = applyFieldMigration(doc, surfaces, migration);
  assert.equal(result.doc.fields.count, 7);
  assert.equal(result.doc.schema.fields[0].default, 4);
  assert.equal(result.surfaces.tui.blocks[0].binding.mode, 'value');
  assert.deepEqual(result.plan.coercions, [
    { field: 'count (default)', before: '4', after: 4 }, { field: 'count', before: '007', after: 7 },
  ]);
  assert.deepEqual(result.plan.warnings.map(w => w.field), ['count']);
  assert.deepEqual(planFieldMigration(result.doc, result.surfaces, migration).unchanged, ['count (default)', 'count']);
  roundTrip(doc, surfaces, result);
});

test('numeric coercion refuses overflow in stored values and schema defaults', () => {
  const migration = /** @type {const} */ ({ op: 'coerceFieldType', field: 'count', to: 'number' });
  const doc = { fields: { count: '1e309' } };
  assert.throws(() => planFieldMigration(doc, {}, migration), refused('field-coercion'));
  const schema = { type: 'page', fields: [{ ...field('count'), default: '-1e309' }] };
  const withDefault = { fields: { count: '42' }, schema };
  assert.throws(() => applyFieldMigration(withDefault, {}, migration), refused('field-coercion'));
  const finite = { fields: { count: String(Number.MAX_VALUE) } };
  assert.equal(applyFieldMigration(finite, {}, migration).doc.fields.count, Number.MAX_VALUE);
});

test('refusals leave every supplied surface and the document untouched', () => {
  const doc = freeze(fixture());
  const surfaces = freeze({ email: { blocks: [block('copy.title', 'heading')] }, web });
  assert.throws(() => applyFieldMigration(doc, surfaces, { ...rename, from: 'absent' }), refused('field-missing'));
  assert.throws(() => planFieldMigration(doc, surfaces, { ...rename, to: 'copy.aside' }), refused('field-exists'));
  assert.throws(() => applyFieldMigration(doc, surfaces, {
    op: 'splitField', from: 'copy.title', into: ['part', 'part'], separator: ' ',
  }), refused('field-exists'));
  assert.throws(() => applyFieldMigration(doc, surfaces, {
    op: 'coerceFieldType', field: 'copy.title', to: 'portableDoc',
  }), refused('binding-type'));
  assert.throws(() => applyFieldMigration(doc, {}, {
    op: 'coerceFieldType', field: 'copy.title', to: 'string', constraints: { min: 2 },
  }), refused('field-constraints'));
  assert.deepEqual(doc, fixture());
  assert.equal(surfaces.email.blocks[0].binding.field, 'copy.title');
});

test('malformed state or surface containers are refused without invoking accessors', () => {
  const doc = fixture();
  assert.throws(() => applyFieldMigration({ fields: [] }, {}, rename), refused('migration-state'));
  for (const surfaces of [[], { email: { blocks: {} } }, { tui: { nodes: [null] } }, { mail: null }])
    assert.throws(() => applyFieldMigration(doc, surfaces, rename), OpRefused);
  const accessor = { get blocks() { return assert.fail('unexpected getter'); } };
  assert.throws(() => applyFieldMigration(doc, { email: accessor }, rename), refused('migration-data'));
  const dangling = { web: { blocks: [block('absent')] } };
  assert.throws(() => applyFieldMigration(doc, dangling, rename), refused('binding-field'));
  assert.throws(() => applyFieldMigration(doc, {}, { ...rename, to: '__proto__.slot' }), refused('binding-path'));
});

test('undo preserves unrelated edits and refuses changes to migrated values or new dependencies', () => {
  const doc = fixture();
  const result = applyFieldMigration(doc, { web }, rename);
  result.doc.fields.copy.aside = 'New aside';
  result.surfaces.web.blocks[0].text = 'New local copy';
  result.surfaces.web.blocks.push(block('copy.aside'));
  const restored = undoFieldMigration(result.doc, result.surfaces, result.inverse);
  assert.equal(restored.doc.fields.copy.aside, 'New aside');
  assert.equal(restored.surfaces.web.blocks[0].text, 'New local copy');
  assert.equal(restored.surfaces.web.blocks[0].binding.field, 'copy.title');
  assert.deepEqual(restored.surfaces.web.blocks[1], block('copy.aside'));
  result.doc.fields.copy.heading = 'Changed title';
  assert.throws(() => undoFieldMigration(result.doc, result.surfaces, result.inverse), refused('migration-conflict'));
  result.doc.fields.copy.heading = 'Sample';
  result.surfaces.tui = { blocks: [block('copy.heading')] };
  assert.throws(() => undoFieldMigration(result.doc, result.surfaces, result.inverse), refused('binding-field'));
});
