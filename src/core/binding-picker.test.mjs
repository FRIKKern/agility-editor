import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBindingOp } from '../ops/binding.js';
import { planBindingPicker, reduceBindingPicker } from './binding-picker.js';

/** @import { BindingBlock as Block, DocValues, FieldSchema as Field } from '../model/binding.js' */
/** @import { BindingState } from '../ops/binding.js' */
/** @typedef {Parameters<typeof planBindingPicker>[1]} Cursor */

/** @param {string} name @param {Field['type']} [type] @param {string} [title] @returns {Field} */
const field = (name, type = 'string', title = name) => ({ name, type, title });

/** @param {Partial<Block>} [block] @param {Field[]} [fields] @param {DocValues} [doc] @returns {BindingState} */
function fixture(block = {}, fields = [], doc = {}) {
  return {
    section: {
      blocks: [{ id: 'target', type: 'heading', heading: 'Local heading', ...block }, { id: 'other', type: 'image' }],
    },
    schema: { type: 'page', fields },
    doc,
  };
}

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** @param {BindingState} state @param {string} [id] */
const open = (state, id = 'target') => reduceBindingPicker(state, null, { type: 'open', id });
/** @param {BindingState} state @param {Cursor} view @param {string} name */
const choose = (state, view, name) =>
  reduceBindingPicker(state, view, { type: 'select', selection: { kind: 'field', name } });
/** @param {BindingState} state @param {Cursor} view @param {'new' | 'detach'} kind */
const select = (state, view, kind) => reduceBindingPicker(state, view, { type: 'select', selection: { kind } });
/** @param {NonNullable<ReturnType<typeof open>>} view */
const names = (view) => view.candidates.flatMap((entry) => entry.kind === 'field' ? [entry.field.name] : []);

test('ranks by label, meaning, type and path', () => {
  const fields = [
    field('z_misc'), field('hero.heading', 'text'), field('masthead', 'text', 'Hero Title'),
    field('decorativeTitle', 'image'), field('article.title'), field('a_misc'), field('body', 'portableDoc'),
    field('hero.title'), field('hero.__proto__.heading'),
  ];
  const expected = ['hero.title', 'masthead', 'article.title', 'hero.heading', 'a_misc', 'z_misc'];
  for (const entries of [fields, [...fields].reverse()]) {
    const state = freeze(fixture({ label: 'Hero Title' }, entries));
    const view = open(state);
    assert.deepEqual(names(view), expected);
    assert.deepEqual(view.candidates.at(-1), {
      kind: 'new', label: '+ New field', field: field('hero_title', 'string', 'Hero Title'),
    });
  }
});

test('filters by block contract and supports legacy modes', () => {
  /** @type {Field['type'][]} */
  const prose = ['text', 'portableDoc', 'string'];
  /** @type {[Partial<Block>, Field['type'][], string?][]} */
  const cases = [
    [{ type: 'heading' }, ['string', 'text'], 'text'],
    [{ type: 'paragraph' }, prose, 'text'],
    [{ type: 'paragraph', text: 'Old', content: { blocks: [] } }, ['portableDoc', 'text', 'string'], 'rich'],
    [{ type: 'text' }, prose, 'text'],
    [{ type: 'rich-text' }, ['portableDoc'], 'rich'],
    [{ type: 'quote' }, prose, 'text'],
    [{ type: 'callout' }, prose, 'text'],
    [{ type: 'figure' }, ['image'], 'media'],
    [{ type: 'image' }, ['image'], 'media'],
    [{ type: 'action' }, ['url'], 'link'],
    [{ type: 'link' }, ['url'], 'link'],
    [{ type: 'button' }, ['url'], 'link'],
    [{ type: 'toggle' }, ['boolean'], 'value'],
    [{ type: 'counter' }, ['number'], 'value'],
    [{ type: 'cards' }, []],
    [{ type: 'constructor' }, []],
  ];
  /** @type {Field['type'][]} */
  const types = ['string', 'text', 'portableDoc', 'image', 'url', 'boolean', 'number'];
  for (const [block, expected, mode] of cases) {
    const view = open(fixture(block, types.map((type) => field(type, type))));
    const first = view.candidates[0];
    assert.deepEqual(names(view), expected, block.type);
    assert.equal(first?.kind === 'field' ? first.mode : undefined, mode);
    assert.equal(view.candidates.find(({ kind }) => kind === 'new')?.field.type, expected[0]);
  }
});

