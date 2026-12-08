import assert from 'node:assert/strict';
import test from 'node:test';
import { auditLegacyBindings, planSlotMigration, applySlotMigration } from './element-slot-migrate.js';
import { mapBlockSlots } from './slot-map.js';

const heading = (id = 'lead', field = 'story.title') => ({
  id, type: 'heading', heading: 'Draft lead', binding: { field },
});
const field = (name, type) => ({ name, type, title: name });
/** @param {Record<string, any>[]} [blocks] */
const state = (blocks = [heading()]) => ({
  section: { id: 'intro', blocks },
  schema: { type: 'story', fields: [field('story.title', 'string'), field('detail', 'portableDoc'),
    field('cover', 'image'), field('destination', 'url'), field('active', 'boolean')] },
  doc: { story: { title: 'Live lead' }, detail: { blocks: [{ text: 'Live note' }] },
    cover: '/cover.png', destination: '/route', active: false },
});

function frozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) frozen(child);
}

test('audits mixed blocks and emits operations sorted by block id', () => {
  const blocks = [heading('z'), {
    id: 'm', type: 'paragraph', slots: { body: { text: 'Ready', binding: { field: 'story.title' } } },
  }, { id: 'a', type: 'paragraph', binding: { field: 'detail' } },
  { id: 'b', type: 'badge', content: true, binding: { field: 'active' } }];
  const input = state(blocks), before = structuredClone(input), audit = auditLegacyBindings(input);
  assert.deepEqual(audit.findings, []);
  assert.deepEqual(audit.ops.map(({ blockId, slot, binding }) => [blockId, slot, binding.mode]),
    [['a', 'body', 'rich'], ['b', 'badge', 'value'], ['z', 'title', 'text']]);
  assert.deepEqual(auditLegacyBindings(state([...blocks].reverse())).ops, audit.ops);
  assert.deepEqual(input, before);
  frozen(audit);
});

test('reports all binding blockers', () => {
  const input = state([
    { ...heading('items'), slots: { items: { binding: { field: 'story.title' } } } },
    heading('missing', 'absent'), heading('wrong', 'cover'),
    { ...heading('both'), slots: { title: { text: 'A draft', binding: { field: 'story.title' } } } },
    { ...heading('double'), title: 'First', slots: { title: 'Second' } },
    { id: 'collection', type: 'cards', items: [], binding: { field: 'story.title' } }, heading('valid'),
  ]);
  const audit = auditLegacyBindings(input);
  assert.deepEqual(audit.findings.map(({ code, path }) => [code, path]), [
    ['binding-slot', 'section.blocks[0].slots.items'], ['binding-field', 'section.blocks[1].binding'],
    ['binding-type', 'section.blocks[2].binding'], ['slot-conflict', 'section.blocks[3].slots.title'],
    ['slot-conflict', 'section.blocks[4].slots.title'], ['binding-slot', 'section.blocks[5].binding'],
  ]);
  assert.deepEqual(audit.ops.map((op) => op.blockId), ['valid']);
  assert.throws(() => planSlotMigration(input), { code: 'binding-slot', findings: audit.findings });
  const nested = { ...heading(), heading: { binding: { field: 'story.title' } } };
  assert.throws(() => planSlotMigration(state([nested])), { code: 'slot-conflict' });
});

test('normalizes mail to email and keeps live and authored content across the three surfaces', () => {
  const input = state([{ ...heading(), slots: { title: 'Inline lead', caption: 'On the route' } },
    { id: 'body', type: 'paragraph', body: ['Pack ', { text: 'lunch' }], binding: { field: 'detail' } },
    { id: 'badge', type: 'badge', slots: { badge: 0 }, binding: { field: 'active' } }]);
  assert.deepEqual(planSlotMigration(input, { surface: 'mail' }), planSlotMigration(input, { surface: 'email' }));
  for (const surface of /** @type {const} */ (['web', 'mail', 'email', 'tui'])) {
    const plan = planSlotMigration(input, { surface });
    assert.equal(plan.surface, surface === 'mail' ? 'email' : surface);
    const { state: next } = applySlotMigration(input, plan);
    const [lead, body, badge] = next.section.blocks;
    assert.deepEqual(lead.slots, { title: { value: 'Inline lead', binding: { field: 'story.title', mode: 'text' } },
      caption: 'On the route' });
    assert.deepEqual(body.slots.body.value, ['Pack ', { text: 'lunch' }]);
    assert.equal(badge.slots.badge.value, 0);
    const renderer = surface === 'email' ? 'mail' : surface;
    assert.equal(mapBlockSlots(lead, renderer, { doc: next.doc }).slots.title.text, 'Live lead');
    assert.equal(mapBlockSlots(lead, renderer).slots.title.text, 'Inline lead');
    assert.equal(mapBlockSlots(body, renderer).slots.body.text, 'Pack lunch');
    assert.equal(mapBlockSlots(badge, renderer, { doc: next.doc }).slots.badge.text, 'false');
    assert.deepEqual(auditLegacyBindings(next), { ops: [], findings: [] });
  }
});

