import assert from 'node:assert/strict';
import test from 'node:test';
import { createStack } from '../history/stack.js';
import { validateBindings } from '../model/binding.js';
import { validateSection } from '../model/place.js';
import { applyFieldCreation, planFieldCreation } from '../ops/field-create.js';
import { applyFlowOp } from './doc-flow.js';
import { getShellProfile } from './shell-profile.js';
import { planWordWorkspace, planWordWorkspaceKey, planWordWorkspaceSwitch } from './word-workspace.js';

/** @returns {import('../model/binding.js').DocSchema} */
const schema = () => ({
  type: 'article',
  fields: [
    { name: 'doc.title', title: 'Title', type: 'string' },
    { name: 'doc.summary', title: 'Summary', type: 'text' },
    { name: 'doc.count', title: 'Count', type: 'number' },
  ],
});

/** @returns {import('../model/types.js').Section & {
 *   fields: { doc: { title: string, count: number, summary?: unknown } }, schema: ReturnType<typeof schema>
 * }} */
const fixture = () => ({
  type: 'section', id: 'article', _rev: 'first', fields: { doc: { title: 'Live title', count: 0 } }, schema: schema(),
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'A😀B', content: 'A😀B', align: 'start' },
    { id: 'tail', type: 'paragraph', text: 'Tail' },
    { id: 'title', type: 'heading', level: 2, heading: 'Local title',
      binding: { field: 'doc.title', mode: 'text', fallback: 'Title fallback' } },
    { id: 'summary', type: 'paragraph', text: 'Local summary',
      binding: { field: 'doc.summary', fallback: 'Summary fallback' } },
    { id: 'legacy', type: 'callout', text: 'Existing note' },
    { id: 'last', type: 'heading', level: 3, heading: 'Details' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.s' },
    frames: {
      wide: {
        ref: true, cols: 12, places: {
          title: { area: [1, 3, 4, 7], z: 2, focal: [0.25, 0.75] },
          intro: { area: [8, 4, 10, 12] }, tail: { area: [10, 5, 11, 12] },
          legacy: { area: [4, 2, 6, 7] },
        },
      },
      compact: {
        cols: 6, pin: { by: 'owner', reason: 'Authored layout' },
        places: { intro: { area: [6, 2, 9, 6] }, tail: { area: [9, 2, 10, 6] } },
      },
    },
    relations: [
      { rel: 'lead', block: 'intro' }, { rel: 'lead', block: 'tail' },
      { rel: 'align', blocks: ['intro', 'tail', 'title'], edge: 'top' },
    ],
  },
});

const caret = (blockId, offset = 0) => ({ blockId, offset });

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('both Web frames flow in authored order and round-trip intact', () => {
  const section = freeze(fixture());
  const ids = ['intro', 'tail', 'title', 'summary', 'legacy', 'last'];
  const toWord = planWordWorkspaceSwitch(section, 'word-doc', { frame: 'compact' });
  const compact = toWord.workspace;
  assert.equal(compact.profile, getShellProfile('word-doc'));
  assert.deepEqual(compact.readingOrder, ids);
  assert.equal(compact.cols, 1);
  assert.equal(compact.frame, 'compact');
  assert.deepEqual(compact.rows.map(({ area }) => area), [
    [1, 1, 4, 2], [4, 1, 5, 2], [5, 1, 6, 2], [6, 1, 7, 2], [7, 1, 8, 2], [8, 1, 9, 2],
  ]);
  assert.equal(compact.rows[4].editable, false);
  const wide = planWordWorkspace(section);
  assert.deepEqual(wide.rows.map(({ area }) => area), [
    [1, 1, 3, 2], [3, 1, 4, 2], [4, 1, 7, 2], [7, 1, 8, 2], [8, 1, 10, 2], [10, 1, 11, 2],
  ]);
  assert.deepEqual(wide.rows.map(({ block }) => block), section.blocks);
  wide.rows[0].block.text = 'View edit';
  const toWeb = planWordWorkspaceSwitch(toWord.doc, 'page-builder');
  assert.equal(toWeb.workspace, null);
  assert.deepEqual(toWeb.adaptations.map(({ strategy }) => strategy), ['section-frames']);
  assert.equal(toWeb.doc, section);
  assert.deepEqual(toWeb.doc, fixture());
});

