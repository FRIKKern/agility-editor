import assert from 'node:assert/strict';
import test from 'node:test';
import { BLOCK_CONTRACTS } from './contracts.js';
import { BLOCK_ROLES } from './block-roles.js';
import {
  BLOCK_SCHEMAS, getBlockSchema, listSupportedBlockTypes, validateBlockNode, validateBlockTree,
} from './block-schema.js';
import { createM1Page } from './m1-page.js';

const block = (type, attrs = {}) => ({ id: type, type, ...attrs });
const issue = (code, path) => ({ code, path });
const rejected = (issues) => ({ ok: false, normalized: null, issues });

function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) assertFrozen(child);
}

test('catalog coverage and surface policies', () => {
  const types = 'heading paragraph image cta card list divider quote table embed section'.split(' ');
  assert.deepEqual(listSupportedBlockTypes('web').slice(0, types.length), types);
  assert.deepEqual(listSupportedBlockTypes('email'), listSupportedBlockTypes('mail'));
  assert.deepEqual(listSupportedBlockTypes('tui'), listSupportedBlockTypes('web'));
  assert.equal(getBlockSchema('constructor'), undefined);
  assert.equal(getBlockSchema({ toString() { throw Error('type coercion'); } }), undefined);
  assert.deepEqual(listSupportedBlockTypes('Email'), []);
  assertFrozen(listSupportedBlockTypes());
  assertFrozen(BLOCK_SCHEMAS);
  assert.deepEqual(getBlockSchema('image').surfaces.tui, { status: 'degraded', fallback: 'alt-text' });
  assert.deepEqual(getBlockSchema('embed').surfaces.email, { status: 'degraded', fallback: 'text-link' });
  assert.deepEqual(getBlockSchema('table').surfaces.email, { status: 'unsupported', fallback: null });
  assert.ok(listSupportedBlockTypes('mail').includes('cta'));
  assert.ok(!listSupportedBlockTypes('mail').includes('table'));
});

test('stored blocks and conversion contracts fit the registry', () => {
  for (const [type, contract] of Object.entries(BLOCK_CONTRACTS)) {
    const schema = getBlockSchema(type);
    for (const field of contract.fields) assert.ok(schema.attributes.includes(field), `${type}.${field}`);
    assert.deepEqual(schema.slots[schema.primary]?.modes ?? [], contract.bindingModes);
    for (const role of schema.roles) assert.ok(Object.hasOwn(BLOCK_ROLES, role));
  }
  const section = createM1Page();
  const result = validateBlockNode(section);
  assert.equal(result.ok, true);
  assert.deepEqual(result.normalized.layout, section.layout);
  assert.equal(result.normalized.blocks[0].heading, section.blocks[0].heading);
  assert.equal(result.normalized.blocks[3].type, 'action');
});

test('leaf content is detached and kept in order', () => {
  const rows = [['Ridge', 5]];
  const blocks = [
    block('heading', { heading: 'Overview', level: 1 }),
    block('paragraph', { text: 'Opening hours vary by season.' }),
    block('image', { src: '/trail.png', alt: 'A trail through a clearing' }),
    block('cta', { href: '/trails', label: 'Find a trail' }),
    block('card', { slots: { title: 'Routes', body: 'Choose a route.' } }),
    block('list', { items: ['Trail map', 'Water bottle'], ordered: true }),
    block('divider'),
    block('quote', { text: 'Walk with care.', attribution: 'Trail guide' }),
    block('table', { headers: ['Route', 'Distance'], rows }),
    block('embed', { href: '/map', title: 'Trail map' }),
  ];
  const result = validateBlockTree(blocks, 'tui');
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.normalized.map(({ id }) => id), blocks.map(({ id }) => id));
  assert.deepEqual(result.normalized[8].rows, rows);
  assertFrozen(result);
  rows[0][0] = 'Loop';
  assert.equal(result.normalized[8].rows[0][0], 'Ridge');
  assert.deepEqual(validateBlockTree(result.normalized, 'tui'), result);
});

