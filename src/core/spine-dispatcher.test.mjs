import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchSpineEdit, planSurfaceInvalidation, summarizeDispatchBatch } from './spine-dispatcher.js';

const binding = (field, mode = undefined) => ({ field, mode });
const heading = (id, field = 'story.title') => ({ id, type: 'heading', binding: binding(field) });
const field = (name, type) => ({ name, type, title: name });

function fixture() {
  return {
    rev: 7,
    doc: { story: { title: 'Initial title', body: 'Initial body' }, photo: { src: '/original', alt: 'A view' } },
    schema: { type: 'page', fields: [field('story.title', 'string'), field('story.body', 'text'),
      field('photo', 'image'), field('details.count', 'number'), field('destination', 'url'),
      field('article', 'portableDoc')] },
    surfaces: {
      web: { blocks: [heading('z-title'), heading('a-title'),
        { id: 'copy', type: 'paragraph', slots: { body: { binding: binding('story.body', 'text') } } },
        { id: 'image', type: 'image', binding: binding('photo') },
        { id: 'article', type: 'rich-text', binding: binding('article') }] },
      email: { blocks: [{ id: 'subject', type: 'hero', slots: { title: { binding: binding('story.title') } } },
        { id: 'action', type: 'action', cta: { binding: binding('destination') } }] },
      tui: { blocks: [{ id: 'list', type: 'cards', slots: { items: [heading('terminal-title'),
        { id: 'counter', type: 'badge', slots: { badge: { binding: binding('details.count') } } }] } },
      { id: 'summary', type: 'text', intent: { boundFieldRefs: ['story.title', 'story.body', 'story.title'] } }] },
    },
  };
}

const intent = (changes = {}) => ({ surface: 'web', ifRev: 7, blockId: 'a-title', value: 'Revised', ...changes });
const titleHits = { web: ['a-title', 'z-title'], email: ['subject'], tui: ['summary', 'terminal-title'] };

/** @param {{ ok: boolean, reason?: string, failedIndex?: number }} result */
function refused(result, reason, index = undefined) {
  assert.deepEqual(result, { ok: false, reason, failedIndex: index });
  assert.ok(Object.isFrozen(result));
}
const deny = (state, changes, reason) => refused(dispatchSpineEdit(state, intent(changes)), reason);

/** @param {unknown} value */
function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) assertFrozen(child);
}

test('all Tier-1 surfaces edit the same canonical field', () => {
  for (const via of [intent(), intent({ surface: 'email', blockId: 'subject', slot: 'title' }),
    intent({ surface: 'mail', blockId: 'subject', slot: 'title' }),
    intent({ surface: 'tui', blockId: 'terminal-title' })]) {
    const state = fixture();
    if (via.surface === 'mail') {
      state.surfaces['mail'] = state.surfaces.email;
      delete state.surfaces.email;
    }
    const input = structuredClone(state);
    const result = dispatchSpineEdit(state, via);
    assert.equal(result.ok, true);
    assert.equal(result.surface, via.surface === 'mail' ? 'email' : via.surface);
    assert.equal(result.field, 'story.title');
    assert.equal(result.rev, 8);
    assert.deepEqual(result.state.doc, { ...input.doc, story: { ...input.doc.story, title: 'Revised' } });
    assert.deepEqual(result.state.surfaces, fixture().surfaces);
    assert.deepEqual(result.invalidated, titleHits);
    assert.deepEqual(state, input);
    assertFrozen(result);
  }
});

test('named slots edit their own fields, including absent values', () => {
  const tui = dispatchSpineEdit(fixture(), intent({ surface: 'tui', blockId: 'counter', slot: 'badge', value: 0 }));
  assert.equal(tui.ok, true);
  assert.deepEqual(tui.state.doc.details, { count: 0 });
  assert.deepEqual(tui.invalidated, { web: [], email: [], tui: ['counter'] });
  const email = dispatchSpineEdit(fixture(), intent({ surface: 'email', blockId: 'action', slot: 'cta',
    field: 'destination', value: '/next' }));
  assert.equal(email.ok, true);
  assert.equal(email.state.doc.destination, '/next');
  assert.deepEqual(email.invalidated, { web: [], email: ['action'], tui: [] });
});

