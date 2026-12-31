import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { FieldFormatError, formatFieldValue as format } from './field-format.js';
import { FIELD_PRESETS } from './field-presets.js';

/** @type {import('./field-format.js').Surface[]} */
const surfaces = ['web', 'email', 'tui'];
/** @typedef {import('./field-format.js').FieldFormat} FieldFormat */
/** @param {unknown} value @param {FieldFormat} config */
const across = (value, config) => surfaces.map((surface) => format(value, config, surface));
const repeated = (value) => [value, value, value];
const missing = ['—', '—', '-'];
const number = /** @type {const} */ ({ type: 'number' });
const money = /** @type {const} */ ({ type: 'currency' });
const rich = /** @type {const} */ ({ type: 'rich-text' });
const link = /** @type {const} */ ({ type: 'url' });

test('formats dates by surface', () => {
  assert.deepEqual(across('2000-02-29', { type: 'date' }), ['Feb 29, 2000', '29 Feb 2000', '2000-02-29']);
  assert.deepEqual(across('0001-01-02', { type: 'date' }), ['Jan 2, 0001', '2 Jan 0001', '0001-01-02']);
});

test('dates reject rollover and ambiguous input', () => {
  for (const value of ['1900-02-29', '2024-04-31', '0000-01-01', '2024-05-01T00:00:00Z', '05/01/2024', 20240501]) {
    assert.deepEqual(across(value, { type: 'date', fallback: 'Pending' }), repeated('Pending'));
  }
});

test('numbers preserve signs and digits and group by surface', () => {
  assert.deepEqual(across(-1234567.125, number), ['-1,234,567.125', '-1,234,567.125', '-1234567.125']);
  assert.deepEqual(across(-0, number), repeated('0'));
  assert.equal(format(Number.MIN_VALUE, number), '0.' + '0'.repeat(323) + '5');
  assert.equal(format(Number.MAX_VALUE, number, 'tui'), '17976931348623157' + '0'.repeat(292));
});

test('currency preserves canonical decimals', () => {
  assert.deepEqual(across(' usd -9007199254740993.01 ', money),
    ['USD -9,007,199,254,740,993.01', 'USD -9,007,199,254,740,993.01', 'USD -9007199254740993.01']);
  assert.equal(format('JPY 1234', money), 'JPY 1,234');
  assert.equal(format('KWD 1.2', money), 'KWD 1.200');
  assert.equal(format('CLF -0.00', money), 'CLF 0.0000');
});

test('numeric currency rounds ties away from zero', () => {
  const usd = { ...money, currency: 'USD' };
  assert.deepEqual(across(999.995, usd), ['USD 1,000.00', 'USD 1,000.00', 'USD 1000.00']);
  assert.equal(format(-1.005, usd), 'USD -1.01');
  assert.equal(format(1.0049999999999, usd), 'USD 1.00');
  assert.equal(format(-1e-7, usd), 'USD 0.00');
  assert.equal(format(0.5, { ...money, currency: 'JPY' }), 'JPY 1');
  assert.equal(format(-0.50005, { ...money, currency: 'CLF' }), 'CLF -0.5001');
});

test('currency refuses invalid or mismatched codes and amounts', () => {
  for (const value of [0, '12.50', 'ZZZ 12', 'USD 12.005', 'JPY 12.0', 'USD 1e2']) {
    assert.equal(format(value, money), '—');
  }
  assert.equal(format('EUR 12.50', { ...money, currency: 'USD' }), '—');
});

test('booleans preserve false and use labels or literals by surface', () => {
  assert.deepEqual(across(true, { type: 'boolean' }), ['Yes', 'Yes', 'true']);
  assert.deepEqual(across(false, { type: 'boolean' }), ['No', 'No', 'false']);
  assert.deepEqual(across('false', { type: 'boolean' }), missing);
  assert.equal(format(0, { type: 'boolean' }), '—');
});

test('URLs preserve relative paths and canonicalize HTTP URLs', () => {
  assert.deepEqual(across('HTTPS://EXAMPLE.TEST:443/a/../b?q=1#top', link), repeated('https://example.test/b?q=1#top'));
  for (const value of ['/item', '../item', './item', '#top', '?q=1', '/a%20b']) {
    assert.deepEqual(across(value, link), repeated(value));
  }
});