test('heading and paragraph chips resolve live values and fallbacks', () => {
  const section = fixture();
  const view = (doc = section.fields) => planWordWorkspace(freeze(section), { doc });
  const rows = view().rows;
  assert.deepEqual(rows[2].chips, [
    { kind: 'field', fieldKey: 'doc.title', path: [], value: 'Live title', fallback: 'Title fallback' },
  ]);
  assert.deepEqual(rows[3].chips, [
    { kind: 'field', fieldKey: 'doc.summary', path: [], value: 'Summary fallback', fallback: 'Summary fallback' },
  ]);
  assert.equal(rows[3].newField, null);
  assert.equal(rows[2].atomic, true);
  const outside = { doc: { title: '', summary: 5, count: 0 } };
  assert.equal(view(outside).rows[2].chips[0].value, '');
  assert.equal(view(outside).rows[3].value, 'Summary fallback');
  assert.equal(view({ doc: Object.create({ title: 'Inherited title' }) }).rows[2].value, 'Title fallback');
});

test('inline chip paths preserve repeated attachments and reference-only tokens', () => {
  const section = fixture();
  section.blocks[0] = {
    id: 'intro', type: 'paragraph', content: { blocks: [{ type: 'paragraph', runs: [
      { text: 'Start ' }, { text: 'Local', binding: { field: 'doc.title' }, marks: ['strong'] },
      { content: 'Local again', binding: { field: 'doc.title' } },
    ] }] },
    intent: { boundFieldRefs: ['doc.title', 'doc.count'] }, boundFieldRefs: ['doc.summary'],
  };
  const prior = freeze(structuredClone(section));
  const [first] = planWordWorkspace(freeze(section)).rows;
  assert.deepEqual(first.chips.map(({ path, fieldKey, value }) => [path, fieldKey, value]), [
    [['content', 'blocks', 0, 'runs', 1], 'doc.title', 'Live title'],
    [['content', 'blocks', 0, 'runs', 2], 'doc.title', 'Live title'],
    [null, 'doc.summary', undefined], [null, 'doc.count', 0],
  ]);
  assert.equal(first.newField, null);
  const enter = planWordWorkspaceKey(section, 'Enter', caret('intro', 5), { newId: 'after' });
  const { section: next } = applyFlowOp(section, enter.ops[0]);
  assert.deepEqual(next.blocks[0], prior.blocks[0]);
  assert.deepEqual(enter.workspace.rows[0].chips, first.chips);
  assert.deepEqual(section, prior);
});

test('unbound prose exposes the inline field action', () => {
  const section = fixture();
  section.blocks.push({ id: 'rich', type: 'paragraph', content: { blocks: [{ type: 'text', text: 'Body' }] } });
  section.blocks.push({ id: 'locked', type: 'heading', heading: 'Saved', locked: true });
  const view = planWordWorkspace(freeze(section));
  const state = { section, doc: section.fields, schema: section.schema };
  const ready = view.rows.flatMap(({ newField }) => newField ? [newField.blockId] : []);
  assert.deepEqual(ready, ['intro', 'tail', 'last', 'rich']);
  assert.deepEqual(view.rows[5].newField, { kind: 'new-field', label: '+ New field', blockId: 'last' });
  for (const id of ready) {
    const promotion = planFieldCreation(state, id);
    const promoted = applyFieldCreation(state, promotion).state;
    const row = planWordWorkspace(promoted.section, promoted).rows.find(({ block }) => block.id === id);
    assert.equal(row.newField, null);
    assert.equal(row.chips[0].fieldKey, promotion.field.name);
    assert.deepEqual(row.chips[0].value, promotion.initialValue);
  }
});

test('Enter splits text at a valid caret and keeps Web pins', () => {
  const section = freeze(fixture());
  const plan = planWordWorkspaceKey(section, 'Enter', caret('intro', 2), { newId: 'part', frame: 'compact' });
  assert.equal(plan.ops.length, 1);
  assert.deepEqual(plan.cursor, caret('part'));
  assert.deepEqual(plan.workspace.readingOrder.slice(0, 3), ['intro', 'part', 'tail']);
  const { section: next, inverse } = applyFlowOp(section, plan.ops[0]);
  assert.deepEqual(next.blocks.slice(0, 2), [
    { id: 'intro', type: 'paragraph', text: 'A', content: 'A', align: 'start' },
    { id: 'part', type: 'paragraph', text: '😀B', content: '😀B', align: 'start' },
  ]);
  assert.deepEqual(next.layout, section.layout);
  assert.equal(planWordWorkspaceSwitch(next, 'page-builder').doc, next);
  assert.deepEqual(applyFlowOp(next, inverse).section, section);
});

