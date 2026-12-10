import assert from 'node:assert/strict';
import test from 'node:test';
import { width, wrap } from './tui-cells.js';
import { renderTuiFrame, validateTuiFrame } from './tui-render.js';

const cases = /** @type {const} */ ([
  ['English', 'one two three four', 8, ['one two', 'three', 'four']],
  ['hyphens', 'a well-formed label', 7, ['a well-', 'formed', 'label']],
  ['a date', 'as of 2026-12-10', 10, ['as of', '2026-12-10']],
  ['an oversized date', '2026-12-10', 5, ['2026-', '12-10']],
  ['a date after words', 'as of 2026-12-10', 13, ['as of', '2026-12-10']],
  ['non-ASCII digits', 'see ١٠‐٢٠', 7, ['see', '١٠‐٢٠']],
  ['a zero-width space', 'alpha\u200bbeta', 6, ['alpha', 'beta']],
  ['a zero-width space without wrapping', 'alpha\u200bbeta', 9, ['alphabeta']],
  ['a soft hyphen', 'co\u00adoperate', 7, ['co-', 'operate']],
  ['a soft hyphen without wrapping', 'co\u00adoperate', 9, ['cooperate']],
  ['a soft hyphen with no room for the hyphen', 'abcd\u00adefg', 4, ['abc', 'defg']],
  ['the latest fitting soft hyphen', 'ab\u00adcd\u00adef', 4, ['ab-', 'cdef']],
  ['en and em dashes', 'one–two—three', 5, ['one–', 'two—', 'three']],
  ['an ideographic space', '東京\u3000大阪', 6, ['東京', '大阪']],
  ['an ideographic space that fits', '東京\u3000大阪', 10, ['東京\u3000大阪']],
  ['a long URL', 'go https://example.test/abcdefghij now', 10,
    ['go', 'https://ex', 'ample.test', '/abcdefghi', 'j now']],
  ['CJK', '前書き「東京」、大阪', 6, ['前書き', '「東', '京」、', '大阪']],
  ['emoji', 'see 👩🏽‍💻 now', 5, ['see', '👩🏽‍💻', 'now']],
  ['combining marks', 'a cafe\u0301 ok', 4, ['a', 'cafe\u0301', 'ok']],
  ['an oversized word', 'ab abcdefghij ok', 5, ['ab', 'abcde', 'fghij', 'ok']],
]);

for (const [name, text, cols, expected] of cases) {
  test(`wraps ${name} in terminal cells`, () => {
    const rows = wrap(text, cols);
    assert.deepEqual(rows, expected);
    assert.ok(rows.every((row) => width(row) <= cols && row === row.trim()));
  });
}

test('renders and checks a pane with discretionary breaks', () => {
  const cols = 13, label = 'co\u00adoperate\u200bnow';
  const frame = renderTuiFrame([{ id: 'p', title: label }], { cols });
  assert.deepEqual(frame.split('\n').slice(1, -1).map((row) => row.slice(1, -1).trim()), ['co-', 'operate', 'now']);
  assert.deepEqual(validateTuiFrame(frame, cols, { blocks: [{ id: 'p', label }] }), []);
});
