import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldPath, resolveBlockValue, validateBindings } from '../model/binding.js';
import { applyBindingOp } from '../ops/binding.js';
import { suggestFieldBindings, suggestFieldPromotions } from './field-suggest.js';

/** @import { BindingBlock as Block, DocValues, FieldSchema as Field } from '../model/binding.js' */
/** @import { State } from './field-suggest.js' */

/** @param {string} name @param {Field['type']} [type] @param {string} [title] @returns {Field} */
const field = (name, type = 'string', title = name) => ({ name, type, title });
/** @param {string} id @param {string} text @param {string} [type] @returns {Block} */
const block = (id, text, type = 'paragraph') => ({ id, type, text });
/** @param {Block[]} blocks @param {Field[]} [fields] @param {DocValues} [doc] @returns {State} */
const stateOf = (blocks, fields = [], doc = {}) => ({ section: { blocks }, schema: { type: 'page', fields }, doc });

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** @param {State} state @param {string} [id] */
const names = (state, id = 'target') =>
  suggestFieldBindings(state, id).filter(({ kind }) => kind === 'field').map(({ field }) => field.name);

test('ranks exact labels, distinct label tokens and local copy across paths and titles', () => {
  const target = { ...block('target', 'Explore the schedule', 'heading'), label: ' Résumé Story ' };
  const fields = [
    field('a_other'), field('b_timing', 'text', 'Explore Schedule'), field('c_heading', 'text', 'Heading'),
    field('a_extra'), field('aa_text', 'text'),
    field('d_story', 'string', 'Story Story'), field('e_partial', 'text', 'Story résumé page'),
    field('page.resumeStory', 'text'), field('z_exact', 'text', 'Resume Story'),
    field('page.resumeStoryExtra', 'image'),
  ];
  const expected = ['page.resumeStory', 'z_exact', 'e_partial', 'd_story', 'b_timing', 'c_heading',
    'a_extra', 'a_other', 'aa_text'];
  for (const entries of [fields, [...fields].reverse()]) {
    const state = freeze(stateOf([target], entries));
    assert.deepEqual(names(state), expected);
    assert.deepEqual(suggestFieldBindings(state, 'target').at(-1), {
      kind: 'new', label: '+ New field', field: field('resume_story', 'string', 'Résumé Story'), mode: 'text',
    });
  }
});

test('filters incompatible types using modern and legacy slots, even for blank blocks', () => {
  /** @type {Field['type'][]} */
  const types = ['string', 'text', 'portableDoc', 'image', 'url', 'boolean', 'number'];
  const fields = types.map((type) => field(type, type, 'Item'));
  /** @type {[string, Field['type'][], string][]} */
  const cases = [
    ['heading', ['string', 'text'], 'text'],
    ['paragraph', ['text', 'portableDoc', 'string'], 'text'],
    ['text', ['text', 'portableDoc', 'string'], 'text'],
    ['quote', ['text', 'portableDoc', 'string'], 'text'],
    ['callout', ['text', 'portableDoc', 'string'], 'text'],
    ['rich-text', ['portableDoc'], 'rich'],
    ['figure', ['image'], 'media'],
    ['image', ['image'], 'media'],
    ['action', ['url'], 'link'],
    ['link', ['url'], 'link'],
    ['button', ['url'], 'link'],
    ['toggle', ['boolean'], 'value'],
    ['counter', ['number'], 'value'],
  ];
  for (const [type, expected, mode] of cases) {
    const state = stateOf([{ id: 'target', type }], fields);
    const suggestions = suggestFieldBindings(state, 'target');
    assert.deepEqual(names(state), expected, type);
    assert.deepEqual([suggestions.at(-1).field.type, suggestions.at(-1).mode], [expected[0], mode], type);
  }
});

test('prefers structured content for prose with a rich local value', () => {
  const body = { ...block('target', 'Earlier text'), content: { blocks: [{ type: 'text', text: 'Details' }] } };
  const state = stateOf([body], [field('a_plain', 'text'), field('z_article', 'portableDoc')]);
  assert.deepEqual(names(state), ['z_article', 'a_plain']);
  assert.deepEqual(suggestFieldBindings(state, 'target').at(-1), {
    kind: 'new', label: '+ New field', field: field('body', 'portableDoc', 'Body'), mode: 'rich',
  });
});

