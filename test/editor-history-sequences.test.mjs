// Exhaustive within this model: 2–3 marked paragraphs, 1–3 commands, 908 paths from a two-paragraph section.
// Longer histories, other block types, rejected commands, browser gestures and persistence are outside this test.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editorHistory } from '../src/element/editor-history.js';

const paragraph = id => ({
  id, type: 'paragraph', content: [{ text: id, marks: ['strong'] }, { text: ' again', marks: ['em'] }],
});

const start = {
  id: 'story', type: 'section', blocks: [paragraph('one'), paragraph('two')],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true } }, relations: [] },
};

// Every legal target at two or three blocks. Contract 0.2 cannot put the first block back after deletion.
// Text edits and mark toggles both travel as a replacement of the paragraph's existing rich content.
function* commands({ blocks }, depth) {
  for (const [from, { id, content: [first, rest] }] of blocks.entries()) {
    if (blocks.length === 2) {
      yield [`insert after ${id}`, { op: 'insert-after', afterId: id, block: paragraph(`new-${depth}`) }];
    } else if (from > 0) {
      yield [`delete ${id}`, { op: 'remove-block', id }];
    }
    for (let to = 0; to < blocks.length; to++) {
      if (to !== from) yield [`move ${id} to ${to}`, { op: 'move-block', id, to }];
    }
    const patch = run => ({ op: 'patch-block', id, patch: { content: [run, rest] } });
    yield [`edit ${id}`, patch({ ...first, text: first.text + '!' })];
    yield [`toggle ${id}`, patch({ ...first, marks: first.marks.length ? [] : ['strong'] })];
  }
}

// Model the requested change before the editor sees the plan. A round trip alone can preserve a wrong result.
function requestedSection(previous, command) {
  const [expected, op] = structuredClone([previous, command]);
  const blocks = expected.blocks;
  const at = blocks.findIndex(block => block.id === (op.afterId ?? op.id));
  assert.notEqual(at, -1);
  switch (op.op) {
    case 'insert-after': blocks.splice(at + 1, 0, op.block); break;
    case 'remove-block': blocks.splice(at, 1); break;
    case 'move-block': blocks.splice(op.to, 0, ...blocks.splice(at, 1)); break;
    case 'patch-block': blocks[at].content = op.patch.content; break;
    default: assert.fail(`unmodelled command ${op.op}`);
  }
  return expected;
}

function replay(path) {
  const history = editorHistory({ core: () => true, local: () => false });
  const snapshots = [structuredClone(start)];
  let doc = structuredClone(start);
  const trace = path.map(([label]) => label).join(' → ');
  function step(side, expected) {
    const change = history.preview(side, doc);
    assert.ok(change, `${trace}: missing ${side}`);
    change.commit();
    doc = change.section;
    assert.deepEqual(doc, expected, `${trace}: ${side}`);
  }

  for (const [label, command] of path) {
    const expected = requestedSection(snapshots.at(-1), command);
    const plan = [{ section: doc.id, ...command }];
    history.prepare(doc, plan);
    doc = history.gesture(doc, label, plan).section;
    assert.deepEqual(doc, expected, `${trace}: forward`);
    const next = structuredClone(doc);
    assert.notDeepEqual(next, snapshots.at(-1), trace);
    step('undo', snapshots.at(-1));
    step('redo', next);
    snapshots.push(next);
  }
  const end = snapshots.pop();
  for (const previous of snapshots.reverse()) step('undo', previous);
  assert.equal(history.preview('undo', doc), null, trace);
  return end;
}

test('every edit sequence through length three restores the full section, including text and marks', () => {
  const deadline = performance.now() + 20_000;
  let frontier = [{ path: [], doc: start }];
  // Shortest first. Pin each breadth so skipping a command or a whole depth cannot pass.
  for (const count of [8, 76, 824]) {
    const next = [];
    for (const { path, doc } of frontier) {
      for (const command of commands(doc, path.length)) {
        assert.ok(performance.now() < deadline, 'history enumeration exceeded 20 seconds');
        const sequence = [...path, command];
        next.push({ path: sequence, doc: replay(sequence) });
      }
    }
    assert.equal(next.length, count);
    frontier = next;
  }
});
