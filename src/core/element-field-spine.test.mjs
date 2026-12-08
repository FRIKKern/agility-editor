import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import test from 'node:test';
import { transformWebToMail } from '../ops/mail-transform.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { buildElementFieldSpine as build, planElementFieldPropagation as plan } from './element-field-spine.js';

const TITLE = 'story.title', COUNT = 'story.count';
const field = (name, type = 'string', extra = {}) => ({ name, type, title: name, ...extra });
const schema = (...fields) => ({ type: 'article', fields });
const bound = (field, extra = {}) => ({ binding: { field, ...extra } });
const hero = (id, slots) => ({ id, type: 'hero', slots });
const section = (...blocks) => ({ id: 'article', type: /** @type {const} */ ('section'), blocks });
const webOnly = (...blocks) => ({ web: { blocks } });
const edit = (field, value) => ({ kind: 'field', field, value });
const slotEdit = (surface, id, slot, value) => ({ kind: 'element', surface, id, slot, value });
const values = ({ updates }) => updates.map(({ value }) => value);
const addresses = ({ updates }) => updates.map(({ surface, id, slot, field }) => [surface, id, slot, field]);
const refused = (code, run, ...args) => throws(() => run(...args), { name: 'OpRefused', code });
const title = (id) => ({ id, type: 'heading', ...bound(TITLE) });

function fixture() {
  const doc = { story: { title: 'Draft', count: 2 }, url: '/visit' };
  return { doc, schema: schema(field(TITLE), field(COUNT, 'number'), field('url', 'url')),
    surfaces: {
      tui: section(title('tui-title'), { id: 'cta', type: 'cta', ...bound('url') }),
      mail: section(title('mail-title'), hero('mail-copy', { subtitle: bound(TITLE) })),
      web: section(hero('z', { meta: bound(COUNT), cta: bound('url'), title: bound(TITLE),
        subtitle: bound(TITLE), badge: bound(COUNT) }), title('a')),
    } };
}

function frozen(value) {
  if (!value || typeof value !== 'object') return;
  ok(Object.isFrozen(value));
  Object.values(value).forEach(frozen);
}

test('routes mixed edits in Tier-1 reading order', () => {
  const source = fixture(), spine = build(source);
  const edits = [slotEdit('mail', 'mail-copy', 'subtitle', 'Live'), edit('url', '/start'), edit(COUNT, 0)];
  const result = plan(spine, edits);
  deepEqual(addresses(result), [
    ['web', 'z', 'title', TITLE], ['web', 'z', 'subtitle', TITLE], ['web', 'z', 'cta', 'url'],
    ['web', 'z', 'badge', COUNT], ['web', 'z', 'meta', COUNT], ['web', 'a', 'title', TITLE],
    ['email', 'mail-title', 'title', TITLE], ['email', 'mail-copy', 'subtitle', TITLE],
    ['tui', 'tui-title', 'title', TITLE], ['tui', 'cta', 'action', 'url'],
  ]);
  deepEqual(values(result),
    ['Live', 'Live', '/start', 0, 0, 'Live', 'Live', 'Live', 'Live', '/start']);
  deepEqual(result.writes.map(({ field, value }) => [field, value]),
    [[COUNT, 0], [TITLE, 'Live'], ['url', '/start']]);
  deepEqual(result.spine.doc, { story: { title: 'Live', count: 0 }, url: '/start' });
  deepEqual(plan(spine, edits.toReversed()), result);
  equal(source.doc.story.title, 'Draft');
  equal(spine.doc.story.title, 'Draft');
  frozen(spine);
  frozen(result);
});

