import assert from 'node:assert/strict';
import test from 'node:test';
import { runTransaction } from '../history/batch.js';
import { createStack } from '../history/stack.js';
import { resolveBlockValue } from '../model/binding.js';
import { applyReplaceOp, planReplaceAll, searchBlocks } from './doc-search.js';

/** @returns {import('./doc-search.js').BoundTree} */
function fixture() {
  return {
    section: {
      id: 'section',
      blocks: [
        { id: 'heading', type: 'heading', heading: 'Stored copy', binding: { field: 'hero.title' }, level: 1 },
        { id: 'nested', type: 'section', blocks: [
          { id: 'body', type: 'paragraph', text: 'Trail trailhead', role: 'summary' },
          { id: 'locked', type: 'heading', heading: 'Stored copy', binding: { field: 'legal.title' } },
        ] },
        { id: 'alias', type: 'paragraph', text: 'Stored copy', binding: { field: 'hero.title' }, role: 'detail' },
      ],
    },
    doc: { _rev: '17', hero: { title: 'Trail TRAIL' }, legal: { title: 'Trail rules' } },
    schema: {
      type: 'page',
      fields: [
        { name: 'hero.title', type: 'string', title: 'Heading' },
        { name: 'legal.title', type: 'text', title: 'Rules', readonly: true },
      ],
    },
  };
}

/** @param {any} value */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('literal substrings and case-sensitive or Unicode whole words retain original UTF-16 offsets', () => {
  const doc = { blocks: [{ id: 'p', type: 'paragraph', text: '🐾 Cat cat catalog cat_cat scat. CAT (c.t)' }] };
  assert.deepEqual(searchBlocks(doc, 'cat').map(({ start }) => start), [3, 7, 11, 19, 23, 28, 33]);
  assert.deepEqual(searchBlocks(doc, { text: 'cat', wholeWord: true }), [
    { blockId: 'p', fieldKey: 'text', start: 3, end: 6, match: 'Cat' },
    { blockId: 'p', fieldKey: 'text', start: 7, end: 10, match: 'cat' },
    { blockId: 'p', fieldKey: 'text', start: 33, end: 36, match: 'CAT' },
  ]);
  assert.deepEqual(searchBlocks(doc, { text: 'cat', wholeWord: true, caseSensitive: true }).map((m) => m.start), [7]);
  assert.deepEqual(searchBlocks(doc, 'c.t').map((m) => m.match), ['c.t']);
  const accents = { blocks: [{ id: 'p', type: 'text', text: 'écat caté cat\u0301 (Cat)' }] };
  assert.deepEqual(searchBlocks(accents, { text: 'cat', wholeWord: true }).map((m) => m.match), ['Cat']);
});

test('search follows nested block order and intersects role with the exact bound field path', () => {
  const doc = fixture();
  const query = { text: 'trail', wholeWord: true };
  const hits = searchBlocks(doc, query);
  assert.deepEqual(hits.map(({ blockId, fieldKey }) => [blockId, fieldKey]), [
    ['heading', 'hero.title'], ['heading', 'hero.title'], ['body', 'text'],
    ['locked', 'legal.title'], ['alias', 'hero.title'], ['alias', 'hero.title'],
  ]);
  assert.deepEqual(searchBlocks(doc, { ...query, fieldKey: 'hero.title' }), [hits[0], hits[1], hits[4], hits[5]]);
  assert.deepEqual(searchBlocks(doc, { ...query, fieldKey: 'hero.title', role: 'detail' }), hits.slice(4));
  assert.deepEqual(searchBlocks(doc, { ...query, role: 'summary' }), [hits[2]]);
  assert.deepEqual(searchBlocks(doc, { ...query, fieldKey: 'hero' }), []);
  assert.deepEqual(searchBlocks(doc, 'stored copy'), []);
  assert.deepEqual(searchBlocks(doc, ''), []);
});

