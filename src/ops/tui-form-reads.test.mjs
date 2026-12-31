import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './tui-form.js';
import * as words from '../model/form-words.js';

// Hostile input is the point, so the declared types do not apply here.
const { formDetail } = /** @type {any} */ (typed);
const { FORM_INTRO_KEYS, FORM_LABEL_KEYS, formWords } = /** @type {any} */ (words);

const OPEN = 'Open the page to see this form.';
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };
/** Calls `body`, answering what it threw as `{ threw }`, so a test can assert it never throws.
 * @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** `fields` as a descriptor with no prototype, so a planted `value`, `get` or `set` never joins it.
 * @param {object} fields @returns {PropertyDescriptor} */
const descriptor = (fields) => Object.assign(Object.create(null), fields);

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => any} body */
function planted(proto, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  // Saved by map, which defines each entry, so an index setter planted earlier never catches one.
  const names = Reflect.ownKeys(keys), before = names.map((name) => Object.getOwnPropertyDescriptor(proto, name));
  let result;
  try {
    for (let i = 0; i < names.length; i += 1) {
      const key = names[i], value = keys[key];
      const accessor = value && typeof value === 'object'
        && (Object.hasOwn(value, 'get') || Object.hasOwn(value, 'set'));
      Object.defineProperty(proto, key, accessor
        ? descriptor({ get: value.get, set: value.set, enumerable: false, configurable: true })
        : descriptor({ value, writable: true, enumerable: false, configurable: true }));
    }
    result = attempt(body);
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete proto[names[i]];
      if (before[i]) Object.defineProperty(proto, names[i], descriptor(before[i]));
    }
    Object.defineProperty(Array.prototype, 'length', descriptor(/** @type {PropertyDescriptor} */ (length)));
  }
  equal(Array.prototype.length, 0);
  return result;
}

const join = { type: 'form', intro: 'Sign up', questions: [{ label: 'Name' }, { label: 'Ready?', value: true }],
  submit: { label: 'Join', href: '/thanks' } };
const bare = { type: 'form', questions: [{ prompt: 'Email:' }], submit: 'Send' };
const empty = { type: 'form', intro: 'Coming soon' };
const blocks = () => [join, bare, empty, { type: 'form' }, { type: 'paragraph', text: 'Hi' }, null];
const WANT = [
  ['Sign up', 'Name: [ — ]\nReady? [ Yes ]', '[ Join ] → /thanks'],
  ['Email: [ — ]', '[ Send ]'],
  ['Coming soon', OPEN],
  [OPEN],
  null,
  null,
];
// Built from literals only, so a planted Array member or index setter never runs in the test itself.
const all = () => {
  const b = blocks();
  return [formDetail(b[0]), formDetail(b[1]), formDetail(b[2]), formDetail(b[3]), formDetail(b[4]), formDetail(b[5])];
};

test('a form pane keeps its intro, rows, submit and link', () => {
  deepEqual(all(), WANT);
  deepEqual(formDetail({ ...join, submit: { label: 'Go', href: '/a\u200bb' } })?.at(-1), '[ Go ]');
});

test('Object.prototype and Array.prototype members supply no words and catch no write', () => {
  let writes = 0;
  const trap = { set() { writes += 1; } };
  const got = planted(Object.prototype, { intro: 'Planted', fields: [{ label: 'Planted', value: 'x' }],
    label: 'Planted', value: 'Planted', submit: 'Planted', href: '/planted', 0: trap, 1: trap, 2: trap },
  () => [all(), planted(Array.prototype, { 0: trap, 1: trap, 2: trap }, all)]);
  deepEqual(got, [WANT, WANT]);
  equal(writes, 0);
});

test('a hostile or revoked proxy is no form, and never throws', () => {
  const got = [hostile(), revoked(), { type: 'form', questions: [hostile(), revoked()], submit: hostile() },
    { type: 'form', questions: new Proxy([{ label: 'A' }], {
      getOwnPropertyDescriptor() { throw new Error('trap'); },
    }) }].map((block) => attempt(() => formDetail(block)));
  // A hostile question is a record with no words; a revoked one is no question.
  deepEqual(got, [null, null, ['Field 1: [ — ]', '[ Submit ]'], [OPEN]]);
});

