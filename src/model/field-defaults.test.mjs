import assert from 'node:assert/strict';
import test from 'node:test';
import { auditFieldDefaults as audit, hydrateMissingFields as hydrate, resolveFieldDefault as resolve }
  from './field-defaults.js';

const field = (name, type, spec = {}) => ({ name, type, title: name, ...spec });
const schema = (...fields) => ({ type: 'article', fields });
const locations = (findings) => findings.map(({ code, path, surface }) => [code, path, surface]);
const accessor = (key, object = {}) => Object.defineProperty(object, key, {
  enumerable: true,
  get() { assert.fail('Accessor ran'); },
});

function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

for (const [type, input, expected = input, spec = {}] of /** @type {const} */ ([
  ['text', '  Note  '],
  ['string', 'Notice'],
  ['number', -0, 0, { constraints: { min: 0, max: 5 } }],
  ['boolean', false],
  ['currency', 'usd 12.5', 'USD 12.50'],
  ['currency', 'JPY -0', 'JPY 0'],
  ['date', '2000-02-29'],
  ['url', 'HTTPS://EXAMPLE.TEST:443/a/../b', 'https://example.test/b'],
  ['url', 'MAILTO:Team@EXAMPLE.TEST', 'mailto:Team@example.test'],
  ['url', 'TEL:+123.456', 'tel:+123.456'],
  ['email', 'A.Team+ops@EXAMPLE.TEST', 'A.Team+ops@example.test'],
  ['enum', 'active', 'active', { options: ['draft', 'active'] }],
  ['enum', 'draft', 'draft', { options: { draft: 'Draft' } }],
  ['enum', false, false, { options: [true, false] }],
  ['image', '/media/item.png'],
  ['image', { src: 'HTTPS://EXAMPLE.TEST/a.png', alt: 'Sample', focal: [0, 1] },
    { src: 'https://example.test/a.png', alt: 'Sample', focal: [0, 1] }],
  ['portableDoc', { blocks: [{ type: 'text', text: 'Body' }] }],
  ['rich-text', { blocks: [{ text: 'Body' }] }],
  ['list', ['second', 'first', 'second'], ['second', 'first', 'second'], { options: ['first', 'second'] }],
])) {
  test(`resolves ${type} defaults across the Tier-1 surfaces`, () => {
    const definition = field('sample', type, { ...spec, default: input });
    for (const surface of ['web', 'email', 'mail', 'tui']) {
      const result = resolve(definition, surface);
      assert.deepEqual(result, expected);
      assertFrozen(result);
    }
  });
}

test('prefers surface overrides and normalizes legacy mail', () => {
  const model = field('title', 'text', {
    default: 'Common', surfaceDefaults: { web: 'Page', mail: 'Message', tui: 'Terminal' },
  });
  assert.deepEqual(['web', 'email', 'mail', 'tui'].map((id) => resolve(model, id)),
    ['Page', 'Message', 'Message', 'Terminal']);
  assert.equal(resolve(model, undefined, { surfaceId: 'mail' }), 'Message');
  const email = { ...model, surfaceDefaults: { email: '' } };
  assert.equal(resolve(email, 'mail'), '');
  assert.equal(resolve(email, 'web'), 'Common');
  assert.equal(resolve({ type: 'number', default: 5, surfaceDefaults: { tui: 0 } }, 'tui'), 0);
  assert.equal(resolve({ type: 'boolean', default: true, surfaceDefaults: { web: false } }), false);
});

test('rejects ambiguous and unknown surface keys', () => {
  const definition = field('title', 'text', { surfaceDefaults: { email: 'Message', mail: 'Message' } });
  assert.throws(() => resolve(definition, 'web'), /conflicting mail and email/);
  assert.equal(audit(schema(definition))[0].path, 'schema.fields[0].surfaceDefaults');
  assert.throws(() => resolve({ type: 'text', surfaceDefaults: { print: 'Form' } }), /surfaceDefaults/);
  assert.throws(() => resolve({ type: 'text' }, 'Mail'), /surfaceId/);
});

