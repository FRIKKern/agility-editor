import assert from 'node:assert/strict';
import test from 'node:test';
import { width, wrap } from './tui-cells.js';

const cases = /** @type {const} */ ([
  ['English', 'one two three four', 8, ['one two', 'three', 'four']],
  ['hyphens', 'a well-formed label', 7, ['a well-', 'formed', 'label']],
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