test('suggests safe, available slugs', () => {
  const fields = [field('resume_title.part'), field('resume_title_2', 'image')];
  const doc = Object.defineProperty({}, 'resume_title_3', { get() { assert.fail('read a claimed slug'); } });
  const view = open(fixture({ label: 'RésuméTitle!' }, fields, doc));
  assert.equal(view.candidates.at(-1).field.name, 'resume_title_4');
  for (const [label, name] of [['42 Things', 'field_42_things'], ['Constructor', 'title'], ['…', 'title']]) {
    const view = open(fixture({ label }));
    assert.equal(view.candidates.at(-1).field.name, name);
  }
  assert.deepEqual(names(open(fixture({}, [field('title', 'image'), field('title')]))), []);
});

test('new-field preview keeps local content and refreshes the suggested slug', () => {
  const state = freeze(fixture({ type: 'action', href: '/local', binding: { field: 'old' } }, [field('old', 'url')]));
  const view = select(state, open(state), 'new');
  assert.equal(view.preview.value, '/local');
  assert.equal(view.preview.block.binding, undefined);
  assert.equal(planBindingPicker(state, view), null);
  const next = { ...state, doc: { link: 'Claimed' } };
  assert.equal(reduceBindingPicker(next, view).candidates.at(-1).field.name, 'link_2');
});

test('refresh reads nested live values, empty text and fallback', () => {
  const fields = [field('title'), field('story.subtitle', 'text')];
  const state = freeze(fixture({ binding: { field: 'title', fallback: 'Old fallback' } },
    fields, { story: { subtitle: 'First' } }));
  const initial = open(state);
  assert.deepEqual([initial.preview.source, initial.preview.value], ['fallback', 'Old fallback']);
  const view = choose(state, initial, 'story.subtitle');
  assert.deepEqual([view.preview.source, view.preview.block.heading], ['field', 'First']);
  const cases = [['', 'field', ''], ['Next', 'field', 'Next'], [null, 'local', 'Local heading']];
  for (const [value, source, heading] of cases) {
    const fresh = reduceBindingPicker({ ...state, doc: { story: { subtitle: value } } }, view);
    assert.deepEqual([fresh.preview.source, fresh.preview.value], [source, heading]);
    assert.equal(fresh.preview.block.heading, heading);
  }
  assert.equal(view.preview.block.heading, 'First');
});

test('reads own data properties and checks field types', () => {
  const fields = [field('story.title')];
  const doc = Object.defineProperty({}, 'title', { get() { assert.fail('read a field accessor'); } });
  const state = fixture({}, fields, { story: doc });
  const view = choose(state, open(state), 'story.title');
  assert.equal(view.preview.source, 'local');
  const inherited = { ...state, doc: { story: Object.create({ title: 'Inherited' }) } };
  assert.equal(reduceBindingPicker(inherited, view).preview.value, 'Local heading');
  const invalid = { ...state, doc: { story: { title: false } } };
  assert.equal(reduceBindingPicker(invalid, view).preview.issue, 'binding-value');
  assert.equal(planBindingPicker(invalid, view), null);
  assert.ok(planBindingPicker({ ...state, doc: { story: { title: 'Valid' } } }, view));
});

test('projects rich, media, link and scalar slots without sharing field data', () => {
  const body = { blocks: [{ type: 'text', text: 'Live body' }] };
  const photo = { src: '/photo.png', alt: 'Mountain' };
  /** @type {[Partial<Block>, Field['type'], unknown, Record<string, unknown>][]} */
  const cases = [
    [{ type: 'quote', text: 'Local' }, 'portableDoc', body, { content: body }],
    [{ type: 'figure', src: '/old.png', caption: 'Local' }, 'image', photo, { ...photo, caption: 'Local' }],
    [{ type: 'action', href: '/old' }, 'url', '/next', { href: '/next' }],
    [{ type: 'toggle' }, 'boolean', false, { content: false }],
    [{ type: 'counter' }, 'number', 0, { content: 0 }],
  ];
  for (const [block, type, value, slots] of cases) {
    const state = freeze(fixture(block, [field('item', type)], { item: value }));
    const { preview } = choose(state, open(state), 'item');
    for (const [key, expected] of Object.entries(slots)) assert.deepEqual(preview.block[key], expected);
    assert.deepEqual(preview.value, value);
    if (type === 'portableDoc') assert.equal(Object.hasOwn(preview.block, 'text'), false);
    if (typeof value === 'object') {
      assert.notStrictEqual(preview.value, value);
      assert.notStrictEqual(preview.block.content, value);
    }
  }
});

