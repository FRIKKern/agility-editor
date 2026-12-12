import assert from 'node:assert/strict';
import test from 'node:test';
import { tuiCellWidth, wrapTuiText } from './tui-wrap.js';

test('measures terminal cells for narrow, wide, combining, and emoji graphemes', () => {
  const samples = /** @type {const} */ ([
    ['', 0], ['abcd', 4], ['α─…', 3], ['é e\u0301', 3], ['\u0301\u200d', 0],
    ['界。Ａ', 6], ['\u{20000}\u{1b000}', 4], ['\u3000', 2], ['각 각', 5],
    ['👩🏽‍💻🇳🇴1️⃣', 6], ['\u2764\ufe0e \u2764\ufe0f', 4], ['a\r\n界界\u2028b', 4],
  ]);
  for (const [text, cells] of samples) assert.equal(tuiCellWidth(text), cells, text);
});

test('strips CSI, control strings and escapes without leaking their payloads', () => {
  const text = [
    'a\x1b[31mb\x9b0m', '\x1b]8;;/hidden\x1b\\c\x1b]8;;\x07',
    '\x9dhidden\x9cd\x1bPhidden\x1b\\', '\x1bXhidden\x1b\\e\x98hidden\x9c',
    '\x1b^hidden\x1b\\f\x9fhidden\x9c', '\x1b_hidden\x1b\\g\x90hidden\x9c',
    '\x1b(Bh\x1b[3\x001m', '\x00\x08\x7f\u202e\u2066i\x1b[',
  ].join('');
  assert.deepEqual(wrapTuiText(text, { maxColumns: 5 }), { lines: ['abcde', 'fghi'], truncated: false });
  assert.equal(tuiCellWidth(text), 9);
  assert.deepEqual(wrapTuiText('left\x1b]unfinished\nsecret', { maxColumns: 9 }).lines, ['left']);
  assert.deepEqual(wrapTuiText('a\x1bPdiscard\x18b\x1b]discard\x1ac', { maxColumns: 5 }).lines, ['abc']);
  assert.deepEqual(wrapTuiText('a\ud800b', { maxColumns: 3 }).lines, ['a\ufffdb']);
});

test('wraps at word boundaries, folds breakable gaps, and preserves hard and blank lines', () => {
  const text = '  alpha\t beta\u2003gamma\u3000delta\r\n\r\nlast\u2028line\u2029';
  assert.deepEqual(wrapTuiText(text, { maxColumns: 10 }).lines,
    ['alpha beta', 'gamma', 'delta', '', 'last', 'line', '']);
  assert.deepEqual(wrapTuiText('ab c\u00a0d ef', { maxColumns: 5 }).lines, ['ab', 'c\u00a0d', 'ef']);
  assert.deepEqual(wrapTuiText(['one', 'two\nthree', '', 'four'], { maxColumns: 12 }).lines,
    ['one', 'two', 'three', '', 'four']);
  assert.deepEqual(wrapTuiText('', { maxColumns: 8 }).lines, ['']);
  assert.deepEqual(wrapTuiText([], { maxColumns: 8 }).lines, []);
});

test('splits an oversized URL at exact cell boundaries and reuses the final fragment', () => {
  const url = '/abcdef/1234567';
  assert.deepEqual(wrapTuiText(`go ${url} ok`, { maxColumns: 6 }).lines, ['go', '/abcde', 'f/1234', '567 ok']);
  assert.deepEqual(wrapTuiText('a 123456 next', { maxColumns: 6 }).lines, ['a', '123456', 'next']);
});

test('hard breaks preserve marks, Hangul, regional pairs and emoji ZWJ clusters', () => {
  const accent = 'e\u0301';
  const developer = '👩🏽‍💻';
  assert.deepEqual(wrapTuiText(`A界${developer}${accent}🇳🇴B`, { maxColumns: 3 }).lines,
    ['A界', developer + accent, '🇳🇴B']);
  assert.deepEqual(wrapTuiText('각각', { maxColumns: 2 }).lines, ['각', '각']);
  assert.deepEqual(wrapTuiText(' \u0301a', { maxColumns: 1 }).lines, [' \u0301', 'a']);
  assert.deepEqual(wrapTuiText('>\u0301abc', { maxColumns: 1 }).lines, ['>\u0301', 'a', 'b', 'c']);
  assert.deepEqual(wrapTuiText(`A界${developer}${accent}`, { maxColumns: 1 }),
    { lines: ['A', '…', '…', accent], truncated: true });
});

