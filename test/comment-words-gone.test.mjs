import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createCommentsPanel } from '../src/chrome/comments-panel.js';
import { createCommentAnchor, reanchorComments } from '../src/ops/comment-anchors.js';

const page = text => ({ blocks: [{ id: 'p', type: 'paragraph', text }] });
const note = (on, start, end) => ({ id: String(start), anchor: createCommentAnchor(on.blocks[0], { start, end }) });

for (const [old, next] of [
  ['😀', '😐'], ['😀', '🈀'], ['👍🏽', '👍🏻'], ['👍🏽', '👋🏽'],
  ['👩‍👧', '👩‍👦'], ['👩‍👧', '👨‍👧'], ['🇳🇴', '🇳🇿'], ['🇳🇴', '🇷🇴'],
  ['✈\uFE0F', '✈\uFE0E'], ['✈\uFE0F', '☀\uFE0F'], ['e\u0301', 'e\u0300'], ['e\u0301', 'a\u0301'],
  ['👍', '👍🏽'], ['👧', '👩‍👧'],
]) test(`a comment on ${old} loses its text when replaced by ${next}, its neighbours stay`, () => {
  const before = page(`Tea ${old} now`), after = page(`Tea ${next} now`);
  const end = 4 + old.length, at = 4 + next.length;
  const notes = [note(before, 0, 3), note(before, 4, end), note(before, end + 1, end + 4)];
  const edits = new Map([['p', [{ start: 4, end, text: next }]]]);
  const exact = reanchorComments(notes, before, after, { edits });
  assert.deepEqual(exact, [note(after, 0, 3), { ...notes[1], orphaned: 'range-missing' },
    { ...notes[2], anchor: note(after, at + 1, at + 4).anchor }]);
  assert.deepEqual(reanchorComments(notes, before, after), exact);
});

test('a whole word still matches between two changes', () => {
  const before = page('Hot tea now'), after = page('Cold tea later');
  const [moved] = reanchorComments([note(before, 4, 7)], before, after);
  assert.deepEqual(moved, { id: '4', anchor: note(after, 5, 8).anchor });
});

for (const removed of ['text', 'block']) test(`the panel says only the ${removed} was removed`, t => {
  const { window } = new JSDOM();
  t.after(() => window.close());
  const before = page('Green tea'), section = removed === 'text' ? page('Green') : { blocks: [] };
  const tea = note(before, 6, 9);
  const notes = [tea, { ...tea, id: 'other', resolved: true }];
  const { panel, sync } = createCommentsPanel(window.document);
  const message = `Original ${removed} was removed.`;
  for (const wrap of [s => s, s => ({ blocks: [{ id: 's', type: 'section', ...s }] })]) {
    const shown = wrap(section);
    const comments = reanchorComments(notes, wrap(before), shown);
    sync({ section: shown, comments, filter: 'all' });
    const statuses = panel.querySelectorAll('li p:not([hidden]):last-of-type');
    assert.deepEqual([...statuses].map(p => p.textContent), [message, `Resolved · ${message}`]);
  }
});