test('a single gesture applies and reverses local patches and one write for a shared bound field', () => {
  const doc = freeze(fixture());
  const snapshot = structuredClone(doc);
  const query = freeze({ text: 'trail', wholeWord: true });
  const plan = planReplaceAll(doc, query, 'Path');
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.batch, {
    label: 'Replace all', text: true, ifRev: '17',
    ops: [
      { op: 'set-bound-value', id: 'heading', fieldKey: 'hero.title', value: 'Path Path' },
      { op: 'patch-block', id: 'body', patch: { text: 'Path trailhead' } },
    ],
  });
  assert.deepEqual(plan.skippedReadonly, [
    { blockId: 'locked', fieldKey: 'legal.title', start: 0, end: 5, match: 'Trail' },
  ]);
  const stack = createStack({ apply: applyReplaceOp });
  const { label, ops, text } = plan.batch;
  const result = runTransaction(stack, doc, label, ops, { text });
  assert.deepEqual(stack.names('undo'), ['Replace all']);
  assert.equal(result.section.section.blocks[1].blocks[0].text, 'Path trailhead');
  const alias = result.section.section.blocks[2];
  assert.deepEqual(alias.binding, { field: 'hero.title' });
  assert.equal(resolveBlockValue(alias, result.section.doc), 'Path Path');
  assert.equal(result.section.doc.legal.title, 'Trail rules');
  assert.equal(result.section.section.blocks[0].heading, 'Stored copy');
  const undone = stack.undo(result.section);
  assert.deepEqual(undone.section, snapshot);
  assert.equal(stack.undo(undone.section), null);
  assert.deepEqual(stack.redo(undone.section).section, result.section);
  assert.deepEqual(doc, snapshot);
  assert.deepEqual(query, { text: 'trail', wholeWord: true });
});

test('fail-closed returns every blocked span and no batch, while skipping leaves an empty batch when needed', () => {
  const doc = fixture();
  doc.doc.legal = { title: 'Trail Trail rules' };
  const opts = freeze({ failClosed: true });
  const query = { text: 'trail' };
  const blocked = planReplaceAll(freeze(doc), query, 'Path', opts);
  const expected = searchBlocks(doc, { ...query, fieldKey: 'legal.title' });
  assert.deepEqual(blocked, { ok: false, reason: 'readonly', batch: null, skippedReadonly: expected });
  const skipped = planReplaceAll(doc, { ...query, fieldKey: 'legal.title' }, 'Path');
  assert.deepEqual(skipped.skippedReadonly, expected);
  assert.deepEqual(skipped.batch.ops, []);
  const stack = createStack({ apply: applyReplaceOp });
  assert.equal(stack.gesture(doc, skipped.batch.label, skipped.batch.ops).step, null);
  assert.throws(() => applyReplaceOp(doc, {
    op: 'set-bound-value', fieldKey: 'legal.title', id: 'locked', value: 'Path',
  }), { code: 'readonly' });
});

test('multiple replacements preserve structured text and treat replacement syntax literally', () => {
  const doc = freeze({ blocks: [
    { id: 'c', type: 'callout', title: 'Trail Trail', slots: { body: { runs: [
      { text: 'Trail goes on', marks: ['strong'] }, { text: 'Meet at the trail.' },
    ] } }, role: 'notice' },
  ] });
  const hits = searchBlocks(doc, 'trail');
  assert.deepEqual(hits.map(({ fieldKey, start, end }) => [fieldKey, start, end]), [
    ['title', 0, 5], ['title', 6, 11], ['slots.body.runs.0.text', 0, 5], ['slots.body.runs.1.text', 12, 17],
  ]);
  const plan = planReplaceAll(doc, 'trail', '$&');
  assert.equal(plan.batch.ops.length, 1);
  const { section, inverse } = applyReplaceOp(doc, plan.batch.ops[0]);
  assert.deepEqual(section.blocks[0], {
    id: 'c', type: 'callout', title: '$& $&', slots: { body: { runs: [
      { text: '$& goes on', marks: ['strong'] }, { text: 'Meet at the $&.' },
    ] } }, role: 'notice',
  });
  assert.deepEqual(applyReplaceOp(section, inverse).section, doc);
  assert.deepEqual(planReplaceAll(doc, { text: 'Trail', caseSensitive: true }, 'Trail').batch.ops, []);
  assert.deepEqual(planReplaceAll(doc, '', '').batch.ops, []);
  const deletion = planReplaceAll(doc, { text: 'Trail ', caseSensitive: true }, '');
  assert.equal(applyReplaceOp(doc, deletion.batch.ops[0]).section.blocks[0].title, 'Trail');
});