test('resolves typed empty states', () => {
  const empty = [
    ['text', ''], ['string', ''], ['number', null], ['boolean', null], ['currency', null], ['date', null],
    ['url', null], ['email', null], ['enum', null], ['image', null], ['list', []],
    ['portableDoc', { blocks: [] }], ['rich-text', { blocks: [] }],
  ];
  for (const [type, expected] of empty) {
    const definition = { type, options: type === 'enum' ? ['draft'] : undefined };
    const result = resolve(definition, 'tui');
    assert.deepEqual(result, expected);
    assertFrozen(result);
    assert.equal(resolve({ ...definition, required: true }, 'email'), null);
  }
});

test('refuses and audits unsafe URLs', () => {
  for (const value of [
    'javascript:alert(0)', 'data:text/plain,test', '//example.test/item', '/\\example.test',
    'https://name:token@example.test', 'https://@example.test', 'https://%75ser@example.test',
    'https:///example.test', 'https://example.test:65536', 'https:example.test', 'https://[::x]/',
    '/item%2g', '/item%0a', '/item\u202e', 'mailto:a@example.test?subject=x',
  ]) {
    const definition = field('link', 'url', { default: value, surfaceDefaults: { mail: value } });
    assert.throws(() => resolve(definition, 'tui'), /field\.default/);
    assert.deepEqual(locations(audit(schema(definition))), [
      ['field-default', 'schema.fields[0].default', undefined],
      ['field-default', 'schema.fields[0].surfaceDefaults.mail', undefined],
    ]);
  }
  assert.throws(() => resolve({ type: 'url', surfaceDefaults: { email: 'javascript:0' } }), /email/);
  assert.throws(() => resolve({ type: 'image', default: { src: 'javascript:0' } }), /default/);
});

test('audits only the missing required defaults on each surface', () => {
  const definition = schema(
    field('title', 'text', { required: true, default: '  ', surfaceDefaults: { mail: 'Message', tui: '' } }),
    field('total', 'number', { required: true, default: -1, constraints: { min: 0 }, surfaceDefaults: { web: 0 } }),
    field('enabled', 'boolean', { required: true, default: false }),
    field('body', 'portableDoc', { required: true, default: { blocks: [] } }),
  );
  const report = audit(definition);
  assert.equal(report.filter(({ code }) => code === 'field-default').length, 1);
  const missing = report.filter(({ code }) => code === 'field-default-required');
  assert.deepEqual(missing.map(({ path, surface }) => path.slice(-3) + surface),
    ['[0]web', '[0]tui', '[1]email', '[1]tui', '[3]web', '[3]email', '[3]tui']);
  assertFrozen(report);
  const scoped = audit(definition, { surfaceId: 'mail' });
  assert.deepEqual(scoped, report.filter(({ surface }) => surface === undefined || surface === 'email'));
  const title = field('title', 'text', { required: true, default: 'Common', surfaceDefaults: { email: ' ' } });
  assert.deepEqual(audit(schema(title)), []);
  assert.equal(resolve(title, 'mail'), 'Common');
});

test('strictly validates values and declarations', () => {
  for (const [type, value, extra] of [
    ['number', NaN], ['number', Infinity], ['number', '2'], ['number', 6, { max: 5 }],
    ['number', -1, { min: 0 }], ['text', null], ['boolean', 0], ['date', '1900-02-29'],
    ['date', '2024-04-31'], ['email', 'a..b@example.test'],
    ['currency', 'ZZZ 12.00'], ['currency', 'JPY 12.01'], ['currency', 12],
    ['image', { src: '/asset', alt: true }], ['portableDoc', { blocks: [42] }], ['portableDoc', { blocks: {} }],
    ['list', [null]], ['string', 'unknown', { enum: ['draft'] }],
  ]) {
    assert.throws(() => resolve({ type, default: value, constraints: extra }), /default/);
  }
  for (const type of ['object', 'constructor', {}, null]) assert.throws(() => resolve({ type }), /field\.type/);
  for (const constraints of [{ min: Infinity }, { max: '5' }, { min: 2, max: 1 }]) {
    assert.throws(() => resolve({ type: 'number', default: 1, constraints }), /constraints/);
  }
  for (const options of [undefined, 'draft', [], ['draft', 'draft'], [' '], [NaN], { a: '' }]) {
    assert.throws(() => resolve({ type: 'enum', options, default: 'draft' }), /options/);
  }
  assert.throws(() => resolve({ type: 'enum', options: ['draft'], default: 'Draft' }), /default/);
});

