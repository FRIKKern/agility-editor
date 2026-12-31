import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectSectionWithDoc } from '../model/binding.js';
import { applyBindingOp } from './binding.js';
import { createCommentAnchor, projectCommentAnchors, reanchorComments } from './comment-anchors.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */

/** @param {string} id @param {string} text @param {Block['binding']} [binding] */
const paragraph = (id, text, binding) => ({ id, type: 'paragraph', text, ...(binding && { binding }) });
/** @param {Block[]} blocks */
const page = (...blocks) => ({ blocks });
/** @param {string} id @param {Block[]} blocks */
const section = (id, ...blocks) => ({ id, type: 'section', blocks });

/** @param {string} id @param {Block} block @param {number} [start] @param {number} [end] */
function thread(id, block, start, end) {
  return {
    id, anchor: createCommentAnchor(block, start === undefined ? undefined : { start, end }),
    resolved: false, replies: [{ body: 'Please review this.' }],
  };
}

/** @param {ReturnType<typeof createCommentAnchor>} anchor */
function ranges(anchor) {
  assert.equal(anchor.kind, 'range');
  return anchor.spans.map(({ blockId, start, end, quote }) => [blockId, start, end, quote]);
}

test('block and nonempty text anchors use model text and UTF-16 offsets', () => {
  const heading = { id: 'title', type: 'heading', heading: 'A 🌱 start', text: 'Old title' };
  assert.deepEqual(createCommentAnchor(heading), { kind: 'block', blockId: 'title' });
  const anchor = createCommentAnchor(heading, { start: 2, end: 4 });
  assert.deepEqual(anchor, {
    kind: 'range', spans: [{ blockId: 'title', start: 2, end: 4, quote: '🌱', prefix: 'A ', suffix: ' start' }],
  });
  for (const [start, end] of [[-1, 2], [2, 2], [2, 200], [1.2, 3]]) {
    assert.throws(() => createCommentAnchor(heading, { start, end }), RangeError);
  }

  const rich = { id: 'body', type: 'paragraph', content: { blocks: [{ text: 'First' }, { content: ['Se', 'cond'] }] } };
  assert.deepEqual(ranges(createCommentAnchor(rich, { start: 6, end: 12 })), [['body', 6, 12, 'Second']]);
});

test('moving a block between sections keeps both block and range anchors despite a repeated quote', () => {
  const body = paragraph('body', 'one two one');
  const decoy = paragraph('decoy', body.text);
  const web = page(section('left', body, decoy), section('right'));
  const moved = page(section('left', decoy), section('right', body));
  const threads = [thread('range', body, 8, 11), thread('block', body)];
  assert.deepEqual(reanchorComments(threads, web, moved), threads);
});

test('inferred edits shift ranges, grow an interior insertion, and shrink partial deletion', () => {
  const body = paragraph('body', 'hi flat world');
  const comment = thread('one', body, 3, 7);
  const before = page(body);
  /** @type {[string, [string, number, number, string]][]} */
  const cases = [
    ['hello flat world', ['body', 6, 10, 'flat']],
    ['hi flaunt world', ['body', 3, 9, 'flaunt']],
    ['hi at world', ['body', 3, 5, 'at']],
    ['hi (flat) world', ['body', 4, 8, 'flat']],
  ];
  for (const [text, expected] of cases) {
    const [moved] = reanchorComments([comment], before, page(paragraph('body', text)));
    assert.deepEqual(ranges(moved.anchor), [expected]);
  }
});

test('exact edits exclude both boundary insertions and include internal replacements', () => {
  const body = paragraph('body', 'ab target cd');
  const comment = thread('one', body, 3, 9);
  const after = page(paragraph('body', 'ab [ta-X-et] cd'));
  const edits = new Map([['body', [
    { start: 3, end: 3, text: '[' }, { start: 5, end: 7, text: '-X-' }, { start: 9, end: 9, text: ']' },
  ]]]);
  const [moved] = reanchorComments([comment], page(body), after, { edits });
  assert.deepEqual(ranges(moved.anchor), [['body', 4, 11, 'ta-X-et']]);
});

