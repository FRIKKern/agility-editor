import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import test from 'node:test';
import { transformWebToMail } from '../ops/mail-transform.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { buildElementFieldSpine as build, planElementFieldPropagation as plan } from './element-field-spine.js';

const field = (name, type = 'string', extra = {}) => ({ name, type, title: name, ...extra });
const schema = (...fields) => ({ type: 'article', fields });
const bound = (field, extra = {}) => ({ binding: { field, ...extra } });
const hero = (id, slots) => ({ id, type: 'hero', slots });
const section = (...blocks) => ({ id: 'article', type: /** @type {const} */ ('section'), blocks });
const edit = (field, value) => ({ kind: 'field', field, value });
const slotEdit = (surface, id, slot, value) => ({ kind: 'element', surface, id, slot, value });
const addresses = (updates) => updates.map(({ surface, id, slot, field }) => [surface, id, slot, field]);
const refused = (code, run) => throws(run, { code });
const title = (id) => ({ id, type: 'heading', ...bound('story.title') });

function fixture() {
  const doc = { story: { title: 'Draft', count: 2 }, url: '/visit' };
  return { doc, schema: schema(field('story.title'), field('story.count', 'number'), field('url', 'url')),
    surfaces: {
      tui: section(title('tui-title')),
      mail: section(title('mail-title'), hero('mail-copy', { subtitle: bound('story.title') })),
      web: section(hero('z', { meta: bound('story.count'), cta: bound('url'), title: bound('story.title'),
        subtitle: bound('story.title'), badge: bound('story.count') }), title('a')),
    } };
}

function frozen(value) {
  if (!value || typeof value !== 'object') return;
  ok(Object.isFrozen(value));
  Object.values(value).forEach(frozen);
}

test('routes mixed edits in Tier-1 and Element reading order', () => {
  const source = fixture();
  const spine = build(source);
  const edits = [slotEdit('mail', 'mail-copy', 'subtitle', 'Live'), edit('url', '/start'), edit('story.count', 0)];
  const result = plan(spine, edits);
  deepEqual(addresses(result.updates), [
    ['web', 'z', 'title', 'story.title'], ['web', 'z', 'subtitle', 'story.title'], ['web', 'z', 'cta', 'url'],
    ['web', 'z', 'badge', 'story.count'], ['web', 'z', 'meta', 'story.count'], ['web', 'a', 'title', 'story.title'],
    ['email', 'mail-title', 'title', 'story.title'], ['email', 'mail-copy', 'subtitle', 'story.title'],
    ['tui', 'tui-title', 'title', 'story.title'],
  ]);
  deepEqual(result.updates.map(({ value }) => value),
    ['Live', 'Live', '/start', 0, 0, 'Live', 'Live', 'Live', 'Live']);
  deepEqual(result.writes.map(({ field, value }) => [field, value]),
    [['story.count', 0], ['story.title', 'Live'], ['url', '/start']]);
  deepEqual(result.spine.doc, { story: { title: 'Live', count: 0 }, url: '/start' });
  deepEqual(plan(spine, edits.toReversed()), result);
  equal(source.doc.story.title, 'Draft');
  equal(spine.doc.story.title, 'Draft');
  frozen(spine);
  frozen(result);
});

test('indexes native projections and nested Elements', () => {
  const fields = schema(field('story.title'), field('notes'), field('other'));
  const first = { ...title('first'), intent: { boundFieldRefs: ['story.title', 'notes'] } };
  const web = section(first, title('second'));
  const email = transformWebToMail(web, { schema: fields });
  const tui = transformWebToTui(web);
  const nested = { ...web, blocks: [...web.blocks, { ...hero('group', { items: [{ body: bound('notes') }] }),
    blocks: [{ ...title('child'), boundFieldRefs: ['other'] }] }] };
  const spine = build({ doc: {}, schema: fields, surfaces: { web: nested, email, tui } });
  deepEqual(addresses(plan(spine, [edit('notes', 'Details')]).updates), [
    ['web', 'first', null, 'notes'], ['web', 'web.blocks[2].items[0]', 'body', 'notes'],
    ['email', 'first', null, 'notes'], ['tui', 'first', null, 'notes'],
  ]);
  deepEqual(plan(spine, [edit('story.title', 'Lead')]).updates.map(({ path }) => path), [
    'web.blocks[0]', 'web.blocks[1]', 'web.blocks[2].blocks[0]', 'email.chunks[0].nodes[0]',
    'email.chunks[1].nodes[0]', 'tui.nodes[0].block', 'tui.nodes[1].block',
  ]);
});

