import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { formHref, formWords } from '../model/form-words.js';
import { escape } from './mail-markup.js';
import * as typed from './mail-form.js';

// Hostile input is the point, so the declared types do not apply here.
const { FORM_NOTE, formSummaryNote, mailForm, mailFormWords } = /** @type {any} */ (typed);

const NOTE = `<p dir="auto">${FORM_NOTE}</p>`;
const LEFT_OUT = 'The form is left out of the email. Readers need to open the page to see it.';
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };
/** Calls `body`, answering what it threw as `{ threw }`. @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => any} body */
function planted(proto, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const names = Reflect.ownKeys(keys), before = [];
  // Descriptors with no prototype, so a planted Object.prototype get or set cannot spoil a plant or a restore.
  if (length) Object.setPrototypeOf(length, null);
  for (let i = 0; i < names.length; i += 1) {
    before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
    if (before[i]) Object.setPrototypeOf(before[i], null);
  }
  let result;
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */
      ({ __proto__: null, value: keys[names[i]], writable: true, enumerable: false, configurable: true }));
    result = attempt(body);
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
  return result;
}

// The email form as the module said it before it read content as own data: the oracle for valid content.
const absolute = (/** @type {string} */ url) => /^https?:/i.test(url) && !/\p{Bidi_Control}/u.test(url) ? url : '';
/** @param {any} content @param {unknown} pageUrl */
function oracleWords(content, pageUrl) {
  const form = /** @type {any} */ (formWords({ ...content, type: 'form' }));
  const fields = form.fields.map((/** @type {any} */ { label, value }) =>
    `${label}${/[?:]$/.test(label) ? '' : ':'} ${value}`);
  return { title: form.title, intro: form.intro, fields,
    href: absolute(formHref(pageUrl)) || absolute(form.href) };
}
/** @param {any} content @param {unknown} pageUrl */
function oracle(content, pageUrl) {
  const { title, intro, fields, href } = oracleWords(content, pageUrl);
  const el = (/** @type {string} */ tag, /** @type {string} */ text) => `<${tag} dir="auto">${escape(text)}</${tag}>`;
  return (title ? el('h3', title) : '') + (intro ? el('p', intro) : '') + fields.map((l) => el('p', l)).join('')
    + (href ? `<a href="${escape(href)}" dir="auto">${FORM_NOTE}</a>` : el('p', FORM_NOTE));
}

const CASES = [
  [{ title: 'RSVP <now> & "soon"', intro: 'Tell us\r', questions: [{ prompt: 'Name?' }, { label: 'Meal', value: 2 },
    { question: 'Diet:', options: ['Fish', { label: 'Veg & co' }] }, { prompt: 'Come', type: 'yesno' }],
  submit: { label: 'Send', href: 'https://example.com/a?x=1&y=\'2\'' } }, undefined],
  [{ text: 'Lone \ud800 surrogate', questions: [{}], href: '/local' }, 'https://example.com/page'],
  [{ description: 'Desc', questions: [{ prompt: 'Q' }], submit: 'Go' }, 'https://exa\u202emple.com'],
  [{ questions: [{ prompt: 'Q', placeholder: 'e.g. 4' }], href: 'mailto:a@example.com' }, '/relative'],
  [{}, 'https://example.com/x y'], [null, 'https://example.com/'], ['words', 42],
  [{ title: 'Où <b>', questions: [{ prompt: 'Why?', value: true }] }, 'HTTP://Example.com/"q"'],
];

/** @param {any} content @param {unknown} page */
const said = (content, page) => [mailForm(content, page), mailFormWords(content, page), formSummaryNote(content, page)];
/** @param {any} got */
const plain = (got) => [got[0], { ...got[1], fields: [...got[1].fields] }, got[2]];

test('built-ins replaced after load, RegExp test and URL.canParse among them, change nothing a form says', () => {
  /** @type {any[]} */ const want = [];
  for (const [content, page] of CASES) {
    const words = oracleWords(content, page);
    want.push([oracle(content, page), words, words.href ? 'The form is shown as a summary with a link to the page.'
      : LEFT_OUT]);
  }
  deepEqual(CASES.map(([content, page]) => plain(said(content, page))), want);
  const thrower = () => { throw new Error('replaced'); };
  const canParse = URL.canParse;
  /** @type {any} */ let got;
  try {
    URL.canParse = thrower;
    got = planted(String.prototype, { replace: thrower, toWellFormed: thrower, slice: thrower, charCodeAt: thrower },
      () => planted(RegExp.prototype, { test: thrower, exec: thrower, [Symbol.replace]: thrower }, () =>
        planted(Array.prototype, { map: thrower, join: thrower, [Symbol.iterator]: thrower }, () => {
          /** @type {any[]} */ const out = [];
          for (let i = 0; i < CASES.length; i += 1) out.push(said(CASES[i][0], CASES[i][1]));
          return out;
        })));
  } finally {
    URL.canParse = canParse;
  }
  ok(Array.isArray(got), JSON.stringify(got));
  deepEqual(got.map(plain), want);
});

test('a getter, a hidden field or Object.prototype on the content supplies nothing and never runs', () => {
  let calls = 0;
  const content = Object.defineProperty({
    get title() { calls += 1; return 'Got'; },
    get questions() { calls += 1; return [{ prompt: 'Got' }]; },
  }, 'intro', { value: 'Hidden', enumerable: false });
  const got = planted(Object.prototype, { text: 'Planted', submit: { href: 'https://planted.example' } }, () =>
    [mailForm(content), mailFormWords(content).fields, formSummaryNote(content)]);
  deepEqual(got, [NOTE, [], LEFT_OUT]);
  equal(calls, 0);
});

