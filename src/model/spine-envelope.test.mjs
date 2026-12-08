import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSpineEnvelopes, createSpineEnvelope, validateSpineEnvelope } from './spine-envelope.js';

const fixture = () => ({
  version: 1,
  doc: { rev: 3, id: 'guide-1', fields: [
    { value: 'Trail notes', type: 'string', title: 'Title', name: 'story.title', required: true },
    { value: { src: '/media/route.png', alt: 'A route map' }, title: 'Illustration', name: 'story.map', type: 'image' },
    { title: 'Distance', name: 'distance', type: 'number', value: 0 },
  ] },
  bindings: [
    { slot: 'media', field: 'story.map', elementId: 'intro' },
    { elementId: 'title', field: 'story.title' },
    { field: 'story.title', mode: 'text', elementId: 'intro', fallback: 'Route' },
  ],
  surfaces: {
    web: { viewport: { width: 1440, unit: 'px' }, stages: ['draft', 'published'] },
    mail: { viewport: { width: 600, unit: 'px' } },
    tui: { viewport: { width: 160, height: 48, unit: 'cells' } },
  },
});

function rejects(input, code, path = undefined) {
  const findings = validateSpineEnvelope(input);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, `spine-${code}`);
  if (path !== undefined) assert.equal(findings[0].path, path);
  assert.ok(Object.isFrozen(findings));
  assert.ok(Object.isFrozen(findings[0]));
  assert.throws(() => createSpineEnvelope(input), TypeError);
}

function frozenTree(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(frozenTree);
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseKeys(item)]));
}

test('creates canonical v1 data that round-trips through JSON', () => {
  const { version, ...source } = fixture();
  const envelope = createSpineEnvelope(source);
  assert.equal(envelope.version, version);
  assert.deepEqual(Object.keys(envelope), ['bindings', 'doc', 'surfaces', 'version']);
  assert.deepEqual(Object.keys(envelope.doc), ['fields', 'id', 'rev']);
  assert.equal(envelope.doc.id, source.doc.id);
  assert.deepEqual(envelope.doc.fields.map(({ name }) => name), ['distance', 'story.map', 'story.title']);
  assert.deepEqual(Object.keys(envelope.doc.fields[1].value), ['alt', 'src']);
  assert.deepEqual(envelope.bindings.map(({ elementId, slot, field }) => [elementId, slot, field]), [
    ['intro', undefined, 'story.title'], ['intro', 'media', 'story.map'], ['title', undefined, 'story.title'],
  ]);
  assert.deepEqual(Object.keys(envelope.bindings[0]), ['elementId', 'fallback', 'field', 'mode']);
  assert.deepEqual(Object.keys(envelope.surfaces), ['email', 'tui', 'web']);
  assert.deepEqual(envelope.surfaces.email, source.surfaces.mail);
  const wire = JSON.stringify(envelope);
  assert.deepEqual(validateSpineEnvelope(JSON.parse(wire)), []);
  assert.equal(JSON.stringify(createSpineEnvelope(JSON.parse(wire))), wire);
  assert.ok(Object.isFrozen(validateSpineEnvelope(envelope)));
});

test('normalizes mail and validates the three surface entries', () => {
  const source = fixture();
  const original = createSpineEnvelope(source);
  const { mail, ...profiles } = source.surfaces;
  assert.deepEqual(createSpineEnvelope({ ...source, surfaces: original.surfaces }), original);
  rejects({ ...source, surfaces: { ...source.surfaces, email: mail } }, 'surface-duplicate', '/surfaces/email');
  rejects({ ...source, surfaces: profiles }, 'shape', '/surfaces/email');
  rejects({ ...source, surfaces: { ...source.surfaces, pdf: {} } }, 'key', '/surfaces/pdf');
  rejects({ ...source, surfaces: { ...source.surfaces, tui: [] } }, 'shape', '/surfaces/tui');
});