test('only reads own field values and excludes incompatible stored data', () => {
  const details = Object.assign(Object.create({ inherited: false }), { wrong: true, empty: '', absent: null });
  Object.defineProperty(details, 'computed', { get() { assert.fail('field accessor was read'); } });
  const fields = ['wrong', 'empty', 'absent', 'computed', 'inherited', 'missing'].map((key) => field(`details.${key}`));
  const state = stateOf([block('target', '', 'heading')], fields, { details });
  assert.deepEqual(names(state), ['details.absent', 'details.computed', 'details.empty', 'details.inherited',
    'details.missing']);
});

test('keeps zero and false as valid live values and refuses their wrong types', () => {
  /** @type {[string, Field['type'], number | boolean][]} */
  const cases = [['counter', 'number', 0], ['toggle', 'boolean', false]];
  for (const [type, fieldType, value] of cases) {
    const state = stateOf([{ id: 'target', type }], [field('valid', fieldType), field('invalid', fieldType)],
      { valid: value, invalid: String(value) });
    assert.deepEqual(names(state), ['valid']);
  }
});

test('excludes unsafe field paths and respects the first declaration of a duplicate path', () => {
  const fields = [
    field('broken..path'), field('data.__proto__.title'), field('constructor'),
    field('duplicate', 'image'), field('duplicate'), field('story.title'), field('story.title', 'text'),
  ];
  const suggestions = suggestFieldBindings(stateOf([block('target', '', 'heading')], fields), 'target');
  assert.deepEqual(suggestions.filter(({ kind }) => kind === 'field'), [
    { kind: 'field', field: field('story.title'), mode: 'text' },
  ]);
});

test('avoids value, nested schema, alias and dangling binding names in new proposals', () => {
  const target = { ...block('target', '', 'heading'), label: 'PressTitle' };
  const peer = { ...block('peer', ''), binding: { field: 'press_title_4.leaf' } };
  const fields = [field('press_title.leaf'), { ...field('other'), key: 'press_title_3.leaf' }];
  const doc = Object.defineProperty({}, 'press_title_2', { get() { assert.fail('claimed value was read'); } });
  const state = freeze({ ...stateOf([target, peer], fields), doc });
  assert.equal(suggestFieldBindings(state, 'target').at(-1).field.name, 'press_title_5');
});

test('produces a safe stable new field when labels are missing or unsuitable as keys', () => {
  for (const [label, expected] of [['', 'title'], ['…', 'title'], ['Constructor', 'title'],
    ['42 Stops', 'field_42_stops']]) {
    const state = stateOf([{ ...block('target', '', 'heading'), label }]);
    const [suggestion] = suggestFieldBindings(state, 'target');
    assert.equal(suggestion.kind, 'new');
    assert.equal(suggestion.field.name, expected);
    assert.deepEqual(fieldPath(expected), [expected]);
  }
});

test('returns no suggestions for absent, bound, ambiguous, unsupported or read-only targets', () => {
  const target = block('target', 'Local');
  const states = [
    stateOf([]), stateOf([{ ...target, binding: { field: 'missing', fallback: 'Local' } }]),
    stateOf([target, { ...target }]), stateOf([{ ...target, type: 'cards' }]),
    stateOf([{ ...target, type: 'constructor' }]), stateOf([{ ...target, readOnly: true }]),
    stateOf([{ ...target, locked: true }]), { ...stateOf([target]), readOnly: true },
    { ...stateOf([target]), section: { blocks: [target], readOnly: true } },
  ];
  for (const state of states) assert.deepEqual(suggestFieldBindings(state, 'target'), []);
});

test('returns detached schema data and a usable binding mode', () => {
  const schemaField = { ...field('story.cta', 'url'), constraints: { maxLength: 50 } };
  const target = { id: 'target', type: 'action', href: '/local' };
  const state = freeze(stateOf([target], [schemaField], { story: { cta: '/tickets' } }));
  const [row] = suggestFieldBindings(state, target.id);
  assert.deepEqual(row.field, schemaField);
  assert.notEqual(row.field, schemaField);
  const next = applyBindingOp(state, { op: 'bind-field', id: target.id, field: row.field.name, mode: row.mode }).state;
  assert.equal(resolveBlockValue(next.section.blocks[0], next.doc), '/tickets');
});

