import assert from 'node:assert/strict';
import test from 'node:test';
import { createCheckpointStore, loadCheckpoint, saveCheckpoint } from './checkpoint-store.js';
import { classifyMergeConflicts, mergeBlockRevisions, resolveConflictChoice } from './conflict-merge.js';
import { PERSON } from './stack.js';

const checkpoint = {
  stage: 1, docId: 'edition',
  doc: { type: 'page', sections: [{ id: 'intro', blocks: [{ id: 'title', type: 'heading',
    heading: 'First edition', level: 1, binding: { field: 'story.title', mode: 'text' } }] }] },
  schema: { type: 'page', fields: [{ name: 'story.title', title: 'Title', type: 'string' }] },
  values: { story: { title: 'First edition', subtitle: 'Notes' } },
};
const { store, id: checkpointId } = saveCheckpoint(createCheckpointStore(), checkpoint);
const person = PERSON, agent = 'copy-agent';

function baseRevision() {
  return { rev: 'base', checkpointId, actor: person, block: structuredClone(checkpoint.doc.sections[0].blocks[0]),
    doc: structuredClone(checkpoint.values), surfaces: { mail: { inset: 2 }, tui: { width: 80 } } };
}

function branches() {
  const base = baseRevision();
  const fork = (rev, actor) => ({ ...structuredClone(base), prevRev: base.rev, rev, actor });
  return /** @type {const} */ ([base, fork('left', person), fork('right', agent)]);
}

test('merges disjoint edits with the stored Stage 1 lineage', () => {
  const [base, left, right] = branches();
  left.block.heading = 'An editor’s notes';
  left.doc.story.title = 'Field notes';
  right.block.level = 2;
  right.doc.story.subtitle = 'Revised notes';
  right.surfaces.tui.width = 160;
  const inputs = structuredClone([base, left, right]);

  const merged = mergeBlockRevisions(base, left, right);
  assert.ok(merged.ok);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.merged, {
    block: { ...left.block, level: 2 }, doc: { story: { title: 'Field notes', subtitle: 'Revised notes' } },
    surfaces: { email: { inset: 2 }, tui: { width: 160 } },
  });
  assert.deepEqual(merged.lineage, {
    checkpointId, baseRev: 'base', leftRev: 'left', rightRev: 'right', leftActor: person, rightActor: agent,
  });
  assert.deepEqual(loadCheckpoint(store, merged.lineage.checkpointId), checkpoint);
  assert.deepEqual([base, left, right], inputs);
});

test('convergent edits and aliases merge regardless of record key order', () => {
  const [base, left, right] = branches();
  left.block.binding = { mode: 'text', field: 'story.subtitle' };
  right.block.binding = { field: 'story.subtitle', mode: 'text' };
  left.doc.story.title = right.doc.story.title = 'Shared title';
  const leftInput = { ...left, surfaces: { mail: { gap: 1, inset: 3 }, email: { inset: 3, gap: 1 } } };
  const rightInput = { ...right, surfaces: { email: { gap: 1, inset: 3 } } };
  const result = mergeBlockRevisions(base, leftInput, rightInput);
  assert.ok(result.ok);
  assert.deepEqual(result.merged.surfaces, { email: { gap: 1, inset: 3 } });
  assert.deepEqual(result.merged, mergeBlockRevisions(base, rightInput, leftInput).merged);
});