test('retains action and media metadata and the precedence of the binding fallback', () => {
  const input = state([
    { id: 'note', type: 'heading', text: 'Authored', binding: { field: 'story.title', fallback: '' } },
    { id: 'cover', type: 'figure', child: { src: '/draft.png', alt: 'At the bend' }, width: 480,
      binding: { field: 'cover' } },
    { id: 'link', type: 'button', action: { label: 'Read the route', href: '/draft' },
      binding: { field: 'destination', fallback: '/backup' } },
  ]);
  const { state: next } = applySlotMigration(input, planSlotMigration(input));
  const [note, cover, link] = next.section.blocks;
  assert.equal(mapBlockSlots(note, 'web').slots.title.text, '');
  assert.deepEqual(cover.slots.media, { type: 'figure', width: 480, src: '/draft.png', alt: 'At the bend',
    binding: { field: 'cover', mode: 'media' } });
  assert.equal(mapBlockSlots(cover, 'web').slots.media.src, '/draft.png');
  assert.equal(link.slots.action.href, '/draft');
  assert.equal(link.slots.action.label, 'Read the route');
  assert.equal(mapBlockSlots(link, 'web').slots.action.href, '/backup');
});

test('rolls back nested moves with the exact authored shape and can reapply', () => {
  const input = state([
    { ...heading('parent'), slots: { items: [{ ...heading('item'), slots: undefined }, { title: 'Standalone' }] } },
    { id: 'group', type: 'section', blocks: [{ ...heading('child'), title: 'Flat slot', slots: Object.create(null) }] },
    { ...heading('simple'), binding: { field: 'story.title', mode: undefined } },
  ]);
  const plan = planSlotMigration(input, { surface: 'tui' });
  const { state: next, inverse } = applySlotMigration(input, plan);
  const { state: restored, inverse: redo } = applySlotMigration(next, inverse);
  assert.deepEqual(restored, input);
  assert.deepEqual(redo, plan);
  assert.deepEqual(applySlotMigration(restored, redo).state, next);
  for (const value of [plan, next, inverse, restored, redo]) frozen(value);
});

test('rejects stale, conflicting, reordered and edited plans atomically', () => {
  const input = state([heading('a'), heading('b')]), plan = planSlotMigration(input);
  const initial = structuredClone(input);
  for (const changed of [
    state([heading('a'), { ...heading('b'), heading: 'Edited draft' }]),
    state([heading('a'), { ...heading('b'), slots: { title: { binding: { field: 'story.title' } } } }]),
    { ...input, doc: { story: { title: 'Edited field' } } },
  ]) {
    const before = structuredClone(changed);
    assert.throws(() => applySlotMigration(changed, plan), { code: 'slot-stale' });
    assert.deepEqual(changed, before);
  }
  for (const ops of [[...plan.ops].reverse(), [...plan.ops, plan.ops[0]], plan.ops.slice(0, 1)]) {
    assert.throws(() => applySlotMigration(input, { ...plan, ops }), { code: 'slot-stale' });
  }
  const { state: next, inverse } = applySlotMigration(input, plan);
  assert.throws(() => applySlotMigration(next, plan), { code: 'slot-stale' });
  assert.throws(() => applySlotMigration({ ...next, rev: 2 }, inverse), { code: 'slot-stale' });
  assert.deepEqual(input, initial);
});

