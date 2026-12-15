import assert from 'node:assert/strict';
import test from 'node:test';
import { vikja } from '../../scripts/lib/vikja.mjs';
import { editorHistory } from './editor-history.js';
import { editRow, rowWords, isPassage } from '../model/passage.js';
import { validateSection } from '../model/place.js';
import { columns, joinPassages, splitPassage } from '../ops/passage.js';
import { closeGestureRows } from '../ops/remove-block.js';

const stack = () => editorHistory({ local: () => true, core: () => false });
const get = (s, id = 'story') => s.blocks.find(b => b.id === id).text.blocks;

test('cut, columns and join preserve both frames and exact inverses, including an empty paragraph', () => {
  const initial = vikja(), history = stack();
  get(initial).splice(1, 0, { runs: [{ text: '' }] });
  const cut = history.gesture(initial, 'Split', splitPassage(initial, 'story', 3, 'second')).section;
  const ops = closeGestureRows(cut, columns(cut, 'second', 'story'));
  const pair = history.gesture(cut, 'Two columns', ops).section;
  assert.deepEqual(pair.layout.frames.compact, cut.layout.frames.compact);
  const together = history.gesture(pair, 'Join', joinPassages(pair, 'second', 'story', false)).section;
  assert.deepEqual(get(together), get(initial));
  for (const section of [initial, cut, pair, together]) assert.deepEqual(validateSection(section), []);
  assert.deepEqual(history.undo(together).section, pair);
  assert.deepEqual(history.undo(pair).section, cut);
  assert.deepEqual(history.undo(cut).section, initial);
  assert.deepEqual(history.redo(initial).section, cut);
  assert.deepEqual(history.redo(cut).section, pair);
  assert.deepEqual(history.redo(pair).section, together);
});

test('join before takes the full source in order and ignores bound or unsupported targets', () => {
  const s = vikja(), h = stack();
  const cut = h.gesture(s, 'Split', splitPassage(s, 'story', 2, 'second')).section;
  const reversed = h.gesture(cut, 'Join', joinPassages(cut, 'second', 'story', true)).section;
  assert.deepEqual(get(reversed), [...get(s).slice(2), ...get(s).slice(0, 2)]);
  assert.deepEqual(joinPassages(cut, 'second', 'h1', true), []);
  assert.deepEqual(joinPassages(cut, 'second', 'second', true), []);
  cut.blocks.find(b => b.id === 'story').binding = { field: 'copy' };
  assert.deepEqual(joinPassages(cut, 'second', 'story', false), []);
  assert.deepEqual(splitPassage(cut, 'story', 1, 'third'), []);
});

test('typing remaps marked runs, including text inside a link and at its boundary', () => {
  const [, , breakfast, quay] = get(vikja());
  const change = editRow(breakfast, rowWords(breakfast).replace('eight', 'nine'));
  assert.deepEqual(change.runs[0], breakfast.runs[0]);
  const original = rowWords(change);
  const longer = [...' Come in.'].reduce((row, ch) => editRow(row, rowWords(row) + ch), change);
  assert.equal(rowWords(longer), original + ' Come in.');
  assert.equal(longer.runs.length, change.runs.length);
  assert.equal(rowWords(change), original);
  const link = editRow(quay, rowWords(quay).replace('walk', 'walk out'));
  assert.deepEqual(link.runs[1], { text: 'walk out to the quay', href: '#visit' });
  const after = editRow(link, rowWords(link).replace('.', ' today.'));
  assert.deepEqual(after.runs[1], link.runs[1]);
  assert.equal(isPassage({ type: 'passage', blocks: [{ runs: [{ text: 'x', href: 'data:,no' }] }] }), false);
});