test('URLs fall back for unsafe schemes, authorities and controls', () => {
  for (const value of ['javascript:void(0)', 'data:text/plain,Hi', '//example.test', '/\\example.test',
    'https:example.test', 'https://user:secret@example.test', 'https://example.test/\u202e',
    'https://example.test/\r\n', '/a%2g', '/a b']) {
    assert.deepEqual(across(value, link), missing);
  }
});

test('email preserves the local part and normalizes the domain', () => {
  const config = /** @type {const} */ ({ type: 'email' });
  assert.deepEqual(across(' Team.Tag+ops@EXAMPLE.TEST ', config), repeated('Team.Tag+ops@example.test'));
  for (const value of ['Name <a@example.test>', 'mailto:a@example.test', 'a@local', 'a..b@example.test',
    'a@example.test,b@example.test', 'a@example.test\r\nCc: b@example.test', 'a\u200b@example.test']) {
    assert.deepEqual(across(value, config), missing);
  }
});

test('enums resolve exact IDs to labels or use preset IDs', () => {
  const config = /** @type {const} */ ({ type: 'enum', options: { 'in-review': 'In review', done: 'Done' } });
  assert.deepEqual(across('in-review', config), repeated('In review'));
  assert.equal(format('in-review', { type: 'enum', options: FIELD_PRESETS.status.options }), 'in-review');
  for (const value of ['IN-REVIEW', 'toString', '__proto__', 'constructor', 0]) {
    assert.equal(format(value, config), '—');
  }
  const own = Object.assign(Object.create(null), { constructor: 'Builder' });
  assert.equal(format('constructor', { type: 'enum', options: own }), 'Builder');
});

test('lists preserve the order and duplicates of selections', () => {
  const items = Object.freeze(['later', 'first', 'later']);
  const options = Object.freeze({ first: 'First', later: 'Later' });
  const config = Object.freeze(/** @type {const} */ ({ type: 'list', options }));
  assert.deepEqual(across(items, config), ['Later, First, Later', 'Later, First, Later', 'Later; First; Later']);
  assert.deepEqual(across([' One ', 'Two'], { type: 'list' }), ['One, Two', 'One, Two', 'One; Two']);
});

test('lists fall back for absent, sparse or invalid selections', () => {
  const config = /** @type {const} */ ({ type: 'list', options: ['first'] });
  const accessor = ['first'];
  Object.defineProperty(accessor, '0', { get() { assert.fail('read a list accessor'); } });
  for (const value of [undefined, [], 'first', ['first', 'unknown'], ['first', 1], [, 'first'], accessor]) {
    assert.deepEqual(across(value, config), missing);
  }
  assert.equal(format(['first', '   '], { type: 'list' }), '—');
});

test('extracts blocks in order and preserves inline run spacing', () => {
  const value = Object.freeze({ blocks: Object.freeze([
    { heading: 'A   title', text: 'Another copy', id: 'internal' },
    { content: [{ text: ' One' }, { text: 'word ', marks: ['em'] }, { text: '& two' }] },
    { blocks: [{ runs: [{ text: 'Next\nline' }] }] },
    { src: '/figure.png', alt: 'Metadata only' },
  ]) });
  for (const type of /** @type {const} */ (['rich-text', 'portableDoc'])) {
    assert.deepEqual(across(value, { type }), repeated('A title Oneword & two Next line'));
  }
  assert.equal(format('Literal <em> & text', rich), 'Literal <em> & text');
});

test('rich extraction ignores cycles and accessors and keeps shared text', () => {
  const shared = { inline: [{ text: 'Read' }] };
  const hidden = Object.create({ text: 'Inherited' });
  Object.defineProperty(hidden, 'content', { get: () => assert.fail('read accessor'), enumerable: true });
  const cycle = { blocks: [shared, hidden, shared] };
  cycle.blocks.unshift(cycle);
  assert.equal(format(cycle, rich), 'Read Read');
  let deep = { content: /** @type {unknown} */ ('Deep') };
  for (let index = 0; index < 4000; index++) deep = { content: deep };
  assert.equal(format(deep, rich), 'Deep');
});

test('Web and Email keep graphemes intact', () => {
  const config = { ...rich, maxWidth: 3 };
  const text = 'e\u0301👩🏽‍💻🇳🇴';
  for (const surface of /** @type {const} */ (['web', 'email'])) {
    assert.equal(format(text, config, surface), text);
    assert.equal(format(text + '!', config, surface), 'e\u0301👩🏽‍💻…');
    assert.equal(format(text, { ...config, maxWidth: 0 }, surface), '');
  }
});