test('hangs unordered and ordered list markers and repeats nested quote prefixes', () => {
  const prose = ['- one two three', '12) one two three', '• one two three', '> > - one two three', '> four five six'];
  assert.deepEqual(wrapTuiText(prose, { maxColumns: 11 }).lines, [
    '- one two', '  three', '12) one two', '    three', '• one two', '  three',
    '> > - one', '> >   two', '> >   three', '> four five', '> six',
  ]);
  assert.deepEqual(wrapTuiText('>\n*\n2.', { maxColumns: 5 }).lines, ['>', '*', '2.']);
});

test('uses a supplied marker and extra hanging indent in cells', () => {
  const result = wrapTuiText('one two three', { maxColumns: 11, prefix: '\x1b[1m界\x1b[0m', hangingIndent: 2 });
  assert.deepEqual(result.lines, ['界 one two', '     three']);
  assert.deepEqual(wrapTuiText('one two three', { maxColumns: 8, hangingIndent: 2 }).lines, ['one two', '  three']);
  assert.deepEqual(wrapTuiText('> - 界界', { maxColumns: 2 }), { lines: ['界', '界'], truncated: false });
  assert.deepEqual(wrapTuiText('a b', { maxColumns: 1, prefix: '界', hangingIndent: 4 }).lines, ['a', 'b']);
});

test('aligns the complete row in cells and floors the center padding', () => {
  const text = ['界', 'a', '👩🏽‍💻e\u0301', '', '- z'];
  assert.deepEqual(wrapTuiText(text, { maxColumns: 6, align: 'left' }).lines, ['界', 'a', '👩🏽‍💻e\u0301', '', '- z']);
  assert.deepEqual(wrapTuiText(text, { maxColumns: 6, align: 'center' }).lines,
    ['  界', '  a', ' 👩🏽‍💻e\u0301', '', ' - z']);
  assert.deepEqual(wrapTuiText(text, { maxColumns: 6, align: 'right' }).lines,
    ['    界', '     a', '   👩🏽‍💻e\u0301', '', '   - z']);
  assert.deepEqual(wrapTuiText('\ufe0e🏿Q', { maxColumns: 6, align: 'right' }).lines, ['    \ufe0e🏿Q']);
});

test('only elides omitted rows and fits the final ellipsis before alignment', () => {
  const wrap = (text, options) => wrapTuiText(text, { maxColumns: 5, maxLines: 1, ...options });
  assert.deepEqual(wrap('界界'), { lines: ['界界'], truncated: false });
  assert.deepEqual(wrap('界界\nmore'), { lines: ['界界…'], truncated: true });
  assert.deepEqual(wrap('abcd界'), { lines: ['abcd…'], truncated: true });
  assert.deepEqual(wrap('ab 界 next', { align: 'right' }), { lines: ['  ab…'], truncated: true });
  assert.deepEqual(wrap('> 👩🏽‍💻 X', { maxColumns: 4 }), { lines: ['> …'], truncated: true });
  assert.deepEqual(wrap('界界', { maxColumns: 1 }), { lines: ['…'], truncated: true });
  assert.deepEqual(wrap('', { maxLines: 0 }), { lines: [], truncated: true });
  assert.deepEqual(wrap([], { maxLines: 0 }), { lines: [], truncated: false });
});

test('keeps all rendered rows within the budget across narrow widths and alignment modes', () => {
  const text = ['> > 20) 界👩🏽‍💻alone 각', 'e\u0301e\u0301\u0301 🇳🇴1️⃣──', '  \u0301©\ufe0f', ''];
  for (const align of /** @type {const} */ (['left', 'center', 'right'])) {
    for (let maxColumns = 1; maxColumns < 20; maxColumns++) {
      for (const maxLines of [undefined, 1, 4]) {
        const plan = wrapTuiText(text, { maxColumns, maxLines, align, prefix: '界', hangingIndent: 3 });
        assert.ok(maxLines === undefined || plan.lines.length <= maxLines);
        for (const line of plan.lines) {
          assert.ok(tuiCellWidth(line) <= maxColumns, JSON.stringify({ line, maxColumns }));
        }
      }
    }
  }
});

