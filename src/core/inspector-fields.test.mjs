import assert from 'node:assert/strict';
import test from 'node:test';
import { applyInspectorFieldAction, buildInspectorFieldView, planInlineFieldCreation } from './inspector-fields.js';

/** @import {BindingBlock as Block, FieldSchema as Field} from '../model/binding.js' */
/** @import {BindingState} from '../ops/binding.js' */

/** @param {Partial<Block>} [block] @returns {BindingState} */
function fixture(block = {}) {
  const section = { id: 'page', blocks: [{ id: 'selected', type: 'heading', heading: 'Local title', ...block }] };
  return {
    section,
    schema: { type: 'page', fields: [
      { name: 'hero.title', type: 'string', title: 'Hero title' },
      { name: 'destination', type: 'url', title: 'Destination' },
    ] },
    doc: { hero: { title: 'Live title' }, destination: '/next' },
  };
}

/** @template {{ ok: boolean }} T @param {T} result @returns {Extract<T, {ok: true}>} */
function success(result) {
  assert.equal(result.ok, true);
  return /** @type {Extract<T, {ok: true}>} */ (result);
}

const view = (state, surface = 'web') => buildInspectorFieldView(state, surface, 'selected');
const bind = (state, surface = 'web', field = 'hero.title') =>
  applyInspectorFieldAction(state, surface, 'selected', { op: 'bind-field', field });
const unbind = (state, surface = 'web') =>
  applyInspectorFieldAction(state, surface, 'selected', { op: 'unbind-field' });
const plan = (state, surface = 'web', options = undefined) =>
  planInlineFieldCreation(state, surface, 'selected', options);

test('canonicalizes the surface and exposes compatible fields and inline creation capability', () => {
  const state = fixture();
  for (const surface of ['web', 'email', 'mail', 'tui']) {
    const inspector = view(state, surface);
    const canonical = surface === 'mail' ? 'email' : surface;
    assert.equal(inspector.surface, canonical);
    assert.deepEqual(inspector.candidates, [
      { name: 'hero.title', title: 'Hero title', type: 'string', mode: 'text', readOnly: false },
    ]);
    assert.equal(inspector.binding, null);
    assert.equal(inspector.canBind, true);
    assert.equal(inspector.canUnbind, false);
    assert.equal(inspector.inlineCreation.label, '+ New field');
    assert.equal(inspector.inlineCreation.field.type, 'text');
    assert.equal(inspector.inlineCreation.enabled, canonical !== 'email');
    if (canonical === 'email') assert.equal(plan(state, surface).reason, 'inline-field-unavailable');
  }
  assert.deepEqual(view(state, 'mail'), view(state, 'email'));
  const unknownSurface = { toString() { assert.fail('coerced surface'); } };
  assert.throws(() => buildInspectorFieldView(state, unknownSurface, 'selected'), RangeError);
});

test('binds and detaches on every surface, retaining materialized content and scoped undo', () => {
  for (const surface of ['web', 'email', 'mail', 'tui']) {
    const before = fixture();
    const original = structuredClone(before);
    for (const value of [before.section.blocks[0], before.section.blocks, before.section, before]) Object.freeze(value);
    const bound = success(bind(before, surface));
    assert.deepEqual(view(bound.state, surface).binding, { field: 'hero.title', value: 'Live title' });
    assert.equal(view(bound.state, surface).inlineCreation.reason, surface === 'email' || surface === 'mail'
      ? 'inline-field-unavailable' : 'already-bound');
    assert.deepEqual(success(bound.inverse()).state, before);
    const detached = success(unbind(bound.state, surface));
    assert.equal(detached.state.section.blocks[0].heading, 'Live title');
    assert.equal(view(detached.state, surface).binding, null);
    const newer = { ...detached.state, doc: { ...detached.state.doc, extra: 42 } };
    const restored = success(detached.inverse(newer)).state;
    assert.equal(restored.doc, newer.doc);
    assert.deepEqual(restored.section, bound.state.section);
    assert.deepEqual(before, original);
    assert.equal(bind(before, surface, 'destination').reason, 'binding-field');
  }
});

test('warns about missing values, orphaned paths, incompatible modes and read-only bindings', () => {
  const missing = fixture({ binding: { field: 'hero.title', fallback: 'Fallback' } });
  missing.doc.hero = {};
  assert.deepEqual(view(missing).warnings, ['missing-value']);
  assert.equal(view(missing).binding.value, 'Fallback');
  assert.equal(success(unbind(missing)).state.section.blocks[0].heading, 'Fallback');

  const orphan = fixture({ binding: { field: 'removed', fallback: 'Keep me' } });
  orphan.doc.removed = 'Stale data';
  assert.deepEqual(view(orphan).warnings, ['missing-field']);
  assert.equal(success(unbind(orphan)).state.section.blocks[0].heading, 'Keep me');

  const stale = fixture({ binding: { field: 'hero.title', mode: 'link' } });
  assert.deepEqual(view(stale).warnings, ['stale-binding']);
  stale.section.blocks[0].binding.mode = 'text';
  stale.doc.hero = { title: 5 };
  assert.deepEqual(view(stale).warnings, ['stale-binding']);
  assert.equal(success(unbind(stale)).state.section.blocks[0].heading, 'Local title');

  const locked = fixture({ locked: true, binding: { field: 'hero.title' } });
  assert.deepEqual(view(locked).warnings, ['binding-read-only']);
  assert.equal(view(locked).canUnbind, false);
  assert.equal(unbind(locked).reason, 'read-only');
  assert.equal(plan({ ...missing, readOnly: true }).reason, 'read-only');

  const derived = fixture({ binding: { field: 'hero.title' } });
  Object.defineProperty(derived.schema.fields[0], 'readOnly', { value: true });
  assert.deepEqual(view(derived).warnings, ['binding-read-only']);
  assert.equal(view(derived).canUnbind, true);
});

