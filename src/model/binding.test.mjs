import assert from 'node:assert/strict';
import test from 'node:test';
import { projectSectionWithDoc, resolveBlockValue, validateBindings } from './binding.js';

/** @type {import('./binding.js').DocSchema} */
const schema = {
  type: 'page',
  fields: [
    { name: 'hero.title', type: 'string', title: 'Heading' },
    { name: 'body', type: 'portableDoc', title: 'Body' },
    { name: 'cover', type: 'image', title: 'Cover' },
    { name: 'action', type: 'url', title: 'Action' },
    { name: 'enabled', type: 'boolean', title: 'Enabled' },
    { name: 'count', type: 'number', title: 'Count' },
  ],
};

test('projection uses each live field in order and keeps the stored blocks and arrangement intact', () => {
  const blocks = [
    { type: 'heading', id: 'h', heading: 'Local', level: 1, binding: { field: 'hero.title' } },
    { type: 'text', id: 't', text: 'Old text', binding: { field: 'body' } },
    { type: 'image', id: 'i', src: '/old.png', binding: { field: 'cover' } },
    { type: 'button', id: 'a', text: 'Read more', binding: { field: 'action' } },
    { type: 'toggle', id: 'e', content: true, binding: { field: 'enabled' } },
    { type: 'counter', id: 'c', content: 5, binding: { field: 'count' } },
    { type: 'text', id: 'local', text: 'Standalone' },
  ];
  const section = { id: 's1', layout: { mode: 'place' }, blocks };
  const doc = {
    hero: { title: '' },
    body: { blocks: [{ type: 'text', text: 'Live body' }] },
    cover: { src: '/new.png', alt: 'A leaf' },
    action: '/read',
    enabled: false,
    count: 0,
  };
  const before = structuredClone({ section, doc });
  assert.deepEqual(validateBindings(section, doc, schema), []);
  const projected = projectSectionWithDoc(section, doc);
  assert.deepEqual(projected.blocks.map(({ id }) => id), ['h', 't', 'i', 'a', 'e', 'c', 'local']);
  assert.equal(projected.layout, section.layout);
  assert.equal(projected.blocks[0].heading, '');
  assert.equal(projected.blocks[0].level, 1);
  assert.deepEqual(projected.blocks[1].content, doc.body);
  assert.equal(Object.hasOwn(projected.blocks[1], 'text'), false);
  assert.equal(projected.blocks[2].src, '/new.png');
  assert.equal(projected.blocks[2].alt, 'A leaf');
  assert.equal(projected.blocks[3].href, '/read');
  assert.equal(projected.blocks[3].text, 'Read more');
  assert.equal(projected.blocks[4].content, false);
  assert.equal(projected.blocks[5].content, 0);
  assert.equal(projected.blocks[6], blocks[6]);
  assert.notEqual(projected.blocks[1].content, doc.body);
  assert.deepEqual({ section, doc }, before);
});

test('missing fields resolve to the explicit fallback, then the standalone canvas value', () => {
  const block = { type: 'heading', id: 'h', heading: 'Local', content: 'Old' };
  assert.equal(resolveBlockValue(block, {}), 'Local');
  assert.equal(resolveBlockValue({ ...block, binding: { field: 'hero.title' } }, { hero: null }), 'Local');
  const bound = { ...block, binding: { field: 'hero.title', fallback: '' } };
  assert.equal(resolveBlockValue(bound, { hero: { title: null } }), '');
  assert.equal(projectSectionWithDoc({ blocks: [bound] }, {}).blocks[0].heading, '');
  assert.equal(resolveBlockValue({ type: 'figure', id: 'f', src: '/leaf.png', caption: 'Leaf' }, {}), '/leaf.png');
});

test('unsafe paths, unknown fields, mismatched modes and incompatible field types have stable findings', () => {
  /** @type {import('./binding.js').FieldBinding[]} */
  const bindings = [
    { field: 'hero.__proto__.title' }, { field: 'constructor.title' }, { field: 'hero.prototype' },
    { field: 'hero..title' }, { field: 'hero[title]' }, { field: 'hero.title\n' }, { field: 'missing' },
    { field: 'cover' }, { field: 'hero.title', mode: 'rich' }, { field: 'hero.title' },
  ];
  const blocks = bindings.map((binding, index) => ({ type: 'heading', id: String(index), binding }));
  const doc = { hero: { title: 1 }, cover: '/leaf.png' };
  const findings = validateBindings({ blocks }, doc, schema);
  assert.deepEqual(findings.map(({ code }) => code), [
    'binding-path', 'binding-path', 'binding-path', 'binding-path', 'binding-path', 'binding-path', 'binding-field',
    'binding-type', 'binding-type', 'binding-value',
  ]);
  assert.equal(findings[0].path, 'blocks[0].binding.field');
  assert.equal(findings.at(-1).path, 'blocks[9].binding');
});

test('field lookup uses owned data and never evaluates accessors or walks arrays', () => {
  const block = { type: 'heading', id: 'h', heading: 'Local', binding: { field: 'hero.title' } };
  const inherited = { hero: Object.create({ title: 'Inherited' }) };
  const accessor = { hero: { get title() { throw new Error('getter was called'); } } };
  const array = { hero: Object.assign([], { title: 'Array title' }) };
  for (const doc of [inherited, accessor, array]) assert.equal(resolveBlockValue(block, doc), 'Local');
  for (const field of ['__proto__.title', 'hero.constructor', 'hero.prototype']) {
    const doc = { hero: { constructor: 'Unsafe', prototype: 'Unsafe' }, ['__proto__']: { title: 'Unsafe' } };
    assert.equal(resolveBlockValue({ ...block, binding: { field } }, doc), 'Local');
  }
  const owned = { hero: Object.assign(Object.create(null), { title: 'Owned' }) };
  assert.equal(resolveBlockValue(block, owned), 'Owned');
});

test('an accessor field never reads `value` from Object.prototype', () => {
  const block = { type: 'heading', id: 'h', heading: 'Local', binding: { field: 'hero.title' } };
  const hero = {};
  Object.defineProperty(hero, 'title', { enumerable: true, get: () => 'Getter' });
  /** @type {any} */ (Object.prototype).value = 'Polluted';
  let value;
  try { value = resolveBlockValue(block, { hero }); } finally { delete (/** @type {any} */ (Object.prototype).value); }
  assert.equal(value, 'Local');
});
