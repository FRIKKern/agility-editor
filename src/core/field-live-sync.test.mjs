import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyBoundFieldEdit, createFieldLiveHistory, fanOutFieldValue, resolveBoundValues,
} from './field-live-sync.js';

/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/types.js').Section & { blocks: BindingBlock[] }} Section */
/** @typedef {import('../ops/binding.js').BindingState<Section>} State */

/** @returns {State} */
function fixture() {
  return {
    doc: { hero: { title: 'Published title', note: 'Keep this' }, action: '/before' },
    schema: { type: 'page', fields: [
      { name: 'hero.title', type: 'string', title: 'Title', required: true },
      { name: 'action', type: 'url', title: 'Action' },
      { name: 'summary', type: 'text', title: 'Summary' },
    ] },
    section: {
      type: 'section', id: 'hero',
      blocks: [
        { id: 'heading', type: 'heading', heading: 'Old heading', level: 1, binding: { field: 'hero.title' } },
        { id: 'body', type: 'text', text: 'Old body', binding: { field: 'hero.title', mode: 'text' } },
        { id: 'action', type: 'action', href: '/old', label: 'Read more', binding: { field: 'action' } },
        { id: 'summary', type: 'paragraph', text: 'Local', binding: { field: 'summary', fallback: 'Fallback' } },
        { id: 'local', type: 'heading', heading: 'Standalone' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
        frames: {
          wide: { cols: 24, ref: true, places: { heading: { area: [1, 1, 2, 18] } } },
          compact: { cols: 8, pin: { by: 'owner', reason: 'Phone layout' }, places: { body: { area: [2, 1, 4, 9] } } },
        },
      },
    },
  };
}

/** @param {State} state @param {string} frame */
function placedValues(state, frame) {
  const { places } = state.section.layout.frames[frame];
  return state.section.blocks.filter(({ id }) => Object.hasOwn(places, id)).map(({ id, content }) => [id, content]);
}

test('an edit from either frame fans out in reading order across frames and records one step', () => {
  const state = fixture();
  const original = structuredClone(state);
  const history = createFieldLiveHistory();
  const compact = applyBoundFieldEdit(state, { id: 'body', value: 'New title' }, history, { actor: 'editor' });
  assert.deepEqual(compact.state.doc.hero, { title: 'New title', note: 'Keep this' });
  assert.equal(compact.state.doc.action, state.doc.action);
  assert.deepEqual(placedValues(compact.state, 'wide'), [['heading', 'New title']]);
  assert.deepEqual(placedValues(compact.state, 'compact'), [['body', 'New title']]);
  assert.equal(compact.state.section.blocks[0].heading, 'New title');
  assert.equal(compact.state.section.blocks[0].level, 1);
  assert.equal(compact.state.section.blocks[1].text, 'New title');
  assert.deepEqual(compact.state.section.blocks.map(({ id }) => id), state.section.blocks.map(({ id }) => id));
  assert.equal(compact.state.section.layout, state.section.layout);
  assert.equal(compact.state.schema, state.schema);
  for (const i of [2, 3, 4]) assert.equal(compact.state.section.blocks[i], state.section.blocks[i]);
  assert.deepEqual(history.steps(), [{ label: 'Edited a field', actor: 'editor', before: null, after: null }]);

  const wide = applyBoundFieldEdit(compact.state, { id: 'heading', value: 'Another title' }, history);
  assert.deepEqual(placedValues(wide.state, 'wide'), [['heading', 'Another title']]);
  assert.deepEqual(placedValues(wide.state, 'compact'), [['body', 'Another title']]);
  assert.equal(history.steps().length, 2);
  assert.deepEqual(state, original);
});

test('one undo and one redo restore the exact field and block slots together', () => {
  const state = { ...fixture(), doc: { action: '/before' } };
  const history = createFieldLiveHistory();
  const done = applyBoundFieldEdit(state, { id: 'heading', value: 'First title' }, history).state;
  assert.deepEqual(done.doc.hero, { title: 'First title' });

  const undo = history.undo(done).section;
  assert.deepEqual(undo, state);
  assert.equal(Object.hasOwn(undo.doc, 'hero'), false);
  assert.equal(Object.hasOwn(undo.section.blocks[0], 'text'), false);
  assert.equal(Object.hasOwn(undo.section.blocks[1], 'content'), false);
  assert.equal(history.undo(undo), null);

  const redo = history.redo(undo).section;
  assert.deepEqual(redo, done);
  assert.equal(history.redo(redo), null);
  assert.deepEqual(history.undo(redo).section, state);
});

test('undo preserves unrelated document fields and block metadata', () => {
  const state = fixture();
  const history = createFieldLiveHistory();
  const edited = applyBoundFieldEdit(state, { id: 'body', value: 'New title' }, history).state;
  const newer = {
    ...edited,
    doc: { ...edited.doc, hero: { title: 'New title', note: 'Added later' }, action: '/later' },
    section: {
      ...edited.section,
      blocks: [{ ...edited.section.blocks[0], level: 2 }, ...edited.section.blocks.slice(1)],
    },
  };
  const undo = history.undo(newer).section;
  assert.deepEqual(undo.doc, { hero: { title: 'Published title', note: 'Added later' }, action: '/later' });
  assert.deepEqual(undo.section.blocks[0], { ...state.section.blocks[0], level: 2 });
  assert.deepEqual(undo.section.blocks[1], state.section.blocks[1]);
});

test('document-side projection updates only the chosen field, with fallbacks on full resolution', () => {
  const state = fixture();
  const original = structuredClone(state);
  const changed = { ...state, doc: { ...state.doc, hero: { title: 'Document edit' } } };
  const projected = fanOutFieldValue(changed, 'hero.title');
  assert.equal(projected.doc, changed.doc);
  assert.equal(projected.section.blocks[0].heading, 'Document edit');
  assert.equal(projected.section.blocks[1].text, 'Document edit');
  assert.equal(projected.section.blocks[2], state.section.blocks[2]);
  assert.equal(projected.section.blocks[3], state.section.blocks[3]);
  assert.equal(fanOutFieldValue(projected, 'hero.title'), projected);
  const resolved = resolveBoundValues(projected);
  assert.equal(resolved.section.blocks[2].href, '/before');
  assert.equal(resolved.section.blocks[3].text, 'Fallback');
  assert.equal(resolved.section.blocks[4], state.section.blocks[4]);
  assert.equal(resolveBoundValues(resolved), resolved);
  assert.deepEqual(state, original);
});

test('URL normalization, structured values, false and zero reach their usual block slots', () => {
  const state = fixture();
  state.schema.fields.push(
    { name: 'cover', type: 'image', title: 'Cover' },
    { name: 'body', type: 'portableDoc', title: 'Body', required: true },
    { name: 'enabled', type: 'boolean', title: 'Enabled', required: true },
    { name: 'count', type: 'number', title: 'Count', required: true },
  );
  state.section.blocks.push(
    { id: 'cover', type: 'figure', binding: { field: 'cover' } },
    { id: 'body-edit', type: 'text', text: 'Old copy', binding: { field: 'body' } },
    { id: 'body-view', type: 'rich-text', readOnly: true, binding: { field: 'body', mode: 'rich' } },
    { id: 'toggle', type: 'toggle', binding: { field: 'enabled' } },
    { id: 'counter', type: 'counter', binding: { field: 'count' } },
  );
  const history = createFieldLiveHistory();
  const body = { blocks: [{ text: 'Copy', type: 'text' }] };
  let current = state;
  for (const [id, value] of [
    ['action', '  /next  '], ['cover', { src: '/sample.png', alt: 'A leaf' }],
    ['body-edit', body], ['toggle', false], ['counter', 0],
  ]) {
    current = applyBoundFieldEdit(current, { id: String(id), value }, history).state;
  }
  const [, , action, , , cover, bodyEdit, bodyView, toggle, counter] = current.section.blocks;
  assert.equal(current.doc.action, '/next');
  assert.equal(action.href, '/next');
  assert.equal(action.label, 'Read more');
  assert.equal(action.binding, state.section.blocks[2].binding);
  assert.equal(cover.src, '/sample.png');
  assert.equal(cover.alt, 'A leaf');
  assert.deepEqual(bodyEdit.content, body);
  assert.deepEqual(bodyView.content, body);
  assert.equal(Object.hasOwn(bodyEdit, 'text'), false);
  assert.notEqual(current.doc.body, body);
  assert.notEqual(bodyEdit.content, current.doc.body);
  assert.notEqual(bodyView.content, bodyEdit.content);
  assert.equal(toggle.content, false);
  assert.equal(counter.content, 0);
  const repeated = applyBoundFieldEdit(current, {
    id: 'body-edit', value: { blocks: [{ type: 'text', text: 'Copy' }] },
  }, history);
  assert.equal(repeated.state, current);
  assert.equal(repeated.step, null);
  assert.equal(history.steps().length, 5);
  assert.throws(() => applyBoundFieldEdit(current, { id: 'body-edit', value: { blocks: [] } }, history),
    { code: 'binding-required' });
});

test('readonly, required, invalid values and incompatible siblings refuse without changing state or history', () => {
  const state = resolveBoundValues(fixture());
  const history = createFieldLiveHistory();
  const edited = applyBoundFieldEdit(state, { id: 'body', value: 'New title' }, history).state;
  const undone = history.undo(edited).section;
  const redo = history.steps('redo');

  const incompatible = fixture();
  incompatible.section.blocks[1].binding = { field: 'hero.title', mode: 'rich' };
  const incompatibleAction = fixture();
  incompatibleAction.section.blocks[2].binding = { field: 'hero.title' };
  const fieldReadOnly = fixture();
  Object.assign(fieldReadOnly.schema.fields[0], { readOnly: true });
  const blockReadOnly = fixture();
  blockReadOnly.section.blocks[0].readOnly = true;
  const obstructed = { ...fixture(), doc: { hero: 'Scalar' } };
  /** @type {[State, string, unknown, string, { readOnly?: boolean }?][]} */
  const cases = [
    [state, 'heading', 'Blocked', 'readonly', { readOnly: true }],
    [fieldReadOnly, 'heading', 'Blocked', 'readonly'],
    [blockReadOnly, 'heading', 'Blocked', 'readonly'],
    [state, 'heading', ' \t ', 'binding-required'],
    [state, 'heading', 42, 'binding-value'],
    [state, 'action', 'javascript:example()', 'binding-value'],
    [incompatible, 'heading', 'Blocked by sibling', 'binding-type'],
    [incompatibleAction, 'action', 'Wrong for an action', 'binding-type'],
    [obstructed, 'heading', 'Blocked path', 'binding-path'],
    [state, 'unknown', 'Missing block', 'block'],
    [state, 'local', 'Unbound block', 'binding'],
  ];
  for (const [input, id, value, code, options] of cases) {
    const before = structuredClone(input);
    assert.throws(() => applyBoundFieldEdit(input, { id, value }, history, options), { code });
    assert.deepEqual(input, before);
    assert.equal(history.isOpen(), false);
    assert.deepEqual(history.steps(), []);
    assert.deepEqual(history.steps('redo'), redo);
  }
  const echo = applyBoundFieldEdit(undone, { id: 'heading', value: 'Published title' }, history);
  assert.equal(echo.state, undone);
  assert.equal(echo.step, null);
  assert.deepEqual(history.redo(echo.state).section, edited);
});

test('document-side projection refuses an invalid stored value before returning any changes', () => {
  const state = fixture();
  state.doc.hero = { title: 'Valid title' };
  state.doc.action = 42;
  const before = structuredClone(state);
  assert.throws(() => fanOutFieldValue(state, 'action'), { code: 'binding-value' });
  assert.throws(() => resolveBoundValues(state), { code: 'binding-value' });
  assert.throws(() => fanOutFieldValue(state, 'unknown'), { code: 'binding-field' });
  assert.throws(() => fanOutFieldValue(state, 'hero.constructor'), { code: 'binding-path' });
  assert.deepEqual(state, before);
});
