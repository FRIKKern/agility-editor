import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { parseEnvelope, serializeEnvelope, validateEnvelope } from './portable-envelope.js';

function fixture() {
  /** @satisfies {import('./portable-envelope.js').Envelope} */
  const envelope = {
    version: 1,
    doc: {
      type: 'page',
      blocks: [{
        type: 'section',
        id: 'hero',
        layout: {
          mode: 'place',
          grid: { row: 'token:row.m', gap: 'token:gap.m' },
          relations: [{ rel: 'lead', block: 'heading' }],
          frames: { wide: { cols: 24, ref: true, places: { heading: { area: [1, 1, 3, 25] } } } },
        },
        blocks: [
          { type: 'heading', id: 'heading', binding: { mode: 'text', field: 'hero.title', fallback: 'Welcome' } },
          { type: 'image', id: 'cover', binding: { field: 'cover' } },
        ],
      }],
    },
    schema: { type: 'page', fields: [
      { name: 'hero.title', type: 'string', title: 'Hero title', required: true },
      { name: 'cover', type: 'image', title: 'Cover' },
    ] },
    values: { hero: { title: 'Live title' }, cover: { src: '/cover.png', alt: 'Hills at dawn' } },
    surfaces: {
      web: { frames: ['wide', 'compact'], limits: { 2: 'two', 10: 'ten', a: true } },
      tui: { frame: 'cell' },
      mail: { frame: 'mail' },
    },
  };
  return envelope;
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseKeys(item)]));
  return value;
}

function freezeTree(value) {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freezeTree);
    Object.freeze(value);
  }
  return value;
}

test('canonical bytes preserve placement, bindings, declared profiles and reading order', () => {
  const source = fixture();
  const { doc, ...opts } = source;
  const raw = serializeEnvelope(doc, opts);
  const parsed = parseEnvelope(raw);

  assert.deepEqual(parsed, source);
  assert.deepEqual(validateEnvelope(parsed), []);
  assert.deepEqual(Object.keys(parsed), ['doc', 'schema', 'surfaces', 'values', 'version']);
  assert.deepEqual(Object.keys(parsed.surfaces), ['mail', 'tui', 'web']);
  assert.match(raw, /"limits":\{"10":"ten","2":"two","a":true\}/);
  assert.deepEqual(parsed.doc.blocks[0].blocks.map(({ id }) => id), ['heading', 'cover']);
  assert.deepEqual(parsed.surfaces.web.frames, ['wide', 'compact']);

  assert.equal(serializeEnvelope(parsed), raw);
  assert.equal(serializeEnvelope(parsed.doc, parsed), raw);
  const { doc: reorderedDoc, ...reorderedOpts } = reverseKeys(source);
  assert.equal(serializeEnvelope(reorderedDoc, reorderedOpts), raw);
  assert.equal(serializeEnvelope(parseEnvelope(JSON.stringify(reverseKeys(source), null, 2))), raw);

  const reordered = fixture();
  reordered.doc.blocks[0].blocks.reverse();
  assert.notEqual(serializeEnvelope(reordered), raw);
});

test('a document alone gets version 1, empty Document Fields and a web profile', () => {
  const doc = { sections: [{ id: 'intro', blocks: [{ type: 'paragraph', id: 'body', text: 'Welcome' }] }] };
  const raw = serializeEnvelope(doc);
  const parsed = parseEnvelope(raw);
  assert.deepEqual(parsed, {
    version: 1, doc, schema: { type: 'page', fields: [] }, values: {}, surfaces: { web: {} },
  });
  assert.equal(serializeEnvelope(parsed), raw);
});

test('a canonical M1 draft section retains its frames and validates root placement references', () => {
  const section = createM1Page();
  const raw = serializeEnvelope(section);
  assert.deepEqual(parseEnvelope(raw).doc, section);

  section.layout.frames.wide.places.missing = { area: [1, 1, 2, 2] };
  assert.throws(() => serializeEnvelope(section), /doc.layout.frames.wide.places.missing: .*not a child/);
});

test('validating and serializing a frozen source leaves every input property intact', () => {
  const source = fixture();
  const original = JSON.stringify(source);
  freezeTree(source);
  const { doc, ...opts } = source;
  freezeTree(opts);

  assert.deepEqual(validateEnvelope(source), []);
  const raw = serializeEnvelope(doc, opts);
  assert.equal(serializeEnvelope(source), raw);
  assert.equal(JSON.stringify(source), original);

  const parsed = parseEnvelope(raw);
  const hero = /** @type {typeof source.values.hero} */ (parsed.values.hero);
  hero.title = 'Edited elsewhere';
  assert.equal(source.values.hero.title, 'Live title');
  assert.equal(serializeEnvelope(doc, opts), raw);
});

const heading = (envelope) => envelope.doc.blocks[0].blocks[0];
const layout = (envelope) => envelope.doc.blocks[0].layout;