test('coalesces equivalent structured values and stops projection echoes', () => {
  const doc = { image: { src: '/start.png', alt: 'Trail' } };
  const spine = build({ doc, schema: schema(field('image', 'image')),
    surfaces: { web: section(hero('photo', { media: bound('image') })) } });
  const next = { src: '/next.png', alt: 'Bridge' };
  const peer = { alt: 'Bridge', src: '/next.png' };
  const result = plan(spine, [edit('image', next), slotEdit('web', 'photo', 'media', peer)]);
  next.alt = 'Outside';
  equal(result.writes.length, 1);
  equal(result.updates[0].value.alt, 'Bridge');
  frozen(result);
  refused('op', () => plan(result.spine, result.updates));
  const repeat = plan(result.spine, [slotEdit('web', 'photo', 'media', result.updates[0].value)]);
  deepEqual(repeat.writes, []);
  deepEqual(repeat.updates, []);
});

test('propagates derived values and fallbacks', () => {
  const fields = schema(field('count', 'number'), field('mirror', 'number', { deriveFrom: 'count' }),
    field('total', 'number', { deriveFrom: 'mirror' }));
  const spine = build({ doc: { count: 1 }, schema: fields, surfaces: {
    web: section(hero('tile', { badge: bound('count'), meta: bound('mirror') })),
    mail: section(hero('tile', { badge: bound('total', { fallback: 'Pending' }) })),
    tui: section(hero('tile', { badge: bound('total') })),
  } });
  const result = plan(spine, [edit('count', 0)]);
  deepEqual(result.spine.values, { count: 0, mirror: 0, total: 0 });
  deepEqual(result.spine.doc, { count: 0 });
  deepEqual(result.updates.map(({ value }) => value), [0, 0, 0, 0]);
  const clear = plan(result.spine, [edit('count', null)]);
  deepEqual(clear.updates.map(({ value }) => value), [null, null, 'Pending', null]);
  refused('readonly', () => plan(spine, [slotEdit('email', 'tile', 'badge', 3)]));
});

test('plans schema and value changes together', () => {
  const input = { doc: { count: 4 }, schema: schema(field('count', 'number')), surfaces: {
    web: section(hero('tile', { badge: bound('count') })),
    email: section(hero('tile', { meta: bound('count') })),
  } };
  const spine = build(input);
  const nextSchema = schema(field('count', 'boolean'));
  refused('binding-value', () => plan(spine, [], nextSchema));
  const changed = plan(spine, [edit('count', false)], nextSchema);
  deepEqual(changed.updates.map(({ value, definition }) => [value, definition.type]),
    [[false, 'boolean'], [false, 'boolean']]);
  const refresh = plan(changed.spine, [], schema(field('count', 'boolean', { title: 'Available' })));
  deepEqual(refresh.writes, []);
  deepEqual(refresh.updates.map(({ definition }) => definition.title), ['Available', 'Available']);
  refused('binding-field', () => plan(spine, [], schema()));
  refused('binding-type', () => plan(spine, [edit('count', '/visit')], schema(field('count', 'url'))));
  equal(spine.doc.count, 4);
});

test('rejects conflicts, unknown routes and incompatible bindings', () => {
  const input = fixture();
  const spine = build(input);
  refused('binding-conflict', () => plan(spine, [edit('story.count', 4), slotEdit('web', 'z', 'meta', 5)]));
  refused('binding-value', () => plan(spine, [edit('story.count', 4), edit('story.title', 8)]));
  refused('binding-field', () => plan(spine, [edit('story.missing', 'Missing')]));
  for (const [id, slot] of [['z', 'missing'], ['a', 'badge']])
    refused('binding-slot', () => plan(spine, [slotEdit('web', id, slot, 'Missing')]));
  const cases = [
    [hero('tile', { subtitle: bound('missing') }), 'binding-field'],
    [hero('tile', { typo: bound('story.title') }), 'binding-slot'],
    [hero('tile', { items: bound('story.title') }), 'binding-type'],
    [hero('tile', { title: bound('story.count') }), 'binding-type'],
    [hero('tile', { title: bound('story.title', { mode: 'value' }) }), 'binding-type'],
    [hero('tile', { cta: bound('constructor.path') }), 'binding-field'],
    [{ ...title('tile'), slots: { title: bound('story.title') } }, 'binding-slot'],
    [{ ...title('tile'), intent: { boundFieldRefs: ['missing'] } }, 'binding-field'],
  ];
  for (const [block, code] of cases)
    refused(code, () => build({ ...input, surfaces: { web: section(block) } }));
  refused('surface', () => build({ ...input, surfaces: { mail: section(), email: section() } }));
  refused('block-id', () => build({ ...input, surfaces: { web: section(title('one'), title('one')) } }));
  equal(spine.doc.story.count, 2);
});