test('unsupported children report their position', () => {
  const section = block('section', { blocks: [block('cta'), block('table')] });
  const result = rejected([issue('block-unsupported', 'block.blocks[1].type')]);
  assert.deepEqual(validateBlockNode(section, 'mail'), result);
  assert.deepEqual(validateBlockNode(section, 'email'), result);
  assert.equal(validateBlockNode(block('cta'), 'email').normalized.type, 'cta');
  assert.deepEqual(validateBlockNode(section, 'word'), rejected([issue('block-surface', 'surface')]));
});

test('semantic defaults and constraints', () => {
  const result = validateBlockTree([
    block('hero'), block('heading'), block('nav', { blocks: [] }), block('footer', { blocks: [] }),
    block('section', { landmark: 'main', blocks: [block('paragraph', { role: 'summary' })] }),
  ]);
  assert.deepEqual(result.issues, []);
  const [hero, heading, nav, footer, section] = result.normalized;
  assert.equal(hero.level, BLOCK_ROLES.hero.headingLevel);
  assert.equal(hero.landmark, BLOCK_ROLES.hero.web.landmark);
  assert.equal(heading.level, BLOCK_ROLES.heading.headingLevel);
  assert.equal(nav.landmark, BLOCK_ROLES.nav.web.landmark);
  assert.equal(footer.landmark, BLOCK_ROLES.footer.web.landmark);
  assert.equal(section.landmark, 'main');
  assert.equal(section.blocks[0].role, 'summary');
  assert.deepEqual(validateBlockNode(block('heading', { level: 7, role: 'nav', landmark: 'main' })), rejected([
    issue('block-role', 'block.role'), issue('block-landmark', 'block.landmark'), issue('heading-level', 'block.level'),
  ]));
  assert.deepEqual(validateBlockNode(block('hero', { level: 2 })).issues, [issue('heading-level', 'block.level')]);
  assert.deepEqual(validateBlockNode(block('heading', { level: null })).issues, [
    issue('heading-level', 'block.level'),
  ]);
});

test('binding paths, slots and modes', () => {
  const binding = { field: 'offer.heading', mode: 'text', fallback: 'Welcome' };
  assert.equal(validateBlockNode(block('heading')).ok, true);
  assert.deepEqual(validateBlockNode(block('heading', { binding })).normalized.binding, binding);
  assert.deepEqual(validateBlockNode(block('field-bound')).issues, [
    issue('binding-required', 'block.bindings.content'),
  ]);
  assert.equal(validateBlockNode(block('field-bound', { intent: { boundFieldRefs: ['offer.count'] } })).ok, true);

  const bindings = { title: binding, media: { field: 'event.cover-image', mode: 'media' } };
  const result = validateBlockNode(block('card', { bindings }));
  assert.deepEqual(result.normalized.bindings, bindings);
  assertFrozen(result.normalized.bindings);
  assert.notEqual(result.normalized.bindings.title, binding);
  const bad = block('heading', { binding, bindings: {
    content: { field: 'offer.__proto__.name', mode: 'media', fallback: false, extra: 0 },
    absent: { field: 'offer.title' },
  } });
  assert.deepEqual(validateBlockNode(bad), rejected([
    issue('binding-slot', 'block.bindings.absent'), issue('binding-path', 'block.bindings.content.field'),
    issue('binding-type', 'block.bindings.content.mode'), issue('binding-fallback', 'block.bindings.content.fallback'),
    issue('binding-key', 'block.bindings.content.extra'), issue('binding-duplicate', 'block.binding'),
  ]));
  assert.deepEqual(validateBlockNode(block('table', { binding })).issues, [issue('binding-slot', 'block.binding')]);
});

test('stable attribute and tree diagnostics', () => {
  const left = block('paragraph', { extra: 'x', other: true, blocks: [] });
  const right = block('paragraph', { blocks: [], other: true, extra: 'x' });
  const result = rejected([
    issue('block-attribute', 'block.extra'), issue('block-attribute', 'block.other'),
    issue('block-children', 'block.blocks'),
  ]);
  assert.deepEqual(validateBlockNode(left), result);
  assert.deepEqual(validateBlockNode(right), result);
  assertFrozen(validateBlockNode(left));
  const card = block('card', { slots: { extra: 'x' }, 'slots.title': 'x' });
  assert.deepEqual(validateBlockNode(card).issues, [
    issue('block-attribute', 'block.slots.title'), issue('block-attribute', 'block.slots.extra'),
  ]);
  assert.deepEqual(validateBlockTree([]), rejected([issue('block-tree', 'blocks')]));
  assert.deepEqual(validateBlockTree([block('section', { blocks: [block('heading')] }), block('heading')]),
    rejected([issue('block-id-duplicate', 'blocks[1].id')]));
  assert.deepEqual(validateBlockTree([block('section'), null, block('absent', { id: '' })]), rejected([
    issue('block-children', 'blocks[0].blocks'), issue('block-node', 'blocks[1]'),
    issue('block-id', 'blocks[2].id'), issue('block-type', 'blocks[2].type'),
  ]));
});