test('classifies conflicts in stable slot order and requires a choice for every collision', () => {
  const [base, left, right] = branches();
  left.block.heading = 'Human heading';
  right.block.heading = 'Agent heading';
  left.block.binding.field = 'story.subtitle';
  right.block.binding.field = 'story.alternate';
  left.doc.story.title = 'Human title';
  right.doc.story.title = 'Agent title';
  left.surfaces.mail.inset = 3;
  right.surfaces.mail.inset = 4;

  const result = mergeBlockRevisions(base, left, { ...right, approved: true });
  assert.equal(result.ok, false);
  assert.equal(result.merged, null);
  assert.deepEqual(result.conflicts, classifyMergeConflicts(base, left, right));
  assert.deepEqual(result.conflicts.map(({ id, kind, humanAgent }) => [id, kind, humanAgent]), [
    ['/block/binding', 'binding', true], ['/block/heading', 'property', true],
    ['/doc/story/title', 'property', true], ['/surfaces/email', 'surface', true],
  ]);
  assert.deepEqual(result.conflicts[2], {
    id: '/doc/story/title', path: ['doc', 'story', 'title'], kind: 'property', humanAgent: true,
    base: 'First edition', left: 'Human title', right: 'Agent title',
  });

  let choices = resolveConflictChoice(result, '/block/binding', 'keep-left');
  assert.equal(choices.merged, null);
  choices = resolveConflictChoice(choices, '/block/heading', 'keep-right');
  choices = resolveConflictChoice(choices, '/surfaces/email', 'restore-base');
  assert.equal(choices.merged, null);
  choices = resolveConflictChoice(choices, '/doc/story/title', 'prefer-human');
  assert.ok(choices.ok);
  assert.deepEqual(choices.conflicts, []);
  assert.deepEqual(choices.lineage, result.lineage);
  assert.deepEqual(choices.merged, { block: { ...left.block, heading: 'Agent heading' },
    doc: left.doc, surfaces: { email: { inset: 2 }, tui: { width: 80 } } });
  assert.equal(result.conflicts.length, 4);
});

test('blocks a rebind or detach while the other tip changes a target field', () => {
  const [base, left, right] = branches();
  left.doc.story.subtitle = 'Human subtitle';
  right.block.binding.field = 'story.subtitle';
  const rebind = mergeBlockRevisions(base, right, left);
  assert.deepEqual(rebind.conflicts.map(({ id }) => id), ['/block/binding']);
  const human = resolveConflictChoice(rebind, '/block/binding', 'prefer-human');
  assert.deepEqual(human.merged?.block.binding, base.block.binding);
  assert.deepEqual(human.merged?.doc, left.doc);

  left.doc.story.title = 'Human title';
  const { binding, ...detached } = right.block;
  const detach = mergeBlockRevisions(base, left, { ...right, block: detached });
  assert.deepEqual(detach.conflicts.map(({ id }) => id), ['/block/binding']);
  const accepted = resolveConflictChoice(detach, '/block/binding', 'keep-right');
  assert.ok(accepted.ok);
  assert.equal(Object.hasOwn(accepted.merged.block, 'binding'), false);
  assert.deepEqual(accepted.merged.doc, left.doc);
});

test('distinguishes omitted values, null and deletion of a record with a concurrent nested edit', () => {
  const [base, left, right] = branches();
  const result = mergeBlockRevisions(base, { ...left, doc: {} },
    { ...right, doc: { story: { title: null }, status: false } });
  const [conflict] = result.conflicts;
  assert.equal(conflict.id, '/doc/story');
  assert.equal(Object.hasOwn(conflict, 'left'), false);
  assert.deepEqual(conflict.right, { title: null });
  assert.deepEqual(resolveConflictChoice(result, conflict.id, 'keep-left').merged?.doc, { status: false });
  assert.deepEqual(resolveConflictChoice(result, conflict.id, 'keep-right').merged?.doc,
    { status: false, story: { title: null } });
  assert.deepEqual(resolveConflictChoice(result, conflict.id, 'restore-base').merged?.doc,
    { status: false, ...base.doc });
});

test('keeps object-valued fields and reading-order arrays atomic', () => {
  const [base, left, right] = branches();
  const doc = (src, alt) => ({ media: { src, alt }, story: { ...base.doc.story, settings: { src, alt } } });
  const block = (blocks) => ({ ...base.block, intent: { boundFieldRefs: ['story.settings'] }, blocks });
  const a = { ...base, block: block(['a', 'b']), doc: doc('/base', 'Base') };
  const b = { ...left, block: block(['b', 'a']), doc: doc('/left', 'Base') };
  const c = { ...right, block: block(['a', 'b', 'c']), doc: doc('/base', 'Right') };
  assert.deepEqual(classifyMergeConflicts(a, b, c, ['media']).map(({ id }) => id), [
    '/block/blocks', '/doc/media', '/doc/story/settings',
  ]);
});

test('rejects different checkpoints, unrelated revisions, mismatched identities and revision reuse', () => {
  const [base, left, right] = branches();
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, checkpointId: 'other' }), /Stage 1/);
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, prevRev: 'other' }), /branch of the base/);
  const block = { ...right.block, id: 'other' };
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, block }), /identity/);
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, rev: left.rev }), /same revision/);
  assert.ok(mergeBlockRevisions(base, base, right).ok);
  assert.ok(mergeBlockRevisions(base, left, structuredClone(left)).ok);
});

