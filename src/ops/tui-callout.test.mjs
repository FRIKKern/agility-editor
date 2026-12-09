import assert from 'node:assert/strict';
import test from 'node:test';
import { INDENT, RULE } from './tui-callout.js';
import { renderTuiFrame, validateTuiFrame } from './tui-render.js';

const TITLE = 'Take note';
const BODY = Array(4).fill('A detail worth stopping for keeps its rule down every row it wraps onto.').join(' ');
const callout = { id: 'c', type: 'callout', title: TITLE,
  block: { id: 'c', type: 'callout', title: TITLE, text: BODY } };
const plain = { id: 'p', type: 'paragraph', title: 'Plain words' };

/** Each pane's rows, without the frame. @param {string} frame */
const panes = (frame) => frame.split(/\n?└─+┘\n?/u).filter(Boolean)
  .map((pane) => pane.split('\n').slice(1).map((line) => line.slice(2, -2).trimEnd()));

for (const cols of [80, 100, 120]) {
  test(`a callout pane leads its title, gap and body rows with a rule at ${cols} columns`, () => {
    const frame = renderTuiFrame([callout, plain], { cols });
    assert.ok(frame.split('\n').every((line) => [...line].length === cols), 'every line fills the width');
    const [note, other] = panes(frame);
    assert.deepEqual(note.slice(0, 4), ['data-block-id="c"', '[focus]', RULE + TITLE, RULE.trimEnd()]);
    const body = note.slice(4);
    assert.ok(body.length > 1 && body.every((row) => row.startsWith(RULE)), 'the body wraps under the rule');
    assert.deepEqual(other, ['data-block-id="p"', '  Plain words'], 'other panes keep their plain indent');
    assert.deepEqual(validateTuiFrame(frame, cols,
      { blocks: [{ id: 'c', type: 'callout', label: TITLE, detail: [BODY] },
        { id: 'p', type: 'paragraph', label: 'Plain words', detail: [] }] }), []);
  });
}

test('a callout with no title rules its one paragraph, with no gap row', () => {
  const bare = { id: 'c', type: 'callout', title: 'Body only', block: { id: 'c', type: 'callout', text: 'Body only' } };
  assert.deepEqual(panes(renderTuiFrame([bare], { cols: 80 }))[0],
    ['data-block-id="c"', '[focus]', RULE + 'Body only']);
});

test('a ruled pane that drops its body still fails its expected detail', () => {
  const dropped = { ...callout, block: { ...callout.block, text: '' } };
  assert.deepEqual(validateTuiFrame(renderTuiFrame([dropped], { cols: 80 }), 80,
    { blocks: [{ id: 'c', type: 'callout', detail: [BODY] }] }).map(({ code }) => code), ['detail']);
});

test('terminal validation checks the lead on callout words and gaps and on ordinary pane words', () => {
  const cols = 80;
  const frame = renderTuiFrame([callout, plain], { cols });
  const spec = { blocks: [{ id: 'c', type: 'callout', label: TITLE, detail: [BODY] },
    { id: 'p', type: 'paragraph', label: plain.title }] };
  const plants = [
    [frame.replace(RULE + TITLE, INDENT + TITLE), 'c'],
    [frame.replace(RULE + 'A detail', INDENT + 'A detail'), 'c'],
    [frame.replace(/│ ▌ +│/u, (row) => row.replace('▌', ' ')), 'c'],
    [frame.replace(INDENT + plain.title, RULE + plain.title), 'p'],
  ];
  for (const [text, id] of plants) {
    assert.notEqual(text, frame);
    assert.deepEqual(validateTuiFrame(text, cols, spec).map(({ path }) => path), [id]);
  }
});
