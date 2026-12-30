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