test('rows past the character budget give the prompt, and are never built', () => {
  const long = 'x'.repeat(400_000);
  const big = { type: 'form', intro: 'Big', questions: [{ label: long }, { label: long }, { label: long }] };
  deepEqual(formDetail(big), ['Big', OPEN]);
  const fits = { type: 'form', questions: [{ label: long }, { label: long }] };
  deepEqual(formDetail(fits), [`${long}: [ — ]\n${long}: [ — ]`, '[ Submit ]']);
});

/** The pane as it was made from formWords before it read forms itself, for parity on valid forms.
 * @param {unknown} block */
function before(block) {
  const form = formWords(block);
  if (!form) return null;
  const { intro, fields, submit, href } = form;
  if (!fields.length) return [intro, OPEN].filter(Boolean);
  const shown = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(href) || /[\s\p{Cf}]/u.test(href) ? '' : href;
  return [intro, fields.map(({ label, value }) => `${label}${/[?:]$/.test(label) ? '' : ':'} [ ${value} ]`)
    .join('\n'), `[ ${submit} ]${shown ? ` → ${shown}` : ''}`].filter(Boolean);
}

test('every valid form reads as it did through formWords', () => {
  const asks = [{ prompt: ' Your\n\tname ', label: 'Name' }, { label: '\u202eEmail' }, { question: 'Age', value: 42 },
    { label: 'Agree', value: false }, { label: 'NaN', value: Number.NaN, placeholder: 'e.g. 3' },
    { label: 'Size', options: ['S', { label: 'M' }, { value: 'L' }, { label: null, value: 7 }, , '', true] },
    { label: 'Ok', type: 'yesno', options: ['x'] }, 'not a question', null, , { prompt: '\u200b', label: ' ' }];
  const hrefs = [undefined, '#', '#top', '/thanks', '//evil.example', 'https://example.com/join', 'http://x.test',
    'https:///nohost', 'mailto:a@b.test', 'tel:12345', 'javascript:alert(1)', '/a b', 'https://exa\u200bmple.com',
    'https://example.com/\u2028', 'HTTPS://EXAMPLE.COM'];
  /** @type {any[]} */ const forms = [{ type: 'form' }, { type: 'form', questions: [] },
    { type: 'form', questions: asks },
    { type: 'form', text: 'Hello', description: 'No', questions: [{}] }, { type: 'form', description: ' Desc ' },
    { type: 'form', intro: '\u200b', text: 'Text', questions: asks.slice(0, 3), submit: { label: ' ' } },
    { type: 'form', questions: {}, submit: 7 }, { type: 'quote' }, [], 'form', { type: 'form', questions: 'abc' }];
  for (const href of hrefs) {
    forms.push({ type: 'form', questions: [{}], href }, { type: 'form', questions: [{}], submit: { href } },
      { type: 'form', questions: [{}], submit: 'Go', href }, { type: 'form', questions: [{}], href: '/no',
        submit: { label: 'Go', href } });
  }
  for (const form of forms) deepEqual(formDetail(form), before(form), JSON.stringify(form));
});

test('a list longer than 65535 is refused before any entry is read', () => {
  /** @param {any} list */
  const sparse = (list) => Object.assign(list, { 0: { label: 'Q' } });
  deepEqual(formDetail({ type: 'form', questions: sparse(new Array(65536)) }), [OPEN]);
  const options = sparse(new Array(65536));
  deepEqual(formDetail({ type: 'form', intro: 'Hi', questions: [{ label: 'Size', options }] }), ['Hi', OPEN]);
  deepEqual(formDetail({ type: 'form', questions: sparse(new Array(65535)) }), ['Q: [ — ]', '[ Submit ]']);
});