test('hydrates nested nullish slots and detaches authored and default data', () => {
  const image = { src: '/item.png', focal: [0.1, 0.9] };
  const item = { title: null, count: 0, visible: false, summary: '', extra: ['Authored'] };
  const definition = schema(
    field('item.title', 'text', { default: 'Common', surfaceDefaults: { web: 'Page', mail: 'Message' } }),
    field('item.count', 'number', { default: 3 }),
    field('item.visible', 'boolean', { default: true }),
    field('item.summary', 'text', { default: 'Summary' }),
    field('asset.image', 'image', { default: image }),
    field('missing', 'url'),
  );
  const doc = { item, asset: undefined };
  const result = hydrate(definition, doc);
  assert.deepEqual(result, { item: { ...item, title: 'Common' }, asset: { image }, missing: null });
  assert.equal(hydrate(definition, doc, { surfaceId: 'mail' }).item.title, 'Message');
  assert.deepEqual(hydrate(definition, result), result);
  assert.equal(item.title, null);
  assert.equal(doc.asset, undefined);
  assert.ok(!Object.isFrozen(image.focal) && !Object.isFrozen(item.extra));
  assert.notEqual(result.asset.image, image);
  assertFrozen(result);
  assert.throws(() => result.item.extra.push('Added'), TypeError);
  assert.throws(() => { result.asset.image.src = '/other'; }, TypeError);
});

test('accepts null prototypes and copies shared branches independently', () => {
  const shared = Object.assign(Object.create(null), { marker: 'Kept' });
  const doc = Object.fromEntries([['left', shared], ['right', shared], ['__proto__', { own: true }]]);
  const definition = Object.assign(Object.create(null), schema(field('left.item', 'text', { default: 'New' })));
  const result = hydrate(definition, doc);
  assert.deepEqual(result.left, { marker: 'Kept', item: 'New' });
  assert.deepEqual(result.right, { marker: 'Kept' });
  assert.deepEqual(Object.getOwnPropertyDescriptor(result, '__proto__').value, { own: true });
});

test('rejects invalid field paths and occupied non-record branches', () => {
  assert.throws(() => hydrate(schema(field('parent.child', 'text')), { parent: 0 }), /record/);
  for (const name of ['parent..child', 'constructor.value', 'ok.__proto__']) {
    assert.throws(() => hydrate(schema(field(name, 'text')), {}), /invalid name/);
  }
  assert.throws(() => hydrate(schema(field('parent.child', 'text'), field('parent', 'text')), {}), /overlapping/);
});

test('rejects accessors and custom prototypes', () => {
  const definition = schema(field('title', 'text', { default: 'Title' }));
  for (const spec of [
    accessor('type'), accessor('default', { type: 'text' }), Object.create({ type: 'text' }),
    { type: 'image', default: accessor('src') },
    { type: 'image', default: Object.create({ src: '/asset' }) },
    { type: 'text', surfaceDefaults: accessor('mail') }, { type: 'number', constraints: accessor('min') },
  ]) assert.throws(() => resolve(spec, 'email'), TypeError);
  assert.throws(() => hydrate(definition, accessor('title')), /data property/);
  assert.throws(() => hydrate(definition, Object.create({ title: 'Inherited' })), /record/);
  assert.throws(() => resolve({ type: 'text' }, 'web', accessor('surfaceId')), /data property/);
  assert.equal(audit(accessor('fields'))[0].code, 'field-schema');
});

test('rejects sparse, extended and subclassed arrays before consuming their contents', () => {
  class Custom extends Array {}
  const sparse = Array(1_000_000);
  const innerHole = ['draft', , 'active'];
  const extended = Object.assign(['draft'], { extra: 'Unexpected' });
  const accessorArray = accessor('0', Array(1));
  for (const array of [sparse, innerHole, extended, accessorArray, Custom.of('draft')]) {
    assert.throws(() => resolve({ type: 'enum', options: array, default: 'draft' }), TypeError);
    assert.throws(() => resolve({ type: 'portableDoc', default: { blocks: array } }), TypeError);
    assert.throws(() => hydrate({ fields: array }, {}), TypeError);
    assert.equal(audit({ fields: array })[0].code, 'field-schema');
    assert.throws(() => hydrate(schema(), { array }), TypeError);
  }
  const cycle = { blocks: [] };
  cycle.blocks.push(cycle);
  assert.throws(() => resolve({ type: 'portableDoc', default: cycle }), /acyclic/);
});
