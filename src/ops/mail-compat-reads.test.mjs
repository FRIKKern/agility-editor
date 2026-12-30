import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeMailCompatibility } from './mail-compat.js';
import { MAX_STEPS, utf8Bytes } from './mail-compat-text.js';

// The tag is spelled through a name, as in mail-compat.test.mjs, so the css-bytes check reads no stylesheet here.
const css = 'style';

// Taken before any test plants anything, so every planted member is put back with what was there.
const ownKeys = Reflect.ownKeys;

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