test('plant: deleting the first of two identical quotes orphans only its own comment', () => {
  const body = paragraph('body', 'same same');
  const first = thread('first', body, 0, 4);
  const second = thread('second', body, 5, 9);
  const after = page(paragraph('body', 'same'));
  const edits = new Map([['body', [{ start: 0, end: 5, text: '' }]]]);
  const [tombstone, survivor] = reanchorComments([first, second], page(body), after, { edits });
  assert.deepEqual(tombstone, { ...first, orphaned: 'range-missing' });
  assert.deepEqual(ranges(survivor.anchor), [['body', 0, 4, 'same']]);
});

test('plant: incorrect or overlapping exact edit spans are refused', () => {
  const body = paragraph('body', 'start');
  const before = page(body);
  const after = page(paragraph('body', 'later'));
  const comments = [thread('one', body, 0, 5)];
  for (const splices of [
    [{ start: 0, end: 5, text: 'wrong' }],
    [{ start: 0, end: 3, text: 'lat' }, { start: 2, end: 5, text: 'er' }],
    [{ start: -1, end: 0, text: '' }],
  ]) {
    const edits = new Map([['body', splices]]);
    assert.throws(() => reanchorComments(comments, before, after, { edits }), RangeError);
  }
});

test('split lineage follows both halves, independent of the destination block order', () => {
  const body = paragraph('body', 'start middle end');
  const left = paragraph('left', 'start ');
  const right = paragraph('right', 'middle end');
  const comments = [thread('span', body, 3, 12), thread('right', body, 13, 16), thread('block', body)];
  const lineage = new Map([['body', ['left', 'right']]]);
  const after = page(right, left);
  const split = reanchorComments(comments, page(body), after, { lineage });
  assert.deepEqual(ranges(split[0].anchor), [['left', 3, 6, 'rt '], ['right', 0, 6, 'middle']]);
  assert.deepEqual(ranges(split[1].anchor), [['right', 7, 10, 'end']]);
  assert.deepEqual(split[2].anchor, { kind: 'block', blockId: 'left' });

  const [survivor] = reanchorComments(split, after, page(right));
  assert.deepEqual(ranges(survivor.anchor), [['right', 0, 6, 'middle']]);

  const kept = reanchorComments(comments, page(body), page(left, { ...right, id: 'body' }),
    { lineage: new Map([['body', ['left', 'body']]]) });
  assert.deepEqual(kept[2].anchor, { kind: 'block', blockId: 'body' });
});

test('plant: duplicate IDs and duplicate or missing lineage destinations cannot redistribute comments', () => {
  const body = paragraph('body', 'keep');
  const comments = [thread('block', body), thread('range', body, 0, 4)];
  assert.throws(() => reanchorComments(comments, page(body), page(body, body)), /unique block IDs/);
  for (const ids of [['body', 'body'], ['body', 'missing'], []]) {
    const result = reanchorComments(comments, page(body), page(body), { lineage: new Map([['body', ids]]) });
    assert.deepEqual(result, [
      { ...comments[0], orphaned: 'block-missing' }, { ...comments[1], orphaned: 'range-missing' },
    ]);
  }
});

test('removed or replaced content preserves review records, resolution, and last-known anchors', () => {
  const body = paragraph('body', 'Review me');
  const comments = [
    thread('open', body, 0, 9), { ...thread('resolved', body), resolved: true }, thread('block', body),
  ];
  const before = page(body);
  const unrelated = paragraph('new', body.text);
  const result = reanchorComments(comments, before, page(unrelated));
  assert.deepEqual(result, [
    { ...comments[0], orphaned: 'range-missing' },
    { ...comments[1], orphaned: 'block-missing' },
    { ...comments[2], orphaned: 'block-missing' },
  ]);
  const returned = reanchorComments(result, page(unrelated), before);
  assert.deepEqual(returned, result);
  returned[0].replies[0].body = 'Changed';
  assert.equal(result[0].replies[0].body, 'Please review this.');
  assert.equal(comments[0].replies[0].body, 'Please review this.');

  const [replaced, block] = reanchorComments(comments, before, page(paragraph('body', 'Different')));
  assert.deepEqual(replaced, { ...comments[0], orphaned: 'range-missing' });
  assert.deepEqual(block, comments[1]);
});

