import assert from 'node:assert/strict';
import test from 'node:test';
import { INDENT, QUOTE_RULE, RULE } from './tui-callout.js';
import { paneDetail, renderTuiFrame, validateTuiFrame } from './tui-render.js';

const TITLE = 'Take note';
const BODY = Array(4).fill('A detail worth stopping for keeps its rule down every row it wraps onto.').join(' ');
const callout = { id: 'c', type: 'callout', title: TITLE,
  block: { id: 'c', type: 'callout', title: TITLE, text: BODY } };
const plain = { id: 'p', type: 'paragraph', title: 'Plain words' };
/** A pane row at the pane's one indent; the focused pane's sides are heavy. */
const asciiRow = (content, cols = 80, side = '│') =>
  `${side} ${(content && INDENT + content).padEnd(cols - 4)} ${side}`;
const focusRow = (content, cols = 80) => asciiRow(content, cols, '┃');

/** Each pane's rows, without the frame and the pane's one indent. @param {string} frame */
const panes = (frame) => frame.split(/\n?[└┗][─━]+[┘┛]\n?/u).filter(Boolean)
  .map((pane) => pane.split('\n').slice(1).map((line) => line.slice(2, -2).trimEnd().replace(INDENT, '')));

for (const cols of [80, 100, 120]) {
  test(`a callout pane leads its title, gap and body rows with a rule at ${cols} columns`, () => {
    const frame = renderTuiFrame([callout, plain], { cols });
    assert.ok(frame.split('\n').every((line) => [...line].length === cols), 'every line fills the width');
    const [note, other] = panes(frame);
    assert.deepEqual(note.slice(0, 2), [RULE + TITLE, RULE.trimEnd()]);
    const body = note.slice(2);
    assert.ok(body.length > 1 && body.every((row) => row.startsWith(RULE)), 'the body wraps under the rule');
    assert.deepEqual(other, ['Plain words'], 'other panes start at the same indent, without the rule');
    assert.deepEqual(validateTuiFrame(frame, cols,
      { blocks: [{ id: 'c', type: 'callout', label: TITLE, detail: [BODY] },
        { id: 'p', type: 'paragraph', label: 'Plain words', detail: [] }] }), []);
  });
}

test('a callout with no title rules its one paragraph, with no gap row', () => {
  const bare = { id: 'c', type: 'callout', title: 'Body only', block: { id: 'c', type: 'callout', text: 'Body only' } };
  assert.deepEqual(panes(renderTuiFrame([bare], { cols: 80 }))[0],
    [RULE + 'Body only']);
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
    [frame.replace(/┃ {3}▌ +┃/u, (row) => row.replace('▌', ' ')), 'c'],
    [frame.replace(INDENT + plain.title, RULE + plain.title), 'p'],
  ];
  for (const [text, id] of plants) {
    assert.notEqual(text, frame);
    assert.deepEqual(validateTuiFrame(text, cols, spec).map(({ path }) => path), [id]);
  }
});

test('a callout pane draws its body under its title, a quote pane its attribution under its text, each ruled', () => {
  const callout = { id: 'note', type: 'callout', title: 'Take note',
    block: { id: 'note', type: 'callout', title: 'Take note', text: 'Add a key detail.' } };
  const quote = { id: 'q', type: 'quote', title: 'Good tools stay out of the way.',
    block: { id: 'q', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' } };
  const frame = renderTuiFrame([callout, quote], { cols: 60 });
  const row = (content) => asciiRow(content, 60), rule = '─'.repeat(58);
  assert.equal(frame, [
    `┏${'━'.repeat(58)}┓`, focusRow('▌ Take note', 60), focusRow('▌', 60),
    focusRow('▌ Add a key detail.', 60), `┗${'━'.repeat(58)}┛`,
    `┌${rule}┐`, row(`${QUOTE_RULE}Good tools stay out of the way.`), row(QUOTE_RULE.trimEnd()),
    row(`${QUOTE_RULE}— A designer`), `└${rule}┘`,
  ].join('\n'));
  const note = { id: 'note', type: 'callout' };
  const said = { id: 'q', type: 'quote' };
  const detail = [{ ...note, detail: ['Add a key detail.'] }, { ...said, detail: ['— A designer'] }];
  assert.deepEqual(validateTuiFrame(frame, 60, { blocks: detail }), []);
  assert.deepEqual(validateTuiFrame(frame, 60, { blocks: [note, said] }), [], 'detail is optional');
  assert.notDeepEqual(validateTuiFrame(frame.replaceAll(QUOTE_RULE, '  '), 60, { blocks: detail }), [],
    'a quote pane that loses its rule fails');
});

test('a pane that drops a callout body or a quote attribution fails its expected detail', () => {
  const quote = { id: 'q', type: 'quote', title: 'Words', block: { id: 'q', type: 'quote', text: 'Words' } };
  const dropped = renderTuiFrame([quote], { cols: 60 });
  assert.deepEqual(validateTuiFrame(dropped, 60, { blocks: [{ id: 'q', detail: ['— A designer'] }] })
    .map(({ code, path }) => `${code}:${path}`), ['detail:q']);
  const long = 'A body long enough to wrap onto a second row of this narrow pane, kept whole.';
  const callout = { id: 'c', type: 'callout', title: 'T', block: { id: 'c', type: 'callout', title: 'T', text: long } };
  const wrapped = renderTuiFrame([callout], { cols: 40 });
  assert.deepEqual(validateTuiFrame(wrapped, 40, { blocks: [{ id: 'c', type: 'callout', detail: [long] }] }), [],
    'read back whole');
  assert.deepEqual(validateTuiFrame(dropped, 60, { blocks: [{ id: 'q', detail: /** @type {any} */ ('not a list') }] })
    .map(({ code }) => code), ['spec']);
});

test('a callout with no title, or whose label is its body, repeats nothing', () => {
  const block = { id: 'c', type: 'callout', text: 'Only a body' };
  assert.deepEqual(paneDetail({ id: 'c', title: 'Only a body', block }), []);
  const titled = { ...block, title: 'Heads up' };
  assert.deepEqual(paneDetail({ id: 'c', title: 'Only a body', block: titled }), ['Heads up']);
  assert.deepEqual(paneDetail({ id: 'p', title: 'x', block: { id: 'p', type: 'paragraph', text: 'y' } }), []);
});
