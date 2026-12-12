import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSurfacePublishReady, evaluateSurfaceGuard, summarizeGuardBlockers } from './surface-guard.js';

const fixture = () => ({
  version: 1,
  doc: { id: 'guide', rev: 4, fields: [
    { name: 'guide.title', type: 'text', title: 'Title', value: 'Trail notes', required: true },
    { name: 'distance', type: 'number', title: 'Distance', value: 0 },
    { name: 'map', type: 'image', title: 'Map', value: { src: '/map.png', alt: 'Trail map' } },
  ] },
  bindings: [
    { elementId: 'heading', field: 'guide.title', mode: 'text' },
    { elementId: 'card', slot: 'body', field: 'distance', mode: 'value' },
    { elementId: 'card', slot: 'media', field: 'map' },
  ],
  surfaces: {
    web: {
      layoutMode: 'freeform-grid',
      blocks: [{ id: 'section', type: 'section', blocks: [{ id: 'heading', type: 'heading' }] },
        { id: 'card', type: 'cards', slots: { items: [{ title: 'Trail' }] } }],
    },
    email: { layoutMode: 'linear-flow', blocks: [{ id: 'heading', type: 'heading' }] },
    tui: { layoutMode: 'cell-grid', blocks: [{ id: 'heading', type: 'heading' }] },
  },
});

/** @param {string} surface @param {string} [capability] @param {string} [elementId] */
const edit = (surface, capability, elementId) => ({ ifRev: 4, write: { surface, capability, elementId } });
const ready = { ready: true, rev: 4, surfaces: ['web', 'email', 'tui'], blockers: [] };
const blockers = (input, options = undefined) => evaluateSurfaceGuard(input, options).blockers
  .map(({ code, path }) => [code, path]);

test('accepts a current Spine snapshot for publish and editing', () => {
  const input = fixture();
  assert.deepEqual(evaluateSurfaceGuard(input), ready);
  assert.deepEqual(assertSurfacePublishReady(input, { ifRev: 4 }), ready);
  assert.deepEqual(evaluateSurfaceGuard(input, edit('web', 'canonicalAuthoring')), ready);
  assert.deepEqual(evaluateSurfaceGuard(input, edit('tui', 'inlineNewField', 'heading')), ready);
  assert.deepEqual(evaluateSurfaceGuard(input, edit('email', 'fieldBinding', 'heading')), ready);
});

test('requires each Tier-1 surface and enforces its layout and write capabilities', () => {
  const input = fixture();
  for (const [surface, capability] of [['email', 'inlineNewField'], ['tui', 'canonicalAuthoring'],
    ['email', 'canonicalAuthoring'], ['web', 'toString']]) {
    assert.deepEqual(blockers(input, edit(surface, capability)),
      [['write-capability', '/options/write/capability']]);
  }
  assert.deepEqual(blockers(input, edit('web', 'fieldBinding', 'missing')),
    [['write-element', '/options/write/elementId']]);
  input.surfaces.email.layoutMode = 'freeform-grid';
  assert.deepEqual(blockers(input), [['surface-layout', '/surfaces/email/layoutMode']]);
  delete input.surfaces.email;
  input.surfaces['print'] = { blocks: [] };
  assert.deepEqual(blockers(input), [
    ['surface-map', '/surfaces'],
    ['surface-shape', '/surfaces/email'],
  ]);
});

test('normalizes mail in maps and write requests and refuses competing Email entries', () => {
  const canonical = fixture();
  const { email, ...surfaces } = canonical.surfaces;
  const input = { ...canonical, surfaces: { ...surfaces, mail: email } };
  assert.deepEqual(evaluateSurfaceGuard(input, edit('mail', 'fieldBinding', 'heading')), ready);
  email.layoutMode = 'cell-grid';
  assert.deepEqual(evaluateSurfaceGuard(input), evaluateSurfaceGuard(canonical));
  const conflict = { ...canonical, surfaces: { ...input.surfaces, email } };
  assert.deepEqual(blockers(conflict), [['surface-alias-conflict', '/surfaces/email']]);
  assert.deepEqual(blockers({
    ...canonical, surfaces: { ...canonical.surfaces, mail: undefined },
  }), [['surface-alias-conflict', '/surfaces/email']]);
});