/** @type {[string, (envelope: any) => void, string, RegExp][]} */
const invalidCases = [
  ['unsupported version', (e) => { e.version = 2; }, 'envelope-version', /unsupported portable envelope version/],
  ['missing version', (e) => { delete e.version; }, 'envelope-version', /unsupported portable envelope version/],
  ['string version', (e) => { e.version = '1'; }, 'envelope-version', /unsupported portable envelope version/],
  ['missing web profile', (e) => { delete e.surfaces.web; }, 'web-surface', /canonical web profile is required/],
  ['malformed web profile', (e) => { e.surfaces.web = []; }, 'web-surface', /canonical web profile is required/],
  ['unknown surface', (e) => { e.surfaces.print = {}; }, 'surface-profile', /Tier-1 surface profile/],
  ['malformed mail profile', (e) => { e.surfaces.mail = null; }, 'surface-profile', /Tier-1 surface profile/],
  ['orphan binding', (e) => { e.schema.fields.shift(); }, 'binding-field', /absent from the schema/],
  ['orphan binding with a fallback and live value', (e) => { heading(e).binding.field = 'hero.other';
    e.values.hero.other = 'Stored data'; }, 'binding-field', /absent from the schema/],
  ['malformed binding', (e) => { heading(e).binding = []; }, 'binding', /expected a field binding/],
  ['unsafe binding path', (e) => { heading(e).binding.field = 'hero.constructor'; }, 'binding-path', /safe field path/],
  ['incompatible binding type', (e) => { heading(e).binding.field = 'cover'; }, 'binding-type', /must fit the block/],
  ['wrong bound value type', (e) => { e.values.hero.title = 7; }, 'binding-value', /wrong type/],
  ['duplicate field path', (e) => { e.schema.fields.push(e.schema.fields[0]); }, 'field-schema', /unique path/],
  ['conflicting field path', (e) => { e.schema.fields.push({ name: 'hero', title: 'Hero', type: 'string' }); },
    'field-schema', /cannot extend another field path/],
  ['missing block id', (e) => { delete heading(e).id; }, 'block', /needs an id/],
  ['duplicate block id', (e) => { e.doc.blocks[0].blocks[1].id = 'heading'; }, 'block-id', /ids must be unique/],
  ['unknown placement target', (e) => { layout(e).frames.wide.places.missing = { area: [1, 1, 2, 2] }; },
    'place-orphan', /not a child of this section/],
  ['unknown relation target', (e) => { layout(e).relations[0].block = 'missing'; },
    'relation-block', /not a child of this section/],
];

for (const [name, change, code, message] of invalidCases) {
  test(`fails closed for ${name}`, () => {
    const invalid = fixture();
    change(invalid);
    freezeTree(invalid);
    assert.ok(validateEnvelope(invalid).some((issue) => issue.code === code));
    assert.throws(() => parseEnvelope(JSON.stringify(invalid)), message);
    assert.throws(() => serializeEnvelope(invalid), message);
  });
}

test('explicit options cannot silently replace a missing web or unsupported version', () => {
  const doc = { blocks: [] };
  // @ts-expect-error Exercise malformed options from JavaScript callers.
  assert.throws(() => serializeEnvelope(doc, { surfaces: { mail: {} } }), /canonical web profile/);
  // @ts-expect-error Exercise a future version at runtime.
  assert.throws(() => serializeEnvelope(doc, { version: 2 }), /unsupported portable envelope version/);
});

test('an absent live value can still use the binding fallback', () => {
  const input = fixture();
  delete input.values.hero;
  const parsed = parseEnvelope(serializeEnvelope(input));
  assert.equal(parsed.doc.blocks[0].blocks[0].binding.fallback, 'Welcome');
  assert.equal(Object.hasOwn(parsed.values, 'hero'), false);
});

test('refuses non-JSON input and performs no implicit raw-text coercion', () => {
  assert.throws(() => parseEnvelope('-'), SyntaxError);
  assert.throws(() => parseEnvelope('null'), /expected an envelope object/);
  assert.throws(() => parseEnvelope({ toString: () => assert.fail('raw text was coerced') }), /expected.*JSON text/i);

  const { doc } = fixture();
  for (const value of [undefined, Infinity, new Date(0), Array(1)]) {
    assert.throws(() => serializeEnvelope({ ...doc, value }), /plain JSON data|dense array/);
  }
  const cyclic = { ...doc, self: null };
  cyclic.self = cyclic;
  assert.throws(() => serializeEnvelope(cyclic), /cyclic data/);

  const accessor = Object.defineProperty({ ...doc }, 'title', {
    enumerable: true,
    get() { assert.fail('an accessor was executed'); },
  });
  assert.throws(() => serializeEnvelope(accessor), /enumerable data property/);
  // @ts-expect-error Exercise non-data options at runtime.
  assert.throws(() => serializeEnvelope(doc, { toJSON: () => assert.fail('toJSON was called') }), /plain JSON data/);
});

test('preserves shared records and literal object keys without modifying prototypes', () => {
  const metadata = JSON.parse('{"__proto__":{"note":"stored"},"caption":"Caption"}');
  const parsed = parseEnvelope(serializeEnvelope({ blocks: [], first: metadata, second: metadata }));
  assert.deepEqual(parsed.doc.first, metadata);
  assert.deepEqual(parsed.doc.second, metadata);
  assert.equal(Object.getPrototypeOf(parsed.doc.first), Object.prototype);
  assert.equal(Object.hasOwn(parsed.doc.first, '__proto__'), true);
});
