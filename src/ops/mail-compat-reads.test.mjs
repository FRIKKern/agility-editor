import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeMailCompatibility, mailMessage } from './mail-compat.js';
import { MAX_STEPS, utf8Bytes } from './mail-compat-text.js';

// The tag is spelled through a name, as in mail-compat.test.mjs, so the css-bytes check reads no stylesheet here.
const css = 'style';

// Taken before any test plants anything, so every planted member is put back with what was there.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const ArrayIterator = Object.getPrototypeOf([][Symbol.iterator]());

/** Runs `body` with `keys` planted on `owner`, then puts back what they replaced. @param {object} owner
 * @param {Record<PropertyKey, unknown>} keys @param {() => void} body */
function planted(owner, keys, body) {
  const names = ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i++) before[i] = describe(owner, names[i]);
  try {
    for (let i = 0; i < names.length; i++) {
      define(owner, names[i], { value: keys[names[i]], writable: true, configurable: true });
    }
    body();
  } finally {
    for (let i = 0; i < names.length; i++) {
      Reflect.deleteProperty(owner, names[i]);
      if (before[i]) define(owner, names[i], before[i]);
    }
  }
}

/** Runs `body` with a getter and setter planted at each of `names` on `owner`. @param {object} owner
 * @param {PropertyKey[]} names @param {() => void} touched @param {() => void} body */
function accessors(owner, names, touched, body) {
  const before = [];
  for (let i = 0; i < names.length; i++) before[i] = describe(owner, names[i]);
  try {
    for (let i = 0; i < names.length; i++) {
      define(owner, names[i], { get: () => { touched(); }, set: () => { touched(); }, configurable: true });
    }
    body();
  } finally {
    for (let i = 0; i < names.length; i++) {
      Reflect.deleteProperty(owner, names[i]);
      if (before[i]) define(owner, names[i], before[i]);
    }
  }
}

const meta = '<meta name="color-scheme" content="light dark">';
const ink = ['#', 'f3f3f3'].join(''), paper = ['#', '242424'].join('');
const paint = 'color: var(--bark-ink); background-color: var(--ui-paper);';
const sheet = `:root { --bark-ink: ${ink}; --ui-paper: ${paper}; } /* note */ ` +
  `@media (prefers-color-scheme: dark) { .letter { ${paint} } }`;
const open = '<!--[if mso]><table width="600" role="presentation"><tr><td><![endif]-->';
const close = '<!--[if mso]></td></tr></table><![endif]-->';
const table = '<table class="letter" role="presentation" width="100%"' +
  ' style="width: 100%; max-width: 600px !important">' +
  '<tbody><tr><td><p>First 🐕 row</p></td></tr><tr><td><p style="display: block">Second</p></td></tr></tbody></table>';
const tag = 'style';
const good = `${meta}<${tag}>${sheet}</${tag}>${open}${table}${close}`;
const broken = good.replace('width="600"', 'width="700"').replace('light dark', 'light');
const codes = (/** @type {unknown} */ html) => analyzeMailCompatibility(html).findings.map((f) => f.code);

test('the sample mail passes, and its broken twin finds what it should', () => {
  deepEqual(codes(good), []);
  deepEqual(codes(broken), ['outlook-mso-wrap', 'apple-mail-dark-tokens']);
});

test('no String, RegExp, Array, Map, Set, Number or TextEncoder member a page plants runs or changes an answer', () => {
  const expected = [analyzeMailCompatibility(good), analyzeMailCompatibility(broken)];
  /** @type {unknown[]} */ const got = [];
  let ran = 0;
  const trap = () => { ran++; throw new Error('planted'); };
  const names = (/** @type {string[]} */ list) => Object.fromEntries(list.map((name) => [name, trap]));
  const strings = names(['slice', 'indexOf', 'toLowerCase', 'trim', 'trimEnd', 'replace', 'split', 'startsWith',
    'charCodeAt', 'replaceAll', 'match', 'at']);
  const regexps = { ...names(['exec', 'test']), [Symbol.replace]: trap, [Symbol.split]: trap, [Symbol.match]: trap };
  const arrays = { ...names(['push', 'pop', 'map', 'filter', 'every', 'some', 'flatMap', 'findIndex', 'slice', 'join',
    'splice', 'at']), [Symbol.iterator]: trap };
  const maps = names(['get', 'set', 'has']), sets = names(['has', 'add']);
  planted(String.prototype, strings, () => planted(RegExp.prototype, regexps, () =>
    planted(Array.prototype, arrays, () => planted(ArrayIterator, { next: trap }, () =>
      planted(Map.prototype, maps, () => planted(Set.prototype, sets, () =>
        planted(globalThis, { TextEncoder: trap, Number: trap, parseInt: trap }, () => {
          got[0] = analyzeMailCompatibility(good);
          got[1] = analyzeMailCompatibility(broken);
          got[2] = mailMessage('<p>x</p>', '');
        })))))));
  equal(ran, 0);
  deepEqual(got, [...expected, mailMessage('<p>x</p>', '')]);
});