test('rejects divergent aliases, unsupported surfaces and unsafe field paths', () => {
  const [base, left, right] = branches();
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, surfaces: { email: {}, mail: { inset: 1 } } }),
    /aliases disagree/);
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, surfaces: { print: {} } }), /Tier-1 surface/);
  assert.throws(() => mergeBlockRevisions(base, left, right, ['story.__proto__.title']), /safe field paths/);
  const block = { ...right.block, binding: { field: 'story.constructor' } };
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, block }), /safe field path/);
});

test('requires a valid choice and an authentic unresolved result', () => {
  const [base, left, right] = branches();
  left.block.heading = 'First version';
  right.block.heading = 'Second version';
  const result = mergeBlockRevisions(base, left, { ...right, actor: person });
  assert.equal(result.conflicts[0].humanAgent, false);
  assert.throws(() => resolveConflictChoice(result, '/block/heading', 'prefer-human'), /one human tip/);
  assert.throws(() => resolveConflictChoice(result, '/block/other', 'keep-left'), /pending conflict/);
  assert.throws(() => resolveConflictChoice(result, '/block/heading', /** @type {never} */ ('auto')), /unknown/);
  assert.throws(() => resolveConflictChoice({ ...result }, '/block/heading', 'keep-left'), /unresolved merge/);
  const accepted = resolveConflictChoice(result, '/block/heading', 'keep-left');
  assert.throws(() => resolveConflictChoice(accepted, '/block/heading', 'keep-right'), /unresolved merge/);
});

test('snapshots choices without retaining mutable references to caller input', () => {
  const [base, left, right] = branches();
  left.surfaces.mail.inset = 3;
  right.surfaces.mail.inset = 4;
  const result = mergeBlockRevisions(base, left, right);
  left.surfaces.mail.inset = 20;
  base.block.heading = 'Mutated after planning';
  assert.ok(Object.isFrozen(result.conflicts[0].path));
  assert.ok(Object.isFrozen(result.conflicts[0].left));
  const choice = resolveConflictChoice(result, '/surfaces/email', 'keep-left');
  assert.deepEqual(choice.merged?.surfaces.email, { inset: 3 });
  assert.equal(choice.merged?.block.heading, 'First edition');
});

test('rejects accessors and inherited data without executing getters', () => {
  const [base, left, right] = branches();
  let reads = 0;
  const trap = () => { reads++; throw new Error('getter invoked'); };
  const getter = (object, key) => Object.defineProperty(object, key, { enumerable: true, get: trap });
  const inherited = { ...right };
  delete inherited.actor;
  Object.setPrototypeOf(inherited, getter({}, 'actor'));
  for (const forged of [getter({ ...right }, 'checkpointId'), getter({ ...right }, 'actor'), inherited,
    { ...right, block: getter({ ...right.block }, 'binding') }, { ...right, doc: getter({}, 'story') },
    { ...right, surfaces: getter({}, 'mail') }, { ...right, doc: { list: getter([0], '0') } }]) {
    assert.throws(() => mergeBlockRevisions(base, left, forged), TypeError);
  }
  assert.equal(reads, 0);
});

test('uses escaped conflict ids and writes prototype-like keys as own data', () => {
  const [base, left, right] = branches();
  const doc = (n) => Object.assign(Object.create(null), JSON.parse(`{"__proto__":{"mark/~":${n}}}`));
  const result = mergeBlockRevisions({ ...base, doc: doc(0) }, { ...left, doc: doc(1) }, { ...right, doc: doc(2) });
  const [conflict] = result.conflicts;
  assert.equal(conflict.id, '/doc/__proto__/mark~1~0');
  const resolved = resolveConflictChoice(result, conflict.id, 'keep-right');
  assert.ok(resolved.ok);
  assert.equal(Object.getPrototypeOf(resolved.merged.doc), Object.prototype);
  assert.ok(Object.hasOwn(resolved.merged.doc, '__proto__'));
  assert.deepEqual(resolved.merged.doc, JSON.parse('{"__proto__":{"mark/~":2}}'));
});