test('bound rich values keep marks, use distinct offsets, and leave the field and tree immutable', () => {
  const doc = fixture();
  doc.section.blocks.push({ id: 'rich', type: 'rich-text', binding: { field: 'body' } });
  doc.schema.fields.push({ name: 'body', type: 'portableDoc', title: 'Body' });
  doc.doc.body = { blocks: [
    { id: 'a', type: 'heading', heading: 'Trail', level: 2 },
    { id: 'b', type: 'paragraph', runs: [{ text: 'Trail.', marks: ['em'] }, { text: ' Continue' }] },
  ] };
  freeze(doc);
  const query = { text: 'trail', fieldKey: 'body' };
  assert.deepEqual(searchBlocks(doc, query), [
    { blockId: 'rich', fieldKey: 'body', start: 0, end: 5, match: 'Trail' },
    { blockId: 'rich', fieldKey: 'body', start: 6, end: 11, match: 'Trail' },
  ]);
  const plan = planReplaceAll(doc, query, 'Path');
  const { section, inverse } = applyReplaceOp(doc, plan.batch.ops[0]);
  assert.deepEqual(section.doc.body, { blocks: [
    { id: 'a', type: 'heading', heading: 'Path', level: 2 },
    { id: 'b', type: 'paragraph', runs: [{ text: 'Path.', marks: ['em'] }, { text: ' Continue' }] },
  ] });
  assert.deepEqual(applyReplaceOp(section, inverse).section, doc);
});

test('shared fallback can seed a field and undo restores its absence', () => {
  const doc = fixture();
  delete doc.doc.hero;
  doc.section.blocks[0].binding.fallback = 'Take the trail';
  doc.section.blocks[2].binding.fallback = 'Take the trail';
  const query = { text: 'trail', fieldKey: 'hero.title', role: 'heading' };
  assert.equal(searchBlocks(doc, query).length, 1);
  const plan = planReplaceAll(freeze(doc), query, 'path');
  const { section, inverse } = applyReplaceOp(doc, plan.batch.ops[0]);
  assert.deepEqual(section.doc.hero, { title: 'Take the path' });
  assert.deepEqual(applyReplaceOp(section, inverse).section, doc);

  const divergent = structuredClone(doc);
  divergent.section.blocks[2].binding.fallback = 'Use the trail';
  const snapshot = structuredClone(divergent);
  assert.throws(() => planReplaceAll(divergent, query, 'path'), { code: 'binding-value' });
  assert.deepEqual(divergent, snapshot);
});

test('a field rebound or locked after planning causes the whole history gesture to be refused', () => {
  const doc = fixture();
  const plan = planReplaceAll(doc, 'trail', 'Path');
  const latest = fixture();
  latest.section.blocks[0].binding.field = 'legal.title';
  const stack = createStack({ apply: applyReplaceOp });
  const snapshot = structuredClone(latest);
  // The local patch can be computed before the refused write without escaping the gesture.
  const [field, local] = plan.batch.ops;
  assert.throws(() => runTransaction(stack, freeze(latest), plan.batch.label, [local, field]), { code: 'binding' });
  const locked = fixture();
  locked.schema.fields[0].readOnly = true;
  assert.throws(() => runTransaction(stack, freeze(locked), plan.batch.label, [local, field]), { code: 'readonly' });
  assert.deepEqual(latest, snapshot);
  assert.deepEqual(stack.steps(), []);
  assert.equal(stack.isOpen(), false);
});

test('bound links retain their local label and bound images search their projected alt text', () => {
  const doc = fixture();
  doc.section.blocks = [
    { id: 'link', type: 'link', text: 'Trail map', binding: { field: 'route' } },
    { id: 'image', type: 'image', alt: 'Stored alt', binding: { field: 'photo' } },
  ];
  doc.schema.fields.push(
    { name: 'route', type: 'url', title: 'Route' },
    { name: 'photo', type: 'image', title: 'Photo', readonly: true },
  );
  doc.doc.route = '/trail';
  doc.doc.photo = { src: '/trail.png', alt: 'A trail marker' };
  assert.deepEqual(searchBlocks(doc, 'trail').map(({ fieldKey }) => fieldKey), ['route', 'text', 'photo']);
  assert.deepEqual(searchBlocks(doc, 'stored alt'), []);
  const plan = planReplaceAll(freeze(doc), 'trail', 'path');
  assert.deepEqual(plan.batch.ops, [
    { op: 'set-bound-value', id: 'link', fieldKey: 'route', value: '/path' },
    { op: 'patch-block', id: 'link', patch: { text: 'path map' } },
  ]);
  assert.deepEqual(plan.skippedReadonly.map(({ fieldKey }) => fieldKey), ['photo']);
});