test('detaching a legacy action fills its link slot and restores the original implicit mode on undo', () => {
  const before = fixture({ type: 'action', href: '/local', binding: { field: 'destination' } });
  const detached = success(unbind(before));
  assert.equal(detached.state.section.blocks[0].href, '/next');
  assert.deepEqual(success(detached.inverse()).state, before);
});

test('infers distinct field types and atomically creates and attaches a collision-free field', () => {
  const rich = { blocks: [{ type: 'text', text: 'Copy' }] };
  const cases = /** @type {[Partial<Block>, Field['type'], unknown][]} */ ([
    [{ type: 'paragraph', content: rich }, 'portableDoc', rich],
    [{ type: 'image', src: '/photo.png', alt: 'Cover' }, 'image', { src: '/photo.png', alt: 'Cover' }],
    [{ type: 'action', href: '/next' }, 'url', '/next'],
    [{ type: 'counter', value: 0 }, 'number', 0],
    [{ type: 'toggle', value: false }, 'boolean', false],
  ]);
  for (const [block, type, initialValue] of cases) {
    const state = fixture(block);
    state.doc.story = 'Reserved';
    const prepared = success(plan(state, 'tui', { label: ' Story ' }));
    assert.equal(view(state).inlineCreation.field.type, type);
    assert.deepEqual(prepared.field, { name: 'story_2', title: 'Story', type });
    assert.deepEqual(prepared.initialValue, initialValue);
    assert.equal(Object.hasOwn(state.doc, 'story_2'), false);
    const applied = success(prepared.apply());
    assert.deepEqual(applied.state.schema.fields.at(-1), prepared.field);
    assert.deepEqual(applied.state.doc.story_2, initialValue);
    assert.deepEqual(applied.state.section.blocks[0].binding, prepared.binding);
    assert.deepEqual(success(applied.inverse()).state, state);
  }
  const state = fixture();
  const fresh = success(applyInspectorFieldAction(state, 'web', 'selected', { op: 'new-field' }));
  assert.equal(fresh.state.doc.local_title, 'Local title');
  assert.deepEqual(success(fresh.inverse()).state, state);
});

test('refuses stale plans, changed undo targets and ambiguous selections without changing state', () => {
  const state = fixture();
  const draft = success(plan(state));
  state.section.blocks[0].heading = 'Edited after planning';
  assert.equal(draft.apply().reason, 'stale');
  const next = success(plan(state));
  const collision = { ...state, doc: { ...state.doc, edited_after_planning: 'Other field' } };
  assert.equal(next.apply(collision).reason, 'field-exists');
  const applied = success(next.apply());
  const edited = { ...applied.state, doc: { ...applied.state.doc, edited_after_planning: 'New' } };
  assert.deepEqual(applied.inverse(edited), { ok: false, reason: 'stale' });
  const bound = success(bind(state));
  const changed = fixture({ heading: 'New text', binding: bound.state.section.blocks[0].binding });
  assert.deepEqual(bound.inverse(changed), { ok: false, reason: 'stale' });
  assert.equal(buildInspectorFieldView(state, 'web', null).blockId, null);
  state.section.blocks.push({ ...state.section.blocks[0] });
  assert.deepEqual(view(state).warnings, ['stale-selection']);
  assert.equal(bind(state).reason, 'stale-selection');
});

test('reads only own data and rejects accessors at the state, array, action, schema and content boundaries', () => {
  const fail = () => assert.fail('input getter ran');
  const state = fixture({ binding: { field: 'hero.title', fallback: 'Safe' } });
  state.doc.hero = Object.defineProperty({}, 'title', { get: fail });
  assert.equal(view(state).binding.value, 'Safe');
  state.doc.hero = Object.create({ get title() { return fail(); } });
  assert.deepEqual(view(state).warnings, ['missing-value']);
  assert.equal(view({ ...state, get section() { return fail(); } }).warnings[0], 'field-state');
  const fields = Object.defineProperty([...state.schema.fields], 0, { get: fail });
  assert.equal(view({ ...state, schema: { ...state.schema, fields } }).warnings[0], 'field-state');
  assert.equal(view({ ...state, schema: { ...state.schema, fields: [{ get name() { return fail(); } }] } })
    .warnings[0], 'field-state');
  assert.equal(applyInspectorFieldAction(state, 'web', 'selected', { get op() { return fail(); } }).reason, 'action');
  assert.equal(plan(fixture(), 'web', { get label() { return fail(); } }).reason, 'field-options');
  const content = { blocks: [{ get text() { return fail(); } }] };
  const rich = fixture({ type: 'paragraph', content });
  assert.equal(plan(rich).reason, 'binding-value');
  rich.section.blocks[0].binding = { field: 'body', mode: 'rich', fallback: 'Safe' };
  rich.schema.fields.push({ name: 'body', type: 'portableDoc', title: 'Body' });
  rich.doc.body = content;
  assert.deepEqual(view(rich).warnings, ['stale-binding']);
  assert.equal(success(unbind(rich)).state.section.blocks[0].content, 'Safe');
});