test('returns fresh frozen results without retaining input containers', () => {
  const input = ['one two'];
  const options = { maxColumns: 7 };
  const result = wrapTuiText(input, options);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.lines));
  assert.notEqual(result.lines, wrapTuiText(input, options).lines);
  input[0] = 'changed';
  options.maxColumns = 1;
  assert.deepEqual(result, { lines: ['one two'], truncated: false });
  assert.ok(Object.isFrozen(wrapTuiText([], options).lines));
});

test('reads only own option data and refuses getters without invoking them', () => {
  let reads = 0;
  for (const key of ['maxColumns', 'maxLines', 'hangingIndent', 'align', 'prefix']) {
    const options = Object.defineProperty({ maxColumns: 8 }, key, { get() { reads++; return 1; } });
    assert.throws(() => wrapTuiText('word', options), TypeError);
  }
  const traps = new Proxy(/** @type {const} */ ({ maxColumns: 8, align: 'right' }), {
    get() { reads++; throw new Error('option read'); },
  });
  assert.deepEqual(wrapTuiText('word', traps).lines, ['    word']);
  assert.equal(reads, 0);
});

test('accepts null-prototype records and ignores inherited options', () => {
  let reads = 0;
  const inherited = Object.create({ get maxColumns() { reads++; return 8; } });
  assert.throws(() => wrapTuiText('word', inherited), TypeError);
  const noPrototype = Object.assign(Object.create(null), { maxColumns: 6, align: 'right' });
  assert.deepEqual(wrapTuiText('word', noPrototype).lines, ['  word']);
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'maxLines');
  Object.defineProperty(Object.prototype, 'maxLines', { configurable: true, get() { reads++; return 0; } });
  try {
    assert.deepEqual(wrapTuiText('one two', { maxColumns: 3 }).lines, ['one', 'two']);
  } finally {
    if (previous) Object.defineProperty(Object.prototype, 'maxLines', previous);
    else Reflect.deleteProperty(Object.prototype, 'maxLines');
  }
  assert.equal(reads, 0);
});

test('rejects sparse and accessor lists, even beyond the output limit', () => {
  let reads = 0;
  const sparse = ['word'];
  sparse.length = 2;
  const getter = Object.defineProperty(['word', 'tail'], 1, { get() { reads++; return 'tail'; } });
  const prototype = Object.create(Array.prototype, { 1: { get() { reads++; return 'inherited'; } } });
  const inherited = Object.setPrototypeOf(sparse.slice(), prototype);
  const trapped = new Proxy(['word'], { get() { reads++; throw new Error('list read'); } });
  const options = { maxColumns: 8, maxLines: 0 };
  for (const list of [sparse, getter, inherited]) assert.throws(() => wrapTuiText(list, options), TypeError);
  assert.deepEqual(wrapTuiText(trapped, { ...options, maxLines: 1 }).lines, ['word']);
  assert.equal(reads, 0);
});

test('rejects invalid values without coercion', () => {
  const options = { maxColumns: 8 };
  const coercion = { [Symbol.toPrimitive]() { throw new Error('unexpected coercion'); } };
  for (const source of [undefined, null, ['word', coercion], new String('word')]) {
    assert.throws(() => wrapTuiText(/** @type {string} */ (source), options), TypeError);
  }
  for (const width of [0, -1, 2.5, 65536, Infinity, NaN, '8', coercion]) {
    assert.throws(() => wrapTuiText('word', { maxColumns: /** @type {number} */ (width) }), RangeError);
  }
  assert.throws(() => wrapTuiText('word', { ...options, maxLines: -1 }), RangeError);
  assert.throws(() => wrapTuiText('word', { ...options, hangingIndent: 1.5 }), RangeError);
  assert.throws(() => wrapTuiText('word', { ...options, align: /** @type {'left'} */ ('start') }), TypeError);
  assert.throws(() => wrapTuiText('word', { ...options, prefix: /** @type {string} */ (null) }), TypeError);
  assert.throws(() => tuiCellWidth(/** @type {string} */ (/** @type {unknown} */ (coercion))), TypeError);
});