test('each content field is described once, never got or listed, and the type is always form', () => {
  /** @type {Record<string, number>} */ const counts = {};
  const tally = (/** @type {string} */ name) => { counts[name] = (counts[name] ?? 0) + 1; };
  const content = new Proxy({ type: 'quote', title: 'Hi', questions: [{ prompt: 'Name' }] }, {
    get(t, key, r) { tally(`get ${String(key)}`); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { tally(`own ${String(key)}`); return Reflect.getOwnPropertyDescriptor(t, key); },
    ownKeys(t) { tally('keys'); return Reflect.ownKeys(t); },
  });
  equal(mailForm(content), `<h3 dir="auto">Hi</h3><p dir="auto">Name: —</p>${NOTE}`);
  deepEqual(Object.keys(counts).filter((name) => !name.startsWith('own ') || counts[name] !== 1), []);
  equal(counts['own type'], undefined);
});

test('a hostile or revoked proxy is no data, and its error never leaks', () => {
  const page = 'https://example.com/form';
  const link = `<a href="${page}" dir="auto">${FORM_NOTE}</a>`;
  const got = [hostile(), revoked()].map((content) => attempt(() => [mailForm(content), mailForm(content, page),
    mailFormWords(content), formSummaryNote(content)]));
  const words = { title: '', intro: '', fields: [], href: '' };
  deepEqual(got.map((each) => each.threw ? each : [each[0], each[1], { ...each[2] }, each[3]]),
    [[NOTE, link, words, LEFT_OUT], [NOTE, link, words, LEFT_OUT]]);
});

test('Object.prototype get and set, and an Array species, never steer what is written', () => {
  const content = { title: 'T', questions: [{ prompt: 'A' }, { prompt: 'B', value: 'b' }] };
  const want = oracle(content, undefined);
  const species = { [Symbol.species]: function Frozen() { return Object.freeze([]); } };
  const got = planted(Array.prototype, { constructor: species }, () =>
    planted(Object.prototype, { get: () => 'Planted', set: () => {} }, () =>
      [mailForm(content), mailFormWords(content).fields]));
  deepEqual(got, [want, ['A: —', 'B: b']]);
});

test('a list shared by many questions is refused past 1,000,000 characters with a fresh RangeError', () => {
  const options = Array.from({ length: 200 }, (_, i) => `Option ${i}`);
  /** @param {number} count */
  const form = (count) => ({ questions: Array.from({ length: count }, () => ({ prompt: 'Pick', options })) });
  const SavedRangeError = RangeError;
  /** @type {any} */ let thrown = null;
  try {
    globalThis.RangeError = /** @type {any} */ (class Fake extends Error {});
    for (const run of [() => mailForm(form(1000)), () => mailFormWords(form(1000))]) {
      try {
        run();
      } catch (error) {
        thrown = error;
      }
      ok(thrown instanceof SavedRangeError, String(thrown));
      thrown = null;
    }
  } finally {
    globalThis.RangeError = SavedRangeError;
  }
  equal(mailForm(form(300)), oracle(form(300), undefined));
});

test('an object met twice, as its own submit or as two questions, is described once per key', () => {
  /** @type {Record<string, number>} */ const counts = {};
  /** @param {any} target @param {string} name */
  const counted = (target, name) => new Proxy(target, {
    get(t, key, r) { counts[`get ${name}`] = 1; return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) {
      counts[`${name}.${String(key)}`] = (counts[`${name}.${String(key)}`] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const question = counted({ prompt: 'Q' }, 'q');
  const target = /** @type {any} */ ({ questions: [question, question], href: 'https://example.com/f' });
  const form = counted(target, 'form');
  target.submit = form;
  equal(mailForm(form), `<p dir="auto">Q: —</p><p dir="auto">Q: —</p><a href="https://example.com/f" dir="auto">${
    FORM_NOTE}</a>`);
  deepEqual(Object.keys(counts).filter((key) => counts[key] !== 1 || key.startsWith('get ')), []);
});

test('the 1,000,000 characters are counted exactly, and a shared list is refused as it is read', () => {
  equal(mailForm({ title: 'x'.repeat(999931) }).length, 1_000_000);
  ok(attempt(() => mailForm({ title: 'x'.repeat(999932) })).threw?.startsWith('RangeError'));
  for (const option of ['Option', '']) {
    const options = Array.from({ length: 1000 }, () => option);
    let read = 0;
    const questions = Array.from({ length: 2000 }, () => new Proxy({ prompt: 'Pick', options }, {
      getOwnPropertyDescriptor(t, key) {
        if (key === 'prompt') read += 1;
        return Reflect.getOwnPropertyDescriptor(t, key);
      },
    }));
    ok(attempt(() => mailFormWords({ questions })).threw?.startsWith('RangeError'));
    ok(read < 1001, `${read} questions read`);
  }
});

test('a list longer than 65535 is no list; one of 65535 is read', () => {
  const long = Array(65536), most = Array(65535);
  long[0] = { prompt: 'Q' };
  most[65534] = { prompt: 'Q' };
  deepEqual([mailFormWords({ questions: long }).fields, mailFormWords({ questions: most }).fields], [[], ['Q: —']]);
  deepEqual(mailFormWords({ questions: [{ prompt: 'Q', options: long }] }).fields, ['Q: —']);
});