/** @param {BindingState} state @param {Parameters<typeof applyBindingOp>[1][]} ops */
const apply = (state, ops) => ops.reduce((next, op) => applyBindingOp(next, op).state, state);

test('bind and rebind undo preserve the original block and current doc', () => {
  const fields = [field('old'), field('next', 'text')];
  const doc = { old: 'Old', next: 'Next' };
  for (const binding of [undefined, /** @type {const} */ ({ field: 'old', mode: 'text', fallback: 'Previous' })]) {
    const state = freeze(fixture(binding ? { binding } : {}, fields, doc));
    const view = choose(state, open(state), 'next');
    const plan = planBindingPicker(state, view);
    assert.deepEqual(plan.forward, [{ op: 'bind-field', id: 'target', field: 'next', mode: 'text' }]);
    const bound = apply(state, plan.forward);
    assert.equal(bound.section.blocks[1], state.section.blocks[1]);
    assert.deepEqual(open(bound).preview, view.preview);
    assert.equal(planBindingPicker(bound, choose(bound, open(bound), 'next')), null);
    const docEdit = { ...doc, next: 'Later' };
    assert.deepEqual(apply({ ...bound, doc: docEdit }, plan.undo), { ...state, doc: docEdit });
  }
});

test('detach snapshots the latest value of an inferred legacy binding', () => {
  const state = freeze(fixture({ type: 'action', href: '/local', binding: { field: 'link', fallback: '/fallback' } },
    [field('link', 'url')]));
  const initial = open(state);
  assert.equal(initial.preview.block.href, '/fallback');
  const pending = select(state, initial, 'detach');
  const latest = { ...state, doc: { link: '/latest' } };
  const refreshed = reduceBindingPicker(latest, pending);
  assert.equal(refreshed.preview.block.href, '/latest');
  const { forward, undo } = planBindingPicker(latest, pending);
  const detached = apply(latest, forward);
  assert.deepEqual(detached.section.blocks[0], refreshed.preview.block);
  const edited = { ...detached, doc: { link: '/later' } };
  assert.equal(open(edited).preview.value, '/latest');
  const restored = apply(edited, undo);
  assert.deepEqual(restored, { ...latest, doc: edited.doc });
  assert.equal(open(restored).preview.value, '/later');
});

test('detaches a missing field at its fallback', () => {
  const state = fixture({ binding: { field: 'gone', mode: 'text', fallback: '' } });
  const view = select(state, open(state), 'detach');
  const { forward, undo } = planBindingPicker(state, view);
  assert.deepEqual(forward, [{ op: 'unbind-field', id: 'target' }]);
  const detached = apply(state, forward);
  assert.equal(detached.section.blocks[0].heading, '');
  assert.deepEqual(apply(detached, undo), state);
  assert.equal(planBindingPicker(detached, view), null);
});

test('clears stale choices and resets for a new target', () => {
  const state = fixture({}, [field('title')], { title: 'Live' });
  const view = choose(state, open(state), 'title');
  for (const fields of [[], [field('title', 'image')]]) {
    const next = { ...state, schema: { ...state.schema, fields } };
    assert.equal(reduceBindingPicker(next, view).selection, null);
    assert.equal(planBindingPicker(next, view), null);
  }
  assert.equal(reduceBindingPicker(state, view, { type: 'select', selection: null }).selection, null);
  const other = reduceBindingPicker(state, view, { type: 'open', id: 'other' });
  assert.deepEqual([other.id, other.selection], ['other', null]);
  assert.equal(reduceBindingPicker(state, view, { type: 'close' }), null);
  assert.equal(reduceBindingPicker({ ...state, section: { blocks: [] } }, view), null);
});