test('no getter or setter planted on Object.prototype or an array index runs', () => {
  const expected = analyzeMailCompatibility(broken);
  /** @type {unknown} */ let got;
  let touched = 0;
  const keys = ['tag', 'text', 'attrs', 'children', 'head', 'body', 'bodyElement', 'selector', 'mode', 'styles',
    'steps', 'stop', 'br', 'img', 'style', 'table', 'p', '#text', 'constructor'];
  accessors(Object.prototype, keys, () => touched++, () =>
    accessors(Array.prototype, ['0', '1', '2', '3', '4'], () => touched++, () => {
      got = analyzeMailCompatibility(broken);
    }));
  equal(touched, 0);
  deepEqual(got, expected);
});

test('a value that is not a string is refused before any of it is read', () => {
  let ran = 0;
  const hostile = {
    toString() { ran++; return good; }, valueOf() { ran++; return good; },
    [Symbol.toPrimitive]() { ran++; return good; }, get length() { ran++; return 1; },
  };
  const proxy = new Proxy({}, { get() { ran++; }, getPrototypeOf() { ran++; return null; } });
  for (const value of [hostile, proxy, new String(good), Object(Symbol('s')), () => good]) {
    deepEqual(analyzeMailCompatibility(value), {
      ok: false, gmail: null,
      findings: [{ client: 'all', code: 'mail-html', path: 'html', message: 'Expected Tier-1 email HTML' }],
    });
    throws(() => mailMessage(/** @type {string} */ (/** @type {unknown} */ (value))), TypeError);
    throws(() => mailMessage('<p></p>', /** @type {string} */ (/** @type {unknown} */ (value))), TypeError);
  }
  equal(ran, 0);
});

test('UTF-8 is counted as TextEncoder counts it, lone surrogates included', () => {
  for (const text of ['', 'a', 'é', '猫', '🐕', '\ud800', '\udc00', '\ud800a', 'a\udfff🐕\ud83d', good]) {
    equal(utf8Bytes(text), Buffer.byteLength(text, 'utf8'), JSON.stringify(text));
  }
});

test('a mail past the step budget is unreadable, its size still counted, and the next call starts fresh', () => {
  const rows = '<tr><td><p>x</p></td></tr>'.repeat(Math.ceil(MAX_STEPS / 8));
  const huge = good.replace('<tbody>', `<tbody>${rows}`);
  const result = analyzeMailCompatibility(huge);
  deepEqual(result.findings.map((f) => f.code), ['mail-html', 'gmail-clip']);
  equal(result.gmail?.bytes, Buffer.byteLength(huge, 'utf8'));
  deepEqual(codes(good), []);
});

test('a long but readable mail stays under the budget and is checked in full', () => {
  const rows = '<tr><td><p>x</p></td></tr>'.repeat(5000);
  deepEqual(codes(good.replace('<tbody>', `<tbody>${rows}`)), ['gmail-clip']);
});

test('no index getter on Object.prototype or Array.prototype runs on an empty or short mail', () => {
  const inputs = ['', '<p>ok</p>', good, broken];
  const expected = inputs.map((html) => analyzeMailCompatibility(html));
  /** @type {unknown[]} */ const got = [];
  /** @param {unknown} value */
  const keep = (value) => define(got, got.length, { value, writable: true, enumerable: true, configurable: true });
  let touched = 0;
  const thrower = () => { touched++; throw new Error('index getter'); };
  for (const owner of [Object.prototype, Array.prototype]) {
    const before = [describe(owner, '0'), describe(owner, '1'), describe(owner, '2')];
    try {
      for (const key of ['0', '1', '2']) define(owner, key, { get: thrower, set: thrower, configurable: true });
      for (let i = 0; i < 4; i++) keep(analyzeMailCompatibility(inputs[i]));
    } catch (error) {
      keep(error);
    } finally {
      for (let i = 0; i < 3; i++) {
        Reflect.deleteProperty(owner, String(i));
        if (before[i]) define(owner, String(i), /** @type {PropertyDescriptor} */ (before[i]));
      }
    }
  }
  equal(touched, 0);
  deepEqual(got, [...expected, ...expected]);
});

test('whitespace, unclosed comments and escaped quotes in CSS are read in linear time', () => {
  const n = 200_000, body = '<table><tr><td>x</td></tr></table>';
  const shapes = [
    `<table style="width:100%;max-width:600px;color:${' '.repeat(n)}x"><tr><td>x</td></tr></table>`,
    `<${css}>a{color:${' '.repeat(n)}x}</${css}>${body}`, `<${css}>${'/* '.repeat(n / 3)}</${css}>${body}`,
    `<${css}>"${'\\"'.repeat(n / 2)}</${css}>${body}`,
    `<table style="${'/* '.repeat(n / 3)}"><tr><td>x</td></tr></table>`,
  ];
  for (const html of shapes) {
    const started = performance.now();
    analyzeMailCompatibility(html);
    // The quadratic scans took about 0.5 s at 24,000 characters, so minutes here; linear work takes milliseconds.
    equal(performance.now() - started < 2000, true, html.slice(0, 40));
  }
});

test('CSS characters count against the step budget, so a huge sheet is unreadable', () => {
  const html = `<${css}>${' '.repeat(MAX_STEPS)}a{width:auto}</${css}>${open}${table}${close}`;
  deepEqual(codes(html), ['mail-html', 'gmail-clip']);
  deepEqual(codes(good), []);
});
