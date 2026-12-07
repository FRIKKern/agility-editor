import assert from 'node:assert/strict';
import test from 'node:test';
import { measureCellWidth, renderTuiFrameChrome, selectBorderCharset } from './tui-chrome.js';

test('selects fixed one-cell border and focus glyphs from explicit options', () => {
  const defaults = selectBorderCharset();
  assert.deepEqual(defaults, {
    topLeft: '┌', topRight: '┐', bottomLeft: '└', bottomRight: '┘', horizontal: '─', vertical: '│',
    leftTee: '├', rightTee: '┤',
  });
  assert.ok(Object.isFrozen(defaults));
  for (const unicode of [true, false]) {
    const normal = selectBorderCharset({ unicode });
    const focused = selectBorderCharset({ unicode, focused: true });
    assert.notEqual(normal.horizontal, focused.horizontal);
    assert.notEqual(normal.vertical, focused.vertical);
    for (const glyph of [...Object.values(normal), ...Object.values(focused)]) {
      assert.equal(measureCellWidth(glyph), 1);
      if (!unicode) assert.match(glyph, /^[!-~]$/u);
    }
  }
});

test('draws the Unicode frame, gutter, focus and status at a fixed width', () => {
  const lines = Object.freeze(['menu', '界🙂']);
  const opts = Object.freeze({ cols: 10, focused: true, status: '  Ready\n now  ' });
  const expected = [
    '┏━━━━━━━━┓',
    '┃ menu   ┃',
    '┃ 界🙂   ┃',
    '┣━━━━━━━━┫',
    '┃ Ready  ┃',
    '┗━━━━━━━━┛',
  ];
  assert.deepEqual(renderTuiFrameChrome(lines, opts).split('\n'), expected);
  assert.equal(renderTuiFrameChrome(lines, opts), expected.join('\n'));
  for (const line of expected) assert.equal(measureCellWidth(line), 10);
  assert.deepEqual(lines, ['menu', '界🙂']);
  assert.deepEqual(opts, { cols: 10, focused: true, status: '  Ready\n now  ' });
});

test('renders ASCII-only borders and focus, with or without Unicode content', () => {
  const opts = { cols: 8, unicode: false, status: 'OK' };
  const ascii = renderTuiFrameChrome(['txt'], opts);
  assert.equal(ascii, '+------+\n| txt  |\n+------+\n| OK   |\n+------+');
  assert.match(ascii, /^[\x20-\x7e\n]+$/u);
  assert.equal(renderTuiFrameChrome(['界'], { ...opts, focused: true }),
    '+======+\n! 界   !\n+======+\n! OK   !\n+======+');
});

test('measures ASCII, narrow symbols, CJK, combining text and supplementary code points', () => {
  /** @type {[string, number][]} */
  const cases = [
    ['', 0], ['A z~', 4], ['界語한カＡ　', 12], ['ｶ·Ω㉈〿', 5], ['한', 2],
    ['e\u0301', 1], ['\u0301\u200b\x1b\r\n', 0], ['𠀀𝄞', 3], ['X🙂Y', 4],
    ['🇳🇴👩🏽‍💻👨‍👩‍👧‍👦', 6], ['1️⃣1⃣', 4], ['✈︎✈️', 3],
  ];
  for (const [text, cells] of cases) assert.equal(measureCellWidth(text), cells, JSON.stringify(text));
});

test('clips to the longest whole-grapheme prefix and pads by cells', () => {
  const lines = ['A🙂Z', '𠀀A🙂Z', 'e\u0301👩🏽‍💻Z', 'AB界Z', '𝄞Z', 'A👩🏽‍💻Z'];
  const frame = renderTuiFrameChrome(lines, { cols: 7, status: '界🙂Z' }).split('\n');
  assert.deepEqual(frame.slice(1, -1), [
    '│ A🙂 │', '│ 𠀀A │', '│ e\u0301👩🏽‍💻 │', '│ AB  │', '│ 𝄞Z  │', '│ A👩🏽‍💻 │',
    '├─────┤', '│ 界  │',
  ]);
  for (const line of frame) assert.equal(measureCellWidth(line), 7);
  assert.equal(renderTuiFrameChrome(['🙂x'], { cols: 5 }).split('\n')[1], '│   │');
  assert.ok(frame.every((line) => !/\p{Cs}/u.test(line)));
});

test('keeps each content and status entry on a single printable line', () => {
  const result = renderTuiFrameChrome(['a\r\nb\x1b[2J\u202e\ud800'], { cols: 16, status: '\tOK\u2028yes\x00' });
  assert.deepEqual(result.split('\n'), [
    '┌──────────────┐',
    '│ a b [2J �    │',
    '├──────────────┤',
    '│ OK yes       │',
    '└──────────────┘',
  ]);
  assert.doesNotMatch(result, /[\x00-\x09\x0b-\x1f\u2028\u202e]/u);
});

test('draws minimal and empty frames with stable dimensions', () => {
  assert.equal(renderTuiFrameChrome([], { cols: 4 }), '┌──┐\n└──┘');
  assert.equal(renderTuiFrameChrome([], { cols: 4, status: 'wide' }), '┌──┐\n│  │\n└──┘');
  assert.equal(renderTuiFrameChrome(['A'], { cols: 4, status: '' }), '┌──┐\n│  │\n├──┤\n│  │\n└──┘');
  assert.ok(renderTuiFrameChrome(['default']).split('\n').every((line) => measureCellWidth(line) === 80));
});

test('rejects accessors on frame options, border options and content indices', () => {
  let accessed = 0;
  const getter = () => { accessed++; return 'unexpected'; };
  for (const key of ['cols', 'status', 'focused', 'unicode']) {
    const opts = Object.defineProperty({}, key, { get: getter });
    assert.throws(() => renderTuiFrameChrome([], opts), /must be a data property/u);
    if (key === 'focused' || key === 'unicode') assert.throws(() => selectBorderCharset(opts), TypeError);
  }
  const lines = Object.defineProperty([], '0', { get: getter });
  assert.throws(() => renderTuiFrameChrome(lines), /must be a data property/u);
  const opts = Object.defineProperty({}, 'status', { set: getter });
  assert.throws(() => renderTuiFrameChrome([], opts), /must be a data property/u);
  const inherited = Object.create(Object.defineProperty({}, 'unicode', { get: getter }));
  assert.throws(() => selectBorderCharset(inherited), /data record/u);
  assert.equal(accessed, 0);
});

test('validates input types without coercion or inherited array entries', () => {
  const value = /** @type {any} */ ({ toString() { throw new Error('coerced'); } });
  const sparse = Array(1);
  Object.setPrototypeOf(sparse, { 0: 'inherited' });
  assert.throws(() => renderTuiFrameChrome(sparse), /frame line 0 must be a string/u);
  for (const cols of /** @type {any[]} */ ([0, 3, 4.5, Infinity, '8', value])) {
    assert.throws(() => renderTuiFrameChrome([], { cols }), RangeError);
  }
  assert.throws(() => renderTuiFrameChrome([], { status: value }), /status must be a string/u);
  assert.throws(() => renderTuiFrameChrome([value]), /frame line 0 must be a string/u);
  assert.throws(() => selectBorderCharset({ unicode: value }), /unicode must be a boolean/u);
  assert.throws(() => selectBorderCharset({ focused: value }), /focused must be a boolean/u);
  assert.throws(() => measureCellWidth(value), /cell text must be a string/u);
});