test('indexes native projections and nested Elements', () => {
  const fields = schema(field(TITLE), field('notes'), field('other'));
  const first = { ...title('first'), intent: { boundFieldRefs: [TITLE, 'notes'] } };
  const web = section(first, title('second'));
  const email = transformWebToMail(web, { schema: fields });
  const tui = transformWebToTui(web);
  const nested = section(...web.blocks, { ...hero('group', { items: [{ body: bound('notes') }] }),
    blocks: [{ ...title('child'), boundFieldRefs: ['other'] }] });
  const spine = build({ doc: {}, schema: fields, surfaces: { web: nested, email, tui } });
  deepEqual(addresses(plan(spine, [edit('notes', 'Details')])), [
    ['web', 'first', null, 'notes'], ['web', 'web.blocks[2].items[0]', 'body', 'notes'],
    ['email', 'first', null, 'notes'], ['tui', 'first', null, 'notes'],
  ]);
  deepEqual(plan(spine, [edit(TITLE, 'Lead')]).updates.map(({ path }) => path), [
    'web.blocks[0]', 'web.blocks[1]', 'web.blocks[2].blocks[0]', 'email.chunks[0].nodes[0]',
    'email.chunks[1].nodes[0]', 'tui.nodes[0].block', 'tui.nodes[1].block',
  ]);
});

test('coalesces structured writes and stops projection echoes', () => {
  const spine = build({ doc: {}, schema: schema(field('image', 'image')),
    surfaces: webOnly(hero('photo', { media: bound('image') })) });
  const next = { src: '/next.png', alt: 'Bridge' };
  const peer = { alt: 'Bridge', src: '/next.png' };
  const result = plan(spine, [edit('image', next), slotEdit('web', 'photo', 'media', peer)]);
  next.alt = 'Outside';
  equal(result.writes.length, 1);
  equal(result.updates[0].value.alt, 'Bridge');
  frozen(result);
  refused('op', plan, result.spine, result.updates);
  const { writes, updates } = plan(result.spine, [slotEdit('web', 'photo', 'media', result.updates[0].value)]);
  deepEqual({ writes, updates }, { writes: [], updates: [] });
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
  deepEqual(values(result), [0, 0, 0, 0]);
  const clear = plan(result.spine, [edit('count', null)]);
  deepEqual(values(clear), [null, null, 'Pending', null]);
  const required = schema(...fields.fields.slice(0, 2), { ...fields.fields[2], required: true });
  refused('binding-value', plan, spine, [edit('count', null)], required);
  refused('readonly', plan, spine, [slotEdit('email', 'tile', 'badge', 3)]);
});

test('requires nonempty values on build, schema upgrade and edit', () => {
  const required = schema(field(TITLE, 'string', { required: true }));
  const input = { doc: { story: { title: null } }, schema: required, surfaces: {} };
  for (const doc of [input.doc, {}]) refused('binding-value', build, { ...input, doc });
  const optional = build({ ...input, schema: schema(field(TITLE)) });
  refused('binding-value', plan, optional, [], required);
  const { spine } = plan(optional, [edit(TITLE, 'Live')], required);
  for (const value of [null, ' \t ']) refused('binding-value', plan, spine, [edit(TITLE, value)]);
});

test('plans schema changes and enforces field read-only on Element edits', () => {
  const spine = build({ doc: { count: 4 }, schema: schema(field('count', 'number')), surfaces: {
    web: section(hero('tile', { badge: bound('count') })),
    email: section(hero('tile', { meta: bound('count') })),
  } });
  const flag = field('count', 'boolean', { readOnly: true });
  const nextSchema = schema(flag);
  refused('binding-value', plan, spine, [], nextSchema);
  const changed = plan(spine, [edit('count', false)], nextSchema);
  deepEqual(changed.updates.map(({ value, definition }) => [value, definition.type]),
    [[false, 'boolean'], [false, 'boolean']]);
  refused('readonly', plan, changed.spine, [slotEdit('web', 'tile', 'badge', true)]);
  const refresh = plan(changed.spine, [], schema({ ...flag, title: 'Available' }));
  deepEqual(refresh.writes, []);
  deepEqual(refresh.updates.map(({ definition }) => definition.title), ['Available', 'Available']);
  refused('binding-field', plan, spine, [], schema());
  refused('binding-type', plan, spine, [edit('count', '/visit')], schema(field('count', 'url')));
  equal(spine.doc.count, 4);
});