test('checks typed field values and accepts draft fields without values', () => {
  const fields = [
    ['text', ''], ['url', '/details'], ['boolean', false], ['portableDoc', { blocks: [{ text: 'Note' }] }],
    ['image', '/map.png'], ['string', null],
  ].map(([type, value]) => ({ name: String(type), type, title: 'Field', value }));
  const source = { ...fixture(), doc: { id: 'next', rev: 0, fields }, bindings: [] };
  const unset = { name: 'distance', type: 'number', title: 'Field', required: true };
  const envelope = createSpineEnvelope({ ...source, doc: { ...source.doc, fields: [...fields, unset] } });
  assert.equal(envelope.doc.fields.find(({ name }) => name === unset.name).value, undefined);
  assert.equal(envelope.doc.rev, 0);
  for (const [type, value] of [
    ['text', false], ['url', 'https://'], ['boolean', 0], ['portableDoc', { blocks: {} }],
    ['image', { src: '/map.png', alt: 1 }], ['number', '3'], ['string', 2],
  ]) {
    rejects({ ...source, doc: { ...source.doc, fields: [{ name: 'field', type, title: 'Field', value }] } },
      'field-value', '/doc/fields/0/value');
  }
});

test('validates field paths and declarations', () => {
  const source = fixture();
  const sample = source.doc.fields[0];
  const withFields = (...fields) => ({ ...source, doc: { ...source.doc, fields } });
  rejects(withFields(sample, { ...sample, value: 'Changed' }), 'field-duplicate', '/doc/fields/1/name');
  rejects(withFields(sample, { ...sample, name: 'story' }), 'field-name', '/doc/fields');
  for (const name of ['', 'story..title', 'doc.__proto__', 'foo[0]']) {
    rejects(withFields({ ...sample, name }), 'field-name', '/doc/fields/0/name');
  }
  rejects(withFields({ ...sample, type: 'date' }), 'field-type', '/doc/fields/0/type');
  rejects(withFields({ ...sample, required: 'yes' }), 'field-definition', '/doc/fields/0');
});

test('checks binding uniqueness, field references and slot names', () => {
  const source = fixture();
  const sample = source.bindings[0];
  const withBindings = (...bindings) => ({ ...source, bindings });
  rejects(withBindings(sample, { ...sample, field: 'story.title' }), 'binding-duplicate', '/bindings/1');
  rejects(withBindings(source.bindings[1], source.bindings[1]), 'binding-duplicate', '/bindings/1');
  rejects(withBindings({ ...sample, field: 'story.missing' }), 'binding-field', '/bindings/0/field');
  rejects(withBindings({ ...sample, elementId: '' }), 'element-id', '/bindings/0/elementId');
  rejects(withBindings({ ...sample, mode: 'text' }), 'binding-mode', '/bindings/0/mode');
  rejects(withBindings({ ...sample, fallback: {} }), 'binding-fallback');
  for (const slot of ['items', 'items.0', 'children', null, 1]) {
    rejects(withBindings({ ...sample, slot }), 'slot', '/bindings/0/slot');
  }
  assert.deepEqual(validateSpineEnvelope(withBindings(
    { elementId: 'intro', field: 'story.title' },
    { elementId: 'intro', slot: 'title', field: 'story.title' },
    { elementId: 'introtitle', field: 'story.title' },
  )), []);
});

test('compares equivalent permutations and emits directional JSON Pointer changes', () => {
  const source = fixture();
  const permuted = reverseKeys(source);
  permuted.doc.fields.reverse();
  permuted.bindings.reverse();
  const { mail, ...rest } = permuted.surfaces;
  permuted.surfaces = { ...rest, email: mail };
  const equal = compareSpineEnvelopes(source, permuted);
  assert.equal(equal.equal, true);
  assert.equal(equal.leftDigest, equal.rightDigest);
  assert.deepEqual(equal.changes, []);
  source.surfaces.web['viewport/config~1'] = { width: 100 };
  permuted.doc.rev++;
  permuted.surfaces.web.stages.push('archived');
  permuted.surfaces.web.viewport.width = 640;
  const comparison = compareSpineEnvelopes(source, permuted);
  assert.equal(comparison.equal, false);
  assert.notEqual(comparison.leftDigest, comparison.rightDigest);
  assert.deepEqual(comparison.changes, [
    { path: '/doc/rev', before: 3, after: 4 },
    { path: '/surfaces/web/stages/2', after: 'archived' },
    { path: '/surfaces/web/viewport/width', before: 1440, after: 640 },
    { path: '/surfaces/web/viewport~1config~01', before: { width: 100 } },
  ]);
  const reversed = compareSpineEnvelopes(permuted, source);
  assert.equal(reversed.leftDigest, comparison.rightDigest);
  assert.deepEqual(compareSpineEnvelopes(reverseKeys(source), reverseKeys(permuted)), comparison);
  assert.throws(() => compareSpineEnvelopes(source, { ...permuted, version: 2 }), TypeError);
  frozenTree(comparison);
});