test('revisions reject conflicts, fractions and overflow', () => {
  const state = fixture();
  for (const ifRev of [6, 8]) deny(state, { ifRev }, 'revision-conflict');
  for (const ifRev of [undefined, null, 7.2, -1, '7', Number.MAX_SAFE_INTEGER + 1])
    deny(state, { ifRev }, 'revision');
  deny(state, { ifRev: Infinity }, 'invalid-data');
  state.rev = Number.MAX_SAFE_INTEGER;
  deny(state, { ifRev: state.rev }, 'revision');
  state.rev = 1.5;
  refused(planSurfaceInvalidation(state, []), 'revision');
});

test('projection loopback is refused at every origin', () => {
  const state = fixture();
  deny(state, { source: 'projection' }, 'projection-loopback');
  deny(state, { readOnly: true }, 'projection-loopback');
  state.surfaces.email['source'] = 'projection';
  deny(state, { surface: 'mail', source: 'authored', blockId: 'subject', slot: 'title' }, 'projection-loopback');
  state.surfaces.tui.blocks[0]['readOnly'] = true;
  deny(state, { surface: 'tui', blockId: 'terminal-title' }, 'projection-loopback');
  state.surfaces.web.blocks[2].slots.body['readOnly'] = true;
  deny(state, { blockId: 'copy', slot: 'body' }, 'projection-loopback');
  const plan = planSurfaceInvalidation(state, ['story.title']);
  assert.ok(plan.ok);
  assert.deepEqual(plan.invalidated, titleHits);
});

test('bindings reject structural slots, dangling paths and mismatches', () => {
  const state = fixture();
  for (const slot of ['items', 'blocks', 'missing', '__proto__', 3])
    deny(state, { surface: 'tui', blockId: 'list', slot }, 'slot');
  deny(state, { blockId: 'missing' }, 'element');
  deny(state, { blockId: 'copy' }, 'binding');
  deny(state, { field: 'photo' }, 'binding-field');
  deny(state, { value: 4 }, 'binding-value');
  const block = state.surfaces.web.blocks[0];
  const cases = /** @type {const} */ ([[binding('story.missing'), 'binding-field'],
    [binding('photo'), 'binding-type'], [binding('story.title', 'link'), 'binding-type'],
    [binding('__proto__.title'), 'binding-path']]);
  for (const [attachment, reason] of cases) {
    block.binding = attachment;
    deny(state, { blockId: block.id }, reason);
  }
  state.surfaces.email.blocks[0].slots.title.binding = binding('details.count');
  deny(state, { surface: 'email', blockId: 'subject', slot: 'title', value: 5 }, 'binding-type');
  Object.assign(state.doc.story, { title: 1 });
  deny(state, {}, 'binding-value');
  state.schema.fields.push(field('story', 'text'));
  deny(state, {}, 'field-schema');
});

test('invalidation sorts, deduplicates and filters by surface alias', () => {
  const state = fixture();
  const changes = ['story.body', 'story.title', 'story.body'];
  const all = planSurfaceInvalidation(state, changes);
  assert.equal(all.ok, true);
  assert.deepEqual(all.invalidated, { ...titleHits, web: ['a-title', 'copy', 'z-title'] });
  const filtered = planSurfaceInvalidation(state, changes.reverse(), { surfaces: ['mail', 'email'] });
  assert.ok(filtered.ok);
  assert.deepEqual(filtered.invalidated, { web: [], email: ['subject'], tui: [] });
  refused(planSurfaceInvalidation(state, ['missing']), 'binding-field');
  assertFrozen(all);
});

test('a batch fences in order and rolls back at the first refusal', () => {
  const state = fixture(), before = structuredClone(state);
  const commands = [intent(), intent({ ifRev: 8, value: 'Final' }),
    intent({ ifRev: 9, blockId: 'copy', slot: 'body', value: 'Updated body' })];
  const result = summarizeDispatchBatch(state, commands);
  assert.equal(result.ok, true);
  assert.equal(result.rev, 10);
  assert.deepEqual(result.state.doc.story, { title: 'Final', body: 'Updated body' });
  assert.deepEqual(result.fields, ['story.body', 'story.title']);
  assert.deepEqual(result.invalidated, { ...titleHits, web: ['a-title', 'copy', 'z-title'] });
  assertFrozen(result);
  refused(summarizeDispatchBatch(state, [commands[0], intent(), throwingSlot({}, 'surface')]), 'revision-conflict', 1);
  refused(summarizeDispatchBatch(state, [commands[0], { ...commands[1], value: false }, commands[2]]),
    'binding-value', 1);
  assert.deepEqual(state, before);
});