test('promotes exact copy across distinct compatible slots without editing the input', () => {
  const value = '  Réservez maintenant!\n';
  const states = [
    { id: 'z', type: 'heading', heading: value, text: 'Earlier heading' },
    { id: 'a', type: 'paragraph', content: value },
    { id: 'm', type: 'callout', text: value, title: 'Booking' },
    { id: 'q', type: 'quote', content: value, attribution: 'Guest' },
  ];
  const state = freeze(stateOf(states));
  const previous = structuredClone(state);
  const [suggestion] = suggestFieldPromotions(state);
  assert.deepEqual(suggestFieldPromotions(state), [{
    blockIds: ['a', 'm', 'q', 'z'], field: field('reservez_maintenant', 'text', 'Réservez maintenant!'),
    mode: 'text', initialValue: value,
  }]);
  assert.deepEqual(state, previous);
  let next = applyBindingOp(state, { op: 'add-doc-field', field: suggestion.field, initialValue: value }).state;
  for (const id of suggestion.blockIds) {
    next = applyBindingOp(next, { op: 'bind-field', id, field: suggestion.field.name, mode: suggestion.mode }).state;
  }
  assert.deepEqual(next.section.blocks.map((entry) => resolveBlockValue(entry, next.doc)), Array(4).fill(value));
  assert.deepEqual(validateBindings(next.section, next.doc, next.schema), []);
});

test('orders repeats by reuse then copy, allocating distinct names for matching slugs', () => {
  const blocks = [
    block('b', 'Join today?'), block('a', 'Join today?'), block('c', 'Join today?'),
    block('e', 'Join today!'), block('d', 'Join today!'),
    block('g', 'A separate note'), block('f', 'A separate note'), block('h', 'Single item'),
  ];
  const state = stateOf(blocks, [field('join_today.leaf')], { join_today_2: 'Occupied' });
  const promotions = suggestFieldPromotions(state);
  assert.deepEqual(promotions.map(({ blockIds, field }) => [blockIds, field.name]), [
    [['a', 'b', 'c'], 'join_today_3'], [['f', 'g'], 'a_separate_note'], [['d', 'e'], 'join_today_4'],
  ]);
  assert.deepEqual(suggestFieldPromotions({ ...state, section: { blocks: blocks.toReversed() } }), promotions);
});

test('ignores metadata, blank strings, near matches and ineligible repeat participants', () => {
  const copy = 'Get tickets';
  const state = stateOf([
    block('valid', copy),
    { id: 'peer', type: 'heading', heading: copy },
    { ...block('bound', copy), binding: { field: 'gone', fallback: copy } },
    { ...block('locked', copy), locked: true },
    { ...block('read_only', copy), readOnly: true },
    { ...block('rich_shim', copy), content: { blocks: [] } },
    { id: 'rich', type: 'rich-text', content: copy },
    { id: 'figure', type: 'figure', caption: copy },
    { id: 'action', type: 'action', label: copy },
    { id: 'card', type: 'cards', content: copy },
    { id: 'override', type: 'heading', heading: 'Different', text: copy },
    block('duplicate', copy), block('duplicate', 'Other'),
    block('case', copy.toLowerCase()), block('padded', ` ${copy}`),
    block('blank1', ' \n'), block('blank2', ' \n'),
  ]);
  assert.deepEqual(suggestFieldPromotions(state).map(({ blockIds }) => blockIds), [['peer', 'valid']]);
  assert.deepEqual(suggestFieldPromotions({ ...state, readOnly: true }), []);
  assert.deepEqual(suggestFieldPromotions(stateOf([state.section.blocks[0]])), []);
  assert.deepEqual(suggestFieldPromotions(stateOf([])), []);
});

test('can suggest a shared field key for exact copy outside the key alphabet', () => {
  const state = stateOf([block('a', 'ご予約'), block('b', 'ご予約')], [field('shared_copy')]);
  assert.deepEqual(suggestFieldPromotions(state), [{
    blockIds: ['a', 'b'], field: field('shared_copy_2', 'text', 'ご予約'), mode: 'text', initialValue: 'ご予約',
  }]);
});