test('fences requests on a nonnegative safe integer revision', () => {
  const input = fixture();
  assert.deepEqual(blockers(input, { ifRev: 3 }),
    [['revision-mismatch', '/options/ifRev']]);
  assert.deepEqual(blockers(input, { write: { surface: 'web' } }),
    [['revision-invalid', '/options/ifRev']]);
  for (const rev of ['4', 4.2, -1, Number.MAX_SAFE_INTEGER + 1, null]) {
    assert.deepEqual(blockers({ ...input, doc: { ...input.doc, rev } }),
      [['revision-invalid', '/doc/rev']]);
    assert.deepEqual(blockers(input, { ifRev: rev }),
      [['revision-invalid', '/options/ifRev']]);
  }
  assert.deepEqual(evaluateSurfaceGuard({ ...input, doc: { ...input.doc, rev: 0 } }, { ifRev: 0 }),
    { ...ready, rev: 0 });
});

test('refuses writes sourced from read-only and derived projections', () => {
  const input = fixture();
  const cases = [{ readOnly: true }, { derived: true, readOnly: false }, { editable: false }];
  for (const flags of cases) {
    const email = { ...input.surfaces.email, ...flags };
    const next = { ...input, surfaces: { ...input.surfaces, email } };
    assert.deepEqual(evaluateSurfaceGuard(next), ready);
    assert.deepEqual(blockers(next, edit('mail')),
      [['projection-read-only', '/surfaces/email']]);
    assert.deepEqual(evaluateSurfaceGuard(next, edit('web')), ready);
  }
  const parent = input.surfaces.web.blocks[0];
  Object.assign(parent, { readOnly: true });
  Object.assign(parent.blocks[0], { editable: true });
  assert.deepEqual(blockers(input, edit('web', 'fieldBinding', 'heading')),
    [['projection-read-only', '/surfaces/web']]);
});

test('reports orphaned Elements and fields, duplicate bindings, and incompatible types', () => {
  const input = fixture();
  const bindings = [
    { elementId: 'missing', field: 'earlier' },
    { elementId: 'heading', field: 'distance' },
    { elementId: 'card', slot: 'media', field: 'guide.title', mode: 'text' },
    { elementId: 'card', slot: 'media', field: 'map', mode: 'text' },
  ];
  assert.deepEqual(blockers({ ...input, bindings }), [
    ['binding-element', '/bindings/0/elementId'],
    ['binding-field', '/bindings/0/field'],
    ['binding-type', '/bindings/1'],
    ['binding-type', '/bindings/2'],
    ['binding-duplicate', '/bindings/3'],
    ['binding-type', '/bindings/3'],
  ]);
});

test('refuses structural slots in the binding table and inline attachments', () => {
  const input = fixture();
  const items = { elementId: 'card', slot: 'items', field: 'guide.title' };
  for (const slot of ['items', 'items.0', 'children', 1, null]) {
    assert.deepEqual(blockers({ ...input, bindings: [{ ...items, slot }] }),
      [['binding-slot', '/bindings/0/slot']]);
  }
  const card = input.surfaces.web.blocks[1];
  Object.assign(card, { slots: { items: { binding: { field: 'guide.title' } } } });
  assert.deepEqual(blockers(input), [
    ['element-list', '/surfaces/web/blocks/1/slots/items'],
    ['binding-slot', '/surfaces/web/blocks/1/slots/items/slot'],
  ]);
  Object.assign(input.surfaces.tui.blocks[0], { binding: { field: 'missing' } });
  assert.deepEqual(blockers(input)[0],
    ['binding-field', '/surfaces/tui/blocks/0/binding/field']);
});

test('refuses malformed records, lists, field types, values, and write settings', () => {
  const input = fixture();
  for (const root of [null, false, 4, [], 'spine', () => input]) {
    assert.deepEqual(blockers(root), [['guard-data', '']]);
  }
  for (const value of [true, 1, [], {}, null]) {
    Object.assign(input.doc.fields[0], { value });
    assert.deepEqual(blockers(input), [['binding-value', '/doc/fields/0/value']]);
  }
  Object.assign(input.doc.fields[0], { value: 'Trail' });
  input.doc.fields[2].type = 'date';
  assert.deepEqual(blockers(input), [
    ['binding-field', '/bindings/2/field'], ['field-schema', '/doc/fields/2'],
  ]);
  assert.deepEqual(blockers(fixture(), { ...edit('web'), write: { surface: 'print' } }),
    [['write-surface', '/options/write/surface']]);
  assert.deepEqual(blockers(fixture(), { ...edit('web'), write: null }),
    [['write-surface', '/options/write/surface']]);
  assert.deepEqual(blockers(fixture(), { ifRev: 4, write: { surface: 'web', capability: null } }),
    [['write-capability', '/options/write/capability']]);
});