function throwingSlot(object, key) {
  return Object.defineProperty(object, key, { enumerable: true, get() { throw new Error('Getter ran'); } });
}

test('accessors on records and list entries are refused without reads', () => {
  refused(dispatchSpineEdit(fixture(), throwingSlot(intent(), 'value')), 'invalid-data');
  refused(dispatchSpineEdit(throwingSlot(fixture(), 'rev'), intent()), 'invalid-data');
  const state = fixture();
  throwingSlot(state.surfaces.web.blocks[0].binding, 'mode');
  refused(dispatchSpineEdit(state, intent()), 'invalid-data');
  refused(planSurfaceInvalidation(fixture(), throwingSlot(['story.title'], '0')), 'invalid-data');
  refused(summarizeDispatchBatch(fixture(), throwingSlot([intent(), intent()], '1')), 'invalid-data', 1);
  refused(dispatchSpineEdit(fixture(), intent({ blockId: 'image', value: throwingSlot({}, 'src') })), 'invalid-data');
  refused(planSurfaceInvalidation(fixture(), [], throwingSlot({}, 'surfaces')), 'invalid-data');
});

test('custom prototypes are refused and null prototypes work', () => {
  refused(dispatchSpineEdit(Object.create(fixture()), intent()), 'invalid-data');
  refused(dispatchSpineEdit(fixture(), Object.create(intent())), 'invalid-data');
  deny(fixture(), { blockId: 'image', value: Object.create({ src: '/inherited' }) }, 'invalid-data');
  const state = fixture();
  state.surfaces.web.blocks[1].binding = Object.assign(Object.create(null), { field: 'story.title' });
  const result = dispatchSpineEdit(state, Object.assign(Object.create(null), intent()));
  assert.equal(result.ok, true);
});

test('list validation rejects holes, subclasses and extra properties', () => {
  class CustomList extends Array {}
  const holes = new Array(1_000_000);
  holes[999_999] = intent();
  const invalid = [holes, new CustomList(), Object.setPrototypeOf([], null), Object.assign(new Array(1), { x: 1 })];
  for (const list of invalid) {
    refused(summarizeDispatchBatch(fixture(), list), 'invalid-data');
    refused(planSurfaceInvalidation(fixture(), list), 'invalid-data');
    refused(planSurfaceInvalidation(fixture(), [], { surfaces: list }), 'invalid-data');
    deny(fixture(), { blockId: 'article', value: { blocks: list } }, 'invalid-data');
    const state = fixture();
    state.surfaces.web.blocks = list;
    deny(state, {}, 'invalid-data');
  }
});

test('invalid input types, surfaces and cyclic data are refused', () => {
  for (const value of [null, false, [], 3, 'text', () => {}, new Map()]) {
    refused(dispatchSpineEdit(value, intent()), 'invalid-data');
    refused(dispatchSpineEdit(fixture(), value), 'invalid-data');
  }
  deny(fixture(), { surface: 'pdf' }, 'surface');
  deny(fixture(), { source: 'unknown' }, 'source');
  refused(summarizeDispatchBatch(fixture(), 'text'), 'invalid-data');
  const cycle = { blocks: [] };
  cycle.blocks.push(cycle);
  deny(fixture(), { blockId: 'article', value: cycle }, 'invalid-data');
});

test('snapshots detach and deeply freeze all returned data', () => {
  const state = fixture(), value = { blocks: [{ id: 'entry', type: 'paragraph', text: 'First' }] };
  const result = dispatchSpineEdit(state, intent({ blockId: 'article', value }));
  assert.equal(result.ok, true);
  assertFrozen(result);
  value.blocks[0].text = 'Changed';
  state.doc.story.title = 'Changed';
  assert.deepEqual(result.state.doc.article, { blocks: [{ id: 'entry', type: 'paragraph', text: 'First' }] });
  assert.deepEqual(result.state.doc.story, { title: 'Initial title', body: 'Initial body' });
  assert.throws(() => result.invalidated.web.push('extra'), TypeError);
  assert.throws(() => { result.state.doc.article['blocks'][0].text = 'Changed'; }, TypeError);
});