test('TUI counts wide glyphs and the truncation marker', () => {
  const show = (text, maxWidth) => format(text, { ...rich, maxWidth }, 'tui');
  assert.equal(show('界e\u0301', 3), '界e\u0301');
  assert.equal(show('界e\u0301', 2), '~');
  assert.equal(show('界👩🏽‍💻z', 4), '界~');
  assert.equal(show('🇳🇴xx', 3), '🇳🇴~');
  assert.equal(show('1️⃣x', 2), '~');
  assert.equal(show('界', 0), '');
});

test('fallbacks follow the same text cleaning and width rules', () => {
  const config = { ...number, fallback: '  界e\u0301\t\u001b x\u202e  ', maxWidth: 3 };
  assert.deepEqual(across(null, config), ['界e\u0301…', '界e\u0301…', '界~']);
  assert.deepEqual(across(1234, { ...number, maxWidth: 3 }), ['1,…', '1,…', '12~']);
  assert.deepEqual(across(undefined, { ...rich, fallback: '' }), repeated(''));
  assert.deepEqual(across('\u200b\u001b\u202e', rich), missing);
  assert.equal(format('A\u202e\u001b\u0085B\n  C\ud800', rich), 'AB C�');
});

test('invalid stored values fall back without invoking coercion', () => {
  const value = { [Symbol.toPrimitive]() { assert.fail('coerced field data'); } };
  for (const invalid of [value, NaN, Infinity, -Infinity, '1', 1n, [], Symbol('amount')]) {
    assert.deepEqual(across(invalid, number), missing);
  }
});

test('configuration errors identify the invalid setting', () => {
  const fail = (config, path) => assert.throws(() => format(undefined, config), (error) => {
    assert.ok(error instanceof FieldFormatError);
    assert.equal(error.path, path);
    assert.ok(error.message.startsWith(path + ': '));
    return true;
  });
  for (const config of [undefined, null, [], Object.create({ type: 'number' })]) fail(config, 'config');
  for (const type of [undefined, 'toString', 'image', 1]) fail({ type }, 'config.type');
  for (const maxWidth of [-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1, null, '2']) {
    fail({ ...number, maxWidth }, 'config.maxWidth');
  }
  for (const currency of ['ZZZ', ' USD', 123, null]) fail({ ...money, currency }, 'config.currency');
  for (const options of [undefined, {}, ['dup', 'dup'], new Array(1), { good: 1 }, { good: '\u200b' }]) {
    fail({ type: 'enum', options }, 'config.options');
  }
  fail({ type: 'list', options: { '': 'Empty ID' } }, 'config.options');
  fail({ type: 'boolean', fallback: false }, 'config.fallback');
  fail({ type: 'date', locale: 'fr' }, 'config');
  fail({ ...number, currency: 'USD' }, 'config');
  const invalid = /** @type {any} */ ('mail');
  assert.throws(() => format(0, number, invalid), { path: 'surface' });
});

test('config and labels refuse accessors and non-data keys', () => {
  const get = () => assert.fail('read config accessor');
  const config = Object.defineProperty({ ...number }, 'fallback', { get, enumerable: true });
  const choices = Object.defineProperty({ existing: 'Existing' }, 'injected', { get, enumerable: true });
  const hidden = Object.defineProperty({ ...number }, 'maxWidth', { value: 1 });
  assert.throws(() => format(1, config), { path: 'config.fallback' });
  assert.throws(() => format(1, hidden), { path: 'config.maxWidth' });
  assert.throws(() => format(1, { ...number, [Symbol('option')]: true }), { path: 'config' });
  assert.throws(() => format('existing', { type: 'enum', options: choices }), { path: 'config.options' });
});

test('output stays identical across locales and time zones', () => {
  const url = new URL('./field-format.js', import.meta.url);
  const script = `
    import { formatFieldValue as format } from ${JSON.stringify(url.href)};
    console.log(JSON.stringify([
      format('2024-02-29', { type: 'date' }, 'email'),
      format(-1234.125, { type: 'number' }),
      format('👩🏽‍💻é界', { type: 'rich-text', maxWidth: 4 }, 'tui')
    ]));`;
  for (const [LANG, TZ] of [['fr_FR.UTF-8', 'Pacific/Honolulu'], ['ar_EG.UTF-8', 'Pacific/Kiritimati']]) {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, LC_ALL: LANG, LANG, TZ }, encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr || run.error?.message);
    assert.deepEqual(JSON.parse(run.stdout), ['29 Feb 2024', '-1,234.125', '👩🏽‍💻é~']);
  }
});