test('accessors are rejected without invocation', () => {
  let reads = 0;
  const access = (value, key) => Object.defineProperty(value, key, {
    enumerable: true, get() { reads++; throw Error('getter ran'); },
  });
  for (const [input, path] of [
    [access(block('heading'), 'type'), 'block.type'],
    [block('heading', { binding: access({}, 'field') }), 'block.binding.field'],
    [block('card', { slots: { media: access({}, 'src') } }), 'block.slots.media.src'],
    [block('section', { blocks: access([block('heading')], 0) }), 'block.blocks[0]'],
    [block('list', { items: [access({}, 'text')] }), 'block.items[0].text'],
  ]) assert.deepEqual(validateBlockNode(input), rejected([issue('block-data', path)]));
  assert.equal(reads, 0);
});

test('strict record prototypes and inherited data', () => {
  let reads = 0;
  const proto = { get type() { reads++; return 'heading'; } };
  const node = Object.assign(Object.create(proto), { id: 'heading' });
  assert.deepEqual(validateBlockNode(node), rejected([issue('block-data', 'block')]));
  assert.deepEqual(validateBlockNode(block('heading', { binding: Object.create({ field: 'title' }) })),
    rejected([issue('block-data', 'block.binding')]));

  const original = Object.getOwnPropertyDescriptor(Object.prototype, 'id');
  Object.defineProperty(Object.prototype, 'id', { configurable: true, get() { reads++; return 'inherited'; } });
  try {
    assert.deepEqual(validateBlockNode({ type: 'heading' }), rejected([issue('block-id', 'block.id')]));
  } finally {
    if (original) Object.defineProperty(Object.prototype, 'id', original);
    else Reflect.deleteProperty(Object.prototype, 'id');
  }
  assert.equal(reads, 0);
  const record = Object.assign(Object.create(null), block('heading', {
    binding: Object.assign(Object.create(null), { field: 'title' }),
  }));
  assert.deepEqual(validateBlockNode(record).normalized.binding, { field: 'title' });
});

test('sparse arrays and inherited indices', () => {
  assert.deepEqual(validateBlockTree(new Array(2 ** 32 - 1)), rejected([issue('block-array', 'blocks')]));
  const padded = Object.assign(new Array(1), { item: block('heading') });
  assert.deepEqual(validateBlockTree(padded), rejected([issue('block-array', 'blocks[0]')]));
  let reads = 0;
  const index = { get 0() { reads++; return block('heading'); } };
  const inherited = Object.setPrototypeOf(new Array(1), index);
  assert.deepEqual(validateBlockTree(inherited), rejected([issue('block-data', 'blocks')]));
  assert.deepEqual(validateBlockNode(block('table', { rows: [new Array(1)] })),
    rejected([issue('block-array', 'block.rows[0]')]));
  assert.equal(reads, 0);
});

test('cycles, unsafe keys and hidden properties', () => {
  const blocks = [];
  const looping = block('section', { blocks });
  blocks.push(looping);
  assert.deepEqual(validateBlockNode(looping), rejected([issue('block-cycle', 'block.blocks[0]')]));
  const unsafe = Object.defineProperty({}, '__proto__', { enumerable: true, value: {} });
  assert.deepEqual(validateBlockNode(block('paragraph', { content: unsafe })),
    rejected([issue('block-key', 'block.content')]));
  assert.deepEqual(validateBlockNode(Object.defineProperty(block('heading'), 'level', { value: 1 })),
    rejected([issue('block-data', 'block.level')]));
  assert.deepEqual(validateBlockNode(block('paragraph', { content: { [Symbol('extra')]: 1 } })),
    rejected([issue('block-key', 'block.content')]));
});