test('rejects conflicts and invalid bindings or routes', () => {
  const input = fixture(), spine = build(input);
  refused('binding-conflict', plan, spine, [edit(COUNT, 4), slotEdit('web', 'z', 'meta', 5)]);
  refused('binding-value', plan, spine, [edit(COUNT, 4), edit(TITLE, 8)]);
  refused('binding-field', plan, spine, [edit('story.missing', 'Missing')]);
  for (const [id, slot] of [['z', 'missing'], ['a', 'badge']])
    refused('binding-slot', plan, spine, [slotEdit('web', id, slot, 'Missing')]);
  const tile = (slot, field, extra = {}) => hero('tile', { [slot]: bound(field, extra) });
  const cases = [
    [tile('subtitle', 'missing'), 'binding-field'],
    [tile('typo', TITLE), 'binding-slot'],
    [tile('items', TITLE), 'binding-type'],
    [tile('title', COUNT), 'binding-type'],
    [tile('title', TITLE, { mode: 'value' }), 'binding-type'],
    [tile('cta', 'constructor.path'), 'binding-field'],
    [{ ...title('tile'), slots: { title: bound(TITLE) } }, 'binding-slot'],
    [{ ...title('tile'), intent: { boundFieldRefs: ['missing'] } }, 'binding-field'],
  ];
  for (const [block, code] of cases) refused(code, build, { ...input, surfaces: webOnly(block) });
  for (const surfaces of [{ mail: section(), email: section() }, { print: section() }])
    refused('surface', build, { ...input, surfaces });
  refused('surface', plan, spine, [slotEdit('print', 'z', 'title', 'Draft')]);
  refused('block-id', build, { ...input, surfaces: webOnly(title('one'), title('one')) });
  equal(spine.doc.story.count, 2);
});

test('rejects invalid and cyclic derivations', () => {
  const alias = (name, deriveFrom) => field(name, 'text', { deriveFrom });
  const input = { doc: {}, schema: schema(field('a'), alias('b', 'a')), surfaces: {} };
  const spine = build(input);
  refused('field-cycle', plan, spine, [], schema(alias('a', 'b'), alias('b', 'a')));
  refused('field-cycle', build, { ...input, schema: schema(alias('a', 'a')) });
  refused('binding-field', plan, spine, [], schema(alias('b', 'a')));
  refused('binding-type', plan, spine, [], schema(field('a', 'boolean'), alias('b', 'a')));
  refused('field-schema', plan, spine, [], schema(field('a'), field('a.b')));
});

test('refuses unsafe inputs without reading accessors or inherited data', () => {
  const input = fixture(), spine = build(input);
  let reads = 0;
  const getter = (key, data = {}) => Object.defineProperty(data, key, {
    enumerable: true, get() { reads++; },
  });
  const sparse = Array(1_000_000);
  for (const dirty of [getter('doc'), { ...input, doc: { story: getter('title') } },
    { ...input, doc: { story: Object.create(getter('title')) } },
    { ...input, schema: schema(getter('type', field(TITLE))) },
    { ...input, surfaces: webOnly(hero('tile', { title: { binding: getter('field') } })) },
    { ...input, surfaces: { web: { blocks: sparse } } }]) refused('spine-data', build, dirty);

  const write = edit(TITLE, 'Draft');
  const masked = Object.assign(Array(1), { extra: write });
  const hidden = Object.defineProperty({ ...write }, 'value', { enumerable: false });
  class Sub extends Array {}
  for (const edits of [sparse, masked, Object.setPrototypeOf([], null), new Sub(), [hidden],
    [getter('value', { ...write })], getter('0', [write]), [Object.create(write)]])
    refused('spine-data', plan, spine, edits);
  for (const dirty of [getter('fields'), { ...input.schema, fields: sparse }])
    refused('spine-data', plan, spine, [], dirty);

  Object.defineProperty(Object.prototype, 'story', { configurable: true,
    get() { reads++; return { title: 'Parent' }; } });
  try {
    const empty = build({ ...input, doc: {} });
    equal(empty.values[TITLE], null);
    equal(plan(empty, [write]).spine.doc.story.title, 'Draft');
  } finally {
    Reflect.deleteProperty(Object.prototype, 'story');
  }
  equal(reads, 0);
  const nullRecord = (data) => Object.assign(Object.create(null), data);
  equal(build(nullRecord({ ...input, doc: nullRecord(input.doc) })).values[TITLE], 'Draft');
});