test('rejects accessors at every level without calling them', () => {
  let reads = 0;
  const getter = { enumerable: true, get() { reads++; throw new Error('unexpected read'); } };
  for (const access of [
    (source) => Object.defineProperty(source, 'doc', getter),
    (source) => Object.defineProperty(source.doc, 'rev', getter),
    (source) => Object.defineProperty(source.doc.fields, '0', getter),
    (source) => Object.defineProperty(source.doc.fields[1].value, 'src', getter),
    (source) => Object.defineProperty(source.bindings[0], 'field', getter),
    (source) => Object.defineProperty(source.surfaces.mail.viewport, 'width', getter),
    (source) => Object.defineProperty(source, 'unused', { set() { reads++; } }),
  ]) {
    const source = fixture();
    access(source);
    rejects(source, 'data');
  }
  assert.equal(reads, 0);
});

test('accepts null prototypes and rejects custom prototypes without reading them', () => {
  let reads = 0;
  const inherited = { get id() { reads++; return 'inherited'; } };
  const source = fixture();
  const { id, ...doc } = source.doc;
  rejects({ ...source, doc: Object.assign(Object.create(inherited), doc) }, 'data', '/doc');
  const withNullPrototypes = Object.assign(Object.create(null), source, {
    doc: Object.assign(Object.create(null), doc, { id }),
    surfaces: Object.assign(Object.create(null), source.surfaces),
  });
  assert.deepEqual(createSpineEnvelope(withNullPrototypes), createSpineEnvelope(source));
  assert.equal(reads, 0);
});

test('rejects sparse and nonstandard arrays', () => {
  class Subclass extends Array {}
  const sparse = new Array(1e6);
  const masked = [1, , 3];
  Object.defineProperty(masked, 'extra', { enumerable: true, value: 2 });
  const hidden = [1];
  Object.defineProperty(hidden, '0', { enumerable: false });
  const source = fixture();
  for (const list of [sparse, masked, hidden, new Subclass(1, 2), Object.setPrototypeOf([1], null)]) {
    rejects({ ...source, bindings: list }, 'data');
    rejects({ ...source, surfaces: { ...source.surfaces, tui: { list } } }, 'data');
  }
});

test('rejects invalid roots, unsafe data, cycles and revisions', () => {
  for (const value of [null, false, 0, '', []]) rejects(value, 'shape', '');
  for (const value of [undefined, NaN, Infinity, 1n, Symbol(), () => {}, new Date(), new Map()]) {
    rejects(value, 'data', '');
  }
  const source = fixture();
  for (const rev of [-1, 1.1, Number.MAX_SAFE_INTEGER + 1, '3', null]) {
    rejects({ ...source, doc: { ...source.doc, rev } }, 'rev', '/doc/rev');
  }
  rejects({ ...source, version: 2 }, 'version', '/version');
  const { version, ...unversioned } = source;
  assert.equal(validateSpineEnvelope(unversioned)[0].code, 'spine-version');
  const profile = { self: null };
  profile.self = profile;
  rejects({ ...source, surfaces: { ...source.surfaces, web: profile } }, 'data', '/surfaces/web/self');
  for (const profile of [{ [Symbol()]: 1 }, JSON.parse('{"__proto__":1}'), { invalid: undefined }]) {
    rejects({ ...source, surfaces: { ...source.surfaces, web: profile } }, 'data');
  }
});

test('freezes all output data and detaches it from mutable inputs', () => {
  const source = fixture();
  const envelope = createSpineEnvelope(source);
  frozenTree(envelope);
  assert.equal(Reflect.set(envelope.doc, 'rev', 9), false);
  assert.throws(() => Array.prototype.push.call(envelope.surfaces.web.stages, 'archived'), TypeError);
  source.surfaces.web.viewport.width = 1280;
  assert.deepEqual(envelope.surfaces.web.viewport, { unit: 'px', width: 1440 });
});