test('Backspace joins text and history restores pins and relations', () => {
  const section = freeze(fixture());
  const plan = planWordWorkspaceKey(section, 'Backspace', caret('tail'));
  const history = createStack({ apply: applyFlowOp });
  const { section: next } = history.gesture(section, 'Join paragraphs', plan.ops);
  assert.deepEqual(plan.cursor, caret('intro', 4));
  assert.equal(next.blocks[0].text, 'A😀BTail');
  assert.equal(next.blocks[0].content, 'A😀BTail');
  const layout = structuredClone(section.layout);
  for (const frame of Object.values(layout.frames)) delete frame.places.tail;
  layout.relations = [{ rel: 'lead', block: 'intro' }, { rel: 'align', blocks: ['intro', 'title'], edge: 'top' }];
  assert.deepEqual(next.layout, layout);
  assert.deepEqual(validateSection(next), []);
  assert.deepEqual(validateBindings(next, next.fields, next.schema), []);
  assert.deepEqual(next.blocks.slice(1), section.blocks.slice(2));
  assert.deepEqual(history.undo(next).section, section);
  assert.deepEqual(history.redo(section).section, next);
});

test('atomic blocks survive edits and derived frames stay derived', () => {
  const section = fixture();
  section.layout.frames.compact = { cols: 6 };
  section.blocks.at(-1).intent = { boundFieldRefs: ['doc.title'] };
  freeze(section);
  for (const id of ['title', 'summary', 'legacy', 'last']) {
    assert.deepEqual(planWordWorkspaceKey(section, 'Backspace', caret(id)).ops, []);
    const plan = planWordWorkspaceKey(section, 'Enter', caret(id, 50), { newId: 'after', frame: 'compact' });
    const { section: next } = applyFlowOp(section, plan.ops[0]);
    const index = section.blocks.findIndex((block) => block.id === id);
    assert.deepEqual(next.blocks[index], section.blocks[index]);
    assert.deepEqual(next.blocks[index + 1], { id: 'after', type: 'paragraph', text: '' });
    assert.deepEqual(next.layout, section.layout);
    assert.deepEqual(planWordWorkspaceKey(next, 'Backspace', caret('after')).ops, []);
  }
  const before = planWordWorkspaceKey(section, 'Enter', caret('title'), { newId: 'before' });
  assert.deepEqual(before.workspace.readingOrder.slice(0, 4), ['intro', 'tail', 'before', 'title']);
});

test('empty, stale, locked, and non-boundary carets', () => {
  const section = fixture();
  for (const at of [caret('missing'), caret('intro'), caret('tail', 2)]) {
    assert.deepEqual(planWordWorkspaceKey(section, 'Backspace', at).ops, []);
  }
  assert.deepEqual(planWordWorkspaceKey(section, 'Enter', caret('missing'), { newId: 'unused' }).ops, []);
  assert.deepEqual(planWordWorkspaceKey(section, 'Tab', caret('intro')).ops, []);
  assert.throws(() => planWordWorkspaceKey(section, 'Enter', caret('intro'), { newId: 'title' }), { code: 'id' });
  const locked = { ...section, readOnly: true };
  assert.deepEqual(planWordWorkspaceKey(locked, 'Enter', caret('intro'), { newId: 'unused' }).ops, []);
  const empty = { ...section, blocks: [], layout: {
    ...section.layout, frames: { wide: { cols: 12, ref: true } }, relations: [],
  } };
  assert.equal(planWordWorkspaceKey(empty, 'Backspace', null).cursor, null);
  const first = planWordWorkspaceKey(empty, 'Enter', null, { newId: '__proto__' });
  assert.deepEqual(first.cursor, caret('__proto__'));
  assert.deepEqual(first.workspace.rows[0].area, [1, 1, 2, 2]);
});

test('plans reject stale pins and preserve concurrent field updates', () => {
  const section = fixture();
  const edit = planWordWorkspaceKey(section, 'Enter', caret('intro', 1), { newId: 'part' });
  const updated = { ...section, _rev: 'next', fields: { doc: { title: 'Updated title', count: 42 } } };
  const { section: next, inverse } = applyFlowOp(updated, edit.ops[0]);
  assert.equal(next._rev, 'next');
  assert.equal(planWordWorkspace(next).rows.find(({ block }) => block.id === 'title').value, 'Updated title');
  assert.deepEqual(applyFlowOp(next, inverse).section, updated);
  const stale = structuredClone(section);
  stale.layout.frames.wide.places.intro.z = 8;
  assert.throws(() => applyFlowOp(stale, edit.ops[0]), { code: 'stale' });
});
