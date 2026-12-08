import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFieldBindingIndex, detectOrphanedBindings, queryFieldDependents } from './field-binding-index.js';

const title = 'story.title';
const note = 'story.note';
const absent = 'story.absent';
const binding = (field) => ({ field });
const slot = (field) => ({ binding: binding(field) });
const block = (id, props = {}) => ({ id, type: 'heading', ...props });
const section = (...blocks) => ({ blocks });
const fields = (...names) => names.map((name) => ({ name }));
const state = (surfaces = {}, bindings = []) => ({
  schema: { type: 'article', fields: fields(title, note, 'unused') }, surfaces, bindings,
});
const edge = (surface, elementId, slot, field = title) => ({ surface, elementId, slot, field });
const getter = () => assert.fail('Input getter ran');
const access = (name) => Object.defineProperty({}, name, { get: getter });
const plain = (props) => Object.assign(Object.create(null), props);

test('indexes a block and named slots in both directions across all three surfaces', () => {
  const input = state({
    web: section(block('zeta', { binding: binding(title), slots: { caption: slot(note) } }),
      block('alpha', { slots: { body: slot(title), caption: slot(title) } }), block('unbound')),
    email: section(block('alpha', { title: slot(title) })),
    tui: section(block('cell', { binding: binding(title), body: slot(note) })),
  });
  const index = buildFieldBindingIndex(input);
  const locations = [
    edge('email', 'alpha', 'title'), edge('tui', 'cell', null),
    edge('web', 'alpha', 'body'), edge('web', 'alpha', 'caption'), edge('web', 'zeta', null),
  ];
  assert.deepEqual(Object.keys(index.byField), [note, title, 'unused']);
  assert.deepEqual(index.byField[title], locations);
  assert.deepEqual(index.byElement.web.alpha, locations.slice(2, 4));
  assert.equal(index.byElement.web.alpha[0], index.byField[title][2]);
  assert.deepEqual(index.findings, []);
  input.surfaces.web.blocks.reverse();
  input.schema.fields.reverse();
  assert.deepEqual(buildFieldBindingIndex(input), index);
});

test('normalizes mail and rejects simultaneous own aliases before reading them', () => {
  const profile = section(block('intro', { binding: binding(title) }));
  assert.deepEqual(buildFieldBindingIndex(state({ mail: profile })), buildFieldBindingIndex(state({ email: profile })));
  for (const map of [{ mail: undefined, email: profile }, Object.assign(access('mail'), { email: profile })])
    assert.throws(() => detectOrphanedBindings(state(map)), /conflicting email and mail/i);
});

test('reports a sorted, scoped blast radius for changes and deletes', () => {
  const index = buildFieldBindingIndex(state({
    web: section(block('same', { slots: { title: slot(title), body: slot(title) } })),
    mail: section(block('same', { binding: binding(title) }), block('before', { caption: slot(title) })),
  }));
  const impact = queryFieldDependents(index, title);
  assert.equal(impact.kind, 'mutation');
  assert.deepEqual(impact.elementIds, ['before', 'same']);
  assert.deepEqual(impact.slots, [
    edge('email', 'before', 'caption'), edge('email', 'same', null),
    edge('web', 'same', 'body'), edge('web', 'same', 'title'),
  ]);
  assert.deepEqual(impact.bySurface.email.elementIds, ['before', 'same']);
  const deletion = queryFieldDependents(index, `doc.${title}`, { kind: 'delete', surfaces: ['mail', 'email'] });
  assert.equal(deletion.kind, 'delete');
  assert.equal(deletion.field, title);
  assert.deepEqual(deletion.slots, impact.bySurface.email.slots);
  assert.deepEqual(Object.keys(deletion.bySurface), ['email']);
});

test('accepts Spine field and binding tables and retains nested element targets', () => {
  const input = {
    doc: { fields: fields(title, note) },
    bindings: [{ elementId: 'entry', field: title }, { elementId: 'nested', slot: 'caption', field: note }],
    surfaces: {
      web: section(block('list', { slots: { items: [block('entry', { blocks: [block('nested')] })] } })),
      mail: section(block('entry')),
      tui: { nodes: [{ block: block('entry') }] },
    },
  };
  const index = buildFieldBindingIndex(input);
  assert.deepEqual(index.byField[title], ['email', 'tui', 'web'].map((surface) => edge(surface, 'entry', null)));
  assert.deepEqual(index.byElement.web.nested, [edge('web', 'nested', 'caption', note)]);
});

