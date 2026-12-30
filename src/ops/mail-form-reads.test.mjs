import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { formHref, formWords } from '../model/form-words.js';
import { escape } from './mail-markup.js';
import * as typed from './mail-form.js';

// Hostile input is the point, so the declared types do not apply here.
const { FORM_NOTE, formSummaryNote, mailForm, mailFormWords } = /** @type {any} */ (typed);
const LEFT_OUT = 'The form is left out of the email. Readers need to open the page to see it.';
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