test('rejects invalid and cyclic derivations', () => {
  const alias = (name, deriveFrom) => field(name, 'text', { deriveFrom });
  const input = { doc: {}, schema: schema(field('a'), alias('b', 'a')), surfaces: {} };
  const spine = build(input);
  refused('field-cycle', () => plan(spine, [], schema(alias('a', 'b'), alias('b', 'a'))));
  refused('field-cycle', () => build({ ...input, schema: schema(alias('a', 'a')) }));
  refused('binding-field', () => plan(spine, [], schema(alias('b', 'a'))));
  refused('binding-type', () => plan(spine, [], schema(field('a', 'boolean'), alias('b', 'a'))));
  refused('field-schema', () => plan(spine, [], schema(field('a'), field('a.b'))));
});

test('refuses accessors on inputs without invoking them', () => {
  let reads = 0;
  const getter = (key, data = {}) => Object.defineProperty(data, key, {
    enumerable: true, get() { reads++; throw new Error('Accessor executed'); },
  });
  const input = fixture(), spine = build(input);
  for (const dirty of [getter('doc'), { ...input, doc: { story: getter('title') } },
    { ...input, schema: schema(getter('type', field('story.title'))) },
    { ...input, surfaces: { web: section(hero('tile', { title: { binding: getter('field') } })) } }])
    refused('spine-data', () => build(dirty));
  refused('spine-data', () => plan(spine, [getter('value', edit('story.title', 'Draft'))]));
  refused('spine-data', () => plan(spine, [], getter('fields')));
  refused('spine-data', () => plan(spine, getter('0', [edit('story.title', 'Draft')])));
  equal(reads, 0);
});

test('rejects custom prototypes and ignores inherited properties', () => {
  let reads = 0;
  const input = fixture();
  const proto = { get title() { reads++; return 'Inherited'; } };
  refused('spine-data', () => build({ ...input, doc: { story: Object.create(proto) } }));
  refused('spine-data', () => plan(build(input), [Object.create(edit('story.title', 'Inherited'))]));
  Object.defineProperty(Object.prototype, 'story', { configurable: true,
    get() { reads++; return { title: 'Parent' }; } });
  try {
    const spine = build({ ...input, doc: {} });
    equal(spine.values['story.title'], null);
    equal(plan(spine, [edit('story.title', 'Own')]).spine.doc.story.title, 'Own');
  } finally {
    Reflect.deleteProperty(Object.prototype, 'story');
  }
  equal(reads, 0);
  const nullRecord = (data) => Object.assign(Object.create(null), data);
  const spine = build(nullRecord({ ...input, doc: nullRecord(input.doc) }));
  equal(spine.values['story.title'], 'Draft');
});

test('rejects sparse arrays, masked holes and non-data properties', () => {
  const input = fixture(), spine = build(input);
  const sparse = Array(1);
  const masked = Object.assign(Array(1), { extra: edit('story.title', 'Wrong index') });
  const disguised = Object.setPrototypeOf([], null);
  for (const edits of [sparse, masked, disguised]) refused('spine-data', () => plan(spine, edits));
  refused('spine-data', () => build({ ...input, surfaces: { web: { blocks: sparse } } }));
  refused('spine-data', () => plan(spine, [], { ...input.schema, fields: sparse }));
  const hidden = Object.defineProperty(edit('story.title', 'Hidden'), 'value', { enumerable: false });
  refused('spine-data', () => plan(spine, [hidden]));
});