test('retains bindings and reference-only dependencies in projected surface data', () => {
  const index = buildFieldBindingIndex(state({
    mail: { chunks: [{ nodes: [{
      id: 'mail-node', sourceType: 'heading', content: { binding: binding(title), caption: slot(note) },
      intent: { boundFieldRefs: [title, note] }, boundFields: [{ field: { name: 'unused' } }],
    }] }] },
    tui: { nodes: [{ block: block('cell', { boundFieldRefs: [title, title] }) }] },
  }));
  assert.deepEqual(index.byElement.email['mail-node'], [
    edge('email', 'mail-node', null), edge('email', 'mail-node', null, 'unused'),
    edge('email', 'mail-node', 'caption', note),
  ]);
});

test('reports dangling fields, absent targets, duplicates, ambiguity, and structural slots', () => {
  const input = state({
    web: section(block('intro', { binding: binding(title), title: slot(title), slots: { title: slot(note) } }),
      block('list', { slots: { items: slot(title), blocks: slot(note) } }),
      block('dangling', { binding: binding(absent) }), { binding: binding(note) }),
    tui: section(block('x', { intent: { boundFieldRefs: [absent] } }),
      block('y', { intent: { boundFieldRefs: [absent] } })),
  }, [{ elementId: 'missing', field: absent }, { elementId: 'intro', field: note, slot: 'title' }]);
  const findings = detectOrphanedBindings(input);
  assert.deepEqual(findings.map(({ code, path }) => [code, path]), [
    ['dangling-field', '/bindings/missing/binding'],
    ['orphan-element', '/bindings/missing/binding'],
    ['dangling-field', '/tui/x/boundFieldRefs'],
    ['dangling-field', '/tui/y/boundFieldRefs'],
    ['orphan-element', '/web/blocks/3/binding'],
    ['dangling-field', '/web/dangling/binding'],
    ['ambiguous-binding', '/web/intro/slots/title'],
    ['duplicate-binding', '/web/intro/slots/title'],
    ['duplicate-binding', '/web/intro/slots/title'],
    ['structural-slot', '/web/list/slots/blocks'],
    ['structural-slot', '/web/list/slots/items'],
  ]);
  const index = buildFieldBindingIndex(input);
  assert.deepEqual(index.byElement.web.list, []);
  input.bindings.reverse();
  assert.deepEqual(detectOrphanedBindings(input), findings);
});

test('flags duplicate element IDs and protects special dictionary keys', () => {
  const input = state({ web: section(block('__proto__', { binding: binding(title) }),
    block('__proto__', { binding: binding(note) }), block('toString', { binding: binding(title) })) });
  const index = buildFieldBindingIndex(input);
  assert.deepEqual(Object.keys(index.byElement.web), ['__proto__', 'toString']);
  assert.equal(index.byElement.web.__proto__.length, 2);
  assert.deepEqual(index.findings.map(({ code }) => code), ['ambiguous-element', 'ambiguous-binding']);
  assert.deepEqual(queryFieldDependents(index, 'toString').elementIds, []);
});

test('rejects accessors through the index, findings and query inputs without evaluating them', () => {
  const bad = [
    access('schema'), { schema: access('fields'), surfaces: {} },
    { schema: { fields: [access('name')] }, surfaces: {} }, state(access('web')),
    state({ web: access('blocks') }), state({ web: section(access('id')) }),
    state({ web: section(block('x', { binding: access('field') })) }),
    state({ web: section(block('x', { slots: access('caption') })) }),
    state({ mail: { chunks: [access('nodes')] } }), state({ tui: { nodes: [access('block')] } }),
    state({}, [access('elementId')]),
  ];
  for (const input of bad) assert.throws(() => buildFieldBindingIndex(input), TypeError);
  const index = buildFieldBindingIndex(state());
  for (const options of [access('kind'), access('surfaces')])
    assert.throws(() => queryFieldDependents(index, title, options), TypeError);
  const unsafeIndex = /** @type {any} */ ({ byField: { [title]: [access('surface')] } });
  assert.throws(() => queryFieldDependents(unsafeIndex, title), TypeError);
});