test('a Document Field comment follows edits to live content and retains the exact field path', () => {
  const title = { id: 'head', type: 'heading', heading: 'Static', binding: { field: 'story.title' } };
  /** @type {Parameters<typeof applyBindingOp>[0]} */
  const state = {
    section: page(title), doc: { story: { title: 'Review this' } },
    schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Title' }] },
  };
  const before = projectSectionWithDoc(state.section, state.doc);
  const comments = [thread('text', before.blocks[0], 0, 6), thread('block', before.blocks[0])];
  const { state: next } = applyBindingOp(state, { op: 'set-bound-value', id: title.id, value: 'Please Review this' });
  const after = projectSectionWithDoc(next.section, next.doc);
  const [range, block] = reanchorComments(comments, before, after);
  assert.equal(range.anchor.field, 'story.title');
  assert.deepEqual(ranges(range.anchor), [['head', 7, 13, 'Review']]);
  assert.equal(block.anchor.field, 'story.title');

  const { state: detached } = applyBindingOp(next, { op: 'unbind-field', id: title.id });
  assert.deepEqual(reanchorComments([range, block], after, detached.section), [range, block]);
});

test('plant: a different Document Field with identical text cannot take over a comment', () => {
  const body = paragraph('body', 'Same value', { field: 'hero.title' });
  const before = page(body);
  const after = page(paragraph('body', body.text, { field: 'footer.title' }));
  const comments = [thread('block', body), thread('range', body, 0, 4)];
  for (const result of [
    reanchorComments(comments, before, after),
    projectCommentAnchors(comments, before, 'mail', after).comments,
  ]) {
    assert.deepEqual(result, [
      { ...comments[0], orphaned: 'block-missing' }, { ...comments[1], orphaned: 'range-missing' },
    ]);
  }
});

test('Web, mail, and TUI project independently from canonical comments', () => {
  const body = paragraph('body', 'a useful detail', { field: 'detail' });
  const picture = { id: 'picture', type: 'image' };
  const web = page(body, picture);
  const comments = [thread('text', body, 2, 15), thread('image', picture)];
  const input = structuredClone(comments);
  assert.deepEqual(projectCommentAnchors(comments, web, 'web', web), { surface: 'web', comments });
  const mail = page(picture, paragraph('body', 'Note: a useful detail'));
  const { surface, comments: [mailText, mailBlock] } = projectCommentAnchors(comments, web, 'mail', mail);
  assert.equal(surface, 'mail');
  assert.deepEqual(ranges(mailText.anchor), [['body', 8, 21, 'useful detail']]);
  assert.equal(mailText.anchor.field, 'detail');
  assert.deepEqual(mailBlock, comments[1]);

  const tui = page(paragraph('tail', 'detail'), paragraph('lead', 'a useful '));
  const lineage = new Map([['body', ['lead', 'tail']]]);
  const projected = projectCommentAnchors(comments, web, 'tui', tui, { lineage });
  assert.equal(projected.surface, 'tui');
  assert.deepEqual(ranges(projected.comments[0].anchor),
    [['lead', 2, 9, 'useful '], ['tail', 0, 6, 'detail']]);
  assert.equal(projected.comments[0].anchor.field, 'detail');
  assert.deepEqual(projected.comments[1], { ...comments[1], orphaned: 'block-missing' });
  assert.deepEqual(comments, input);
});

test('plant: ambiguous and omitted surface quotes retain tombstones beside the surviving block anchor', () => {
  const body = paragraph('body', 'left quote right');
  const web = page(body);
  const comments = [thread('range', body, 5, 10), thread('block', body)];
  const contextual = page(paragraph('body', 'quote | left quote right'));
  const live = projectCommentAnchors(comments, web, 'mail', contextual);
  assert.deepEqual(ranges(live.comments[0].anchor), [['body', 13, 18, 'quote']]);
  for (const text of ['quote | quote', 'alternate detail']) {
    const out = projectCommentAnchors(comments, web, 'tui', page(paragraph('body', text)));
    assert.deepEqual(out.comments, [{ ...comments[0], orphaned: 'range-missing' }, comments[1]]);
  }
  assert.deepEqual(projectCommentAnchors(comments, web, 'web', web).comments, comments);
});