test('refuses accessors in records, arrays, and options', () => {
  const input = fixture();
  let calls = 0;
  const getter = () => { calls += 1; throw new Error('Accessor executed'); };
  const doc = Object.defineProperty({ ...input.doc }, 'rev', { get: getter, enumerable: true });
  assert.deepEqual(blockers({ ...input, doc }), [['guard-data', '/doc/rev']]);
  const bindings = Object.defineProperty(input.bindings.slice(), '1', { get: getter, enumerable: true });
  assert.deepEqual(blockers({ ...input, bindings }), [['guard-data', '/bindings/1']]);
  const options = Object.defineProperty({ ifRev: 4 }, 'write', { get: getter, enumerable: true });
  assert.deepEqual(blockers(input, options), [['guard-data', '/options/write']]);
  assert.equal(calls, 0);
});

test('accepts null prototypes and refuses custom and inherited records', () => {
  const input = fixture();
  assert.deepEqual(evaluateSurfaceGuard(Object.assign(Object.create(null), input)), ready);
  const inherited = Object.create({ get rev() { throw new Error('Inherited accessor executed'); } });
  inherited.fields = input.doc.fields;
  assert.deepEqual(blockers({ ...input, doc: inherited }), [['guard-data', '/doc']]);
  assert.deepEqual(blockers(input, Object.create({ write: { surface: 'tui' } })),
    [['guard-data', '/options']]);
});

test('rejects million-slot sparse arrays, disguised holes, and Array subclasses', () => {
  const input = fixture();
  class CustomList extends Array {}
  const sparse = new Array(1e6);
  const withLast = new Array(1e6);
  withLast[999999] = input.bindings[0];
  const disguised = Object.assign([input.bindings[0], , input.bindings[2]], { replacement: input.bindings[1] });
  for (const bindings of [sparse, withLast, disguised, new CustomList(...input.bindings)]) {
    assert.equal(evaluateSurfaceGuard({ ...input, bindings }).blockers[0].code, 'guard-data');
  }
  const portable = { name: 'story', type: 'portableDoc', title: 'Story', value: { blocks: sparse } };
  const doc = { ...input.doc, fields: [...input.doc.fields, portable] };
  assert.deepEqual(blockers({ ...input, doc }), [['guard-data', '/doc/fields/3/value/blocks']]);
});

test('freezes detached verdicts and formats stable summaries', () => {
  const input = fixture();
  input.bindings[0].field = 'missing';
  const options = { ifRev: 5 };
  const verdict = evaluateSurfaceGuard(input, options);
  const summary = '[binding-field] /bindings/0/field - Unknown field\n'
    + '[revision-mismatch] /options/ifRev - Expected the current revision';
  const reversed = Object.fromEntries(Object.entries(input).reverse());
  assert.deepEqual(evaluateSurfaceGuard(reversed, options), verdict);
  assert.equal(summarizeGuardBlockers(verdict), summary);
  assert.equal(summarizeGuardBlockers(evaluateSurfaceGuard(fixture())), '');
  for (const object of [verdict, verdict.surfaces, verdict.blockers, ...verdict.blockers])
    assert.ok(Object.isFrozen(object));
  assert.throws(() => { Object.assign(verdict.blockers[0], { code: 'changed' }); }, TypeError);
  input.bindings[0].field = 'guide.title';
  assert.equal(summarizeGuardBlockers(verdict), summary);
  assert.equal(evaluateSurfaceGuard(input).ready, true);
});

test('publish assertion throws a coded error with the sorted frozen findings', () => {
  const input = fixture(), options = { ifRev: 5 };
  input.bindings[0].field = 'missing';
  const verdict = evaluateSurfaceGuard(input, options);
  assert.throws(() => assertSurfacePublishReady(input, options), (error) => {
    assert.ok(error instanceof TypeError);
    assert.equal(Reflect.get(error, 'code'), verdict.blockers[0].code);
    const findings = Reflect.get(error, 'findings');
    assert.deepEqual(findings, verdict.blockers);
    assert.ok(Object.isFrozen(findings));
    assert.equal(error.message, summarizeGuardBlockers(verdict));
    return true;
  });
});