test('accepts null prototypes and rejects custom or inherited record data', () => {
  const input = plain(state({ web: section(plain(block('intro', { binding: plain(binding(title)) }))) }));
  assert.deepEqual(buildFieldBindingIndex(input).byField[title], [edge('web', 'intro', null)]);
  const custom = Object.create(access('field'));
  for (const source of [Object.create(input), state(Object.create(input.surfaces)),
    state({ web: section(block('intro', { binding: custom })) }), state({ web: section(new Date()) })])
    assert.throws(() => buildFieldBindingIndex(source), TypeError);
});

test('rejects huge sparse and padded arrays, subclasses, and accessor entries', () => {
  class List extends Array {}
  const sparse = new Array(1e6);
  const endpoints = new Array(1_000_000);
  endpoints[0] = block('first');
  endpoints[endpoints.length - 1] = block('last');
  const checked = new Proxy(endpoints, { ownKeys: () => assert.fail('Enumerated a sparse length') });
  const padded = new Array(2);
  padded[1] = block('last');
  Object.defineProperty(padded, 'extra', { get: getter });
  const accessor = Object.defineProperty([], '0', { get: getter });
  for (const blocks of [sparse, endpoints, checked, padded, accessor, new List(block('x'))]) {
    assert.throws(() => buildFieldBindingIndex(state({ web: { blocks } })), TypeError);
    assert.throws(() => buildFieldBindingIndex({ schema: { fields: blocks }, surfaces: {} }), TypeError);
  }
  assert.throws(() => buildFieldBindingIndex(state({}, sparse)), TypeError);
  assert.throws(() => buildFieldBindingIndex(state({ tui: { nodes: endpoints } })), TypeError);
  const index = buildFieldBindingIndex(state());
  assert.throws(() => queryFieldDependents(index, title, { surfaces: sparse }), TypeError);
  assert.throws(() => queryFieldDependents(index, title, { surfaces: new List('mail') }), TypeError);
});

test('rejects invalid shapes, unsafe paths, and cyclic element trees', () => {
  const cyclic = { ...block('loop'), blocks: [] };
  cyclic.blocks.push(cyclic);
  for (const input of [null, 7, [], {}, { schema: { fields: {} }, surfaces: {} }, state({ web: [] }),
    state({ web: { blocks: null } }), state({ web: section(block(42)) }),
    state({ web: section(block('x', { slots: [] })) }), state({ web: section(block('x', { binding: false })) }),
    state({ web: section(block('x', { binding: binding('story.constructor') })) }),
    state({ web: section(cyclic) }), state({}, [{ elementId: 'x', field: title, slot: 4 }])])
    assert.throws(() => buildFieldBindingIndex(input), TypeError);
  const index = buildFieldBindingIndex(state());
  assert.throws(() => queryFieldDependents(index, title, null), TypeError);
  assert.throws(() => queryFieldDependents(index, title, /** @type {any} */ ({ kind: 'erase' })), TypeError);
});

test('deeply freezes every returned tree and detaches it from mutable input', () => {
  const attachment = binding(title);
  const input = state({ web: section(block('draft', { binding: attachment, caption: slot(absent) })) });
  const index = buildFieldBindingIndex(input);
  const findings = detectOrphanedBindings(input);
  const impact = queryFieldDependents(index, title);
  function checkFrozen(value) {
    if (value && typeof value === 'object') {
      assert.ok(Object.isFrozen(value));
      Object.values(value).forEach(checkFrozen);
    }
  }
  [index, findings, impact].forEach(checkFrozen);
  assert.throws(() => Object.assign(index.byField[title][0], { elementId: 'replacement' }), TypeError);
  attachment.field = note;
  assert.deepEqual(index.byField[title], [edge('web', 'draft', null)]);
  assert.deepEqual(impact.elementIds, ['draft']);
});