test('rejects accessors on values, array slots, options and plans without running them', () => {
  let calls = 0;
  const getter = () => { calls++; return 'unexpected'; };
  const input = state(), plan = planSlotMigration(input);
  for (const [object, key] of [[input, 'section'], [input.doc.story, 'title'], [input.schema.fields, '0'],
    [input.section.blocks[0].binding, 'field']]) {
    const desc = Object.getOwnPropertyDescriptor(object, key);
    Object.defineProperty(object, key, { get: getter, enumerable: true, configurable: true });
    assert.throws(() => auditLegacyBindings(input), { code: 'slot-data' });
    Object.defineProperty(object, key, desc);
  }
  const options = Object.defineProperty({}, 'surface', { get: getter });
  assert.throws(() => planSlotMigration(input, options), { code: 'slot-data' });
  const badPlan = Object.defineProperty({ ...plan }, 'ops', { get: getter });
  assert.throws(() => applySlotMigration(input, badPlan), { code: 'slot-data' });
  assert.equal(calls, 0);
});

test('uses plain records and own field data', () => {
  const input = state(), plan = planSlotMigration(input);
  const inherited = Object.create({ get field() { return assert.fail('Inherited getter ran'); } });
  assert.throws(() => auditLegacyBindings(state([{ ...heading(), binding: inherited }])), { code: 'slot-data' });
  assert.throws(() => applySlotMigration(input, Object.create(plan)), { code: 'slot-data' });
  const ownState = Object.assign(Object.create(null), input);
  assert.equal(Object.getPrototypeOf(planSlotMigration(ownState).source), null);
  try {
    Object.defineProperty(Object.prototype, 'inheritedTitle', { get: () => assert.fail('Prototype getter ran'),
      configurable: true });
    const source = state([heading('lead', 'inheritedTitle')]);
    source.schema.fields.push(field('inheritedTitle', 'string'));
    assert.equal(planSlotMigration(source).ops[0].binding.field, 'inheritedTitle');
  } finally {
    Reflect.deleteProperty(Object.prototype, 'inheritedTitle');
  }
});

test('rejects million-slot sparse inputs and Array subclasses in every data entry point', () => {
  const input = state(), plan = planSlotMigration(input), sparse = new Array(1e6), tail = new Array(1e6);
  tail[tail.length - 1] = heading();
  class BlockList extends Array {}
  const offset = Object.assign([, heading()], { extra: heading() });
  for (const list of [sparse, tail, offset, new BlockList(heading())]) {
    assert.throws(() => auditLegacyBindings(state(list)), { code: 'slot-data' });
    assert.throws(() => planSlotMigration({ ...input, schema: { fields: list } }), { code: 'slot-data' });
    assert.throws(() => applySlotMigration(input, { ...plan, ops: list }), { code: 'slot-data' });
  }
});

test('rejects invalid types and preserves valid missing values and empty migrations', () => {
  const input = state();
  assert.throws(() => planSlotMigration(input, { surface: /** @type {any} */ ('print') }), RangeError);
  assert.throws(() => planSlotMigration(state([{ ...heading(), binding: { field: 'story.title', mode: 'rich' } }])),
    { code: 'binding-type' });
  assert.throws(() => planSlotMigration(state([{ ...heading(), binding: { field: 'story.title', fallback: 3 } }])),
    { code: 'binding-fallback' });
  assert.throws(() => planSlotMigration({ ...input, doc: { story: { title: false } } }), { code: 'binding-value' });
  assert.equal(planSlotMigration({ ...input, doc: {} }).ops.length, 1);
  const empty = state([]);
  assert.deepEqual(applySlotMigration(empty, planSlotMigration(empty)).state, empty);
});

test('detaches returned data deeply and leaves the caller free to edit', () => {
  const input = state(), plan = planSlotMigration(input), result = applySlotMigration(input, plan);
  frozen(result);
  assert.throws(() => { plan.ops[0].binding.field = 'detail'; }, TypeError);
  assert.throws(() => { result.state.doc.story.title = 'Changed'; }, TypeError);
  input.doc.story.title = 'Changed';
  input.section.blocks[0].binding.field = 'detail';
  assert.equal(result.state.doc.story.title, 'Live lead');
});
