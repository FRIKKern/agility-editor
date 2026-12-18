import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './form-words.js';

// Hostile input is the point, so the declared types do not apply here.
const {
  EMPTY_VALUE, formIntroBound, formIntroKey, formLabelKey, formName, formQuestions, formWords,
} = /** @type {any} */ (typed);

const bare = { title: '', intro: '', fields: [], submit: 'Submit', href: '' };
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };
/** Calls `body`, answering what it threw as `{ threw }`, so a test can assert it never throws.
 * @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced.
 * @param {any} proto @param {any} keys @param {() => any} body */
function planted(proto, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const names = Reflect.ownKeys(keys), before = [];
  for (let i = 0; i < names.length; i += 1) before[i] = Object.getOwnPropertyDescriptor(proto, names[i]);
  let result;
  try {
    for (let i = 0; i < names.length; i += 1) Object.defineProperty(proto, names[i],
      { value: keys[names[i]], writable: true, enumerable: false, configurable: true });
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

/** A proxy over `target` that counts every read of each key, through get and own descriptors.
 * @param {object} target @param {Record<string, number>} counts */
function counted(target, counts) {
  /** @param {string | symbol} key */
  const tally = (key) => { if (typeof key === 'string') counts[key] = (counts[key] ?? 0) + 1; };
  return new Proxy(target, {
    get(t, key, receiver) { tally(key); return Reflect.get(t, key, receiver); },
    getOwnPropertyDescriptor(t, key) { tally(key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('Object.prototype supplies no type, title, intro, questions, prompt, submit or link', () => {
  const got = planted(Object.prototype, { type: 'form', title: 'Planted', intro: 'Planted', prompt: 'Planted',
    label: 'Planted', placeholder: 'Planted', questions: [{ prompt: 'Planted' }], submit: 'Planted',
    href: '/planted' }, () => [
    formWords({}), formWords({ type: 'form' }), formWords({ type: 'form', questions: [{}], submit: {} }),
    formQuestions({}), formIntroKey({}), formLabelKey({}),
  ]);
  deepEqual(got, [null, bare, { ...bare, fields: [{ label: 'Field 1', value: EMPTY_VALUE }] }, [], 'intro', 'prompt']);
});

test('Array.prototype fills no hole in a question or option list', () => {
  const got = planted(Array.prototype, { 0: { prompt: 'Planted', value: 'Planted' } }, () => [
    formWords({ type: 'form', questions: [, { prompt: 'Name' }] }),
    formWords({ type: 'form', questions: [{ prompt: 'Meal', options: [, 'Fish'] }] })?.fields,
    formQuestions({ questions: [,] }),
  ]);
  deepEqual(got, [
    { ...bare, fields: [{ label: 'Name', value: EMPTY_VALUE }] }, [{ label: 'Meal', value: 'Fish' }], [],
  ]);
});

test('a getter or a hidden field on a form, question, option or submit never runs and supplies nothing', () => {
  let calls = 0;
  const get = () => { calls += 1; return 'Got'; };
  const hidden = Object.defineProperty({ type: 'form' }, 'title', { value: 'Hidden', enumerable: false });
  const form = {
    type: 'form', get title() { return get(); }, get intro() { return get(); },
    questions: [{ get prompt() { return get(); }, options: [{ get label() { return get(); } }] }],
    submit: { get label() { return get(); }, get href() { return get(); } },
  };
  deepEqual([formWords(form), formWords(hidden), formIntroKey(form), formLabelKey(form.questions[0])], [
    { ...bare, fields: [{ label: 'Field 1', value: EMPTY_VALUE }] }, bare, 'intro', 'prompt',
  ]);
  equal(calls, 0);
});

test('each field of a form, question and submit is read once per call', () => {
  /** @type {Record<string, number>[]} */ const counts = [{}, {}, {}];
  const question = counted({ prompt: 'Meal', options: ['Fish'] }, counts[0]);
  const submit = counted({ label: 'Send', href: '/rsvp' }, counts[1]);
  const form = counted({ type: 'form', title: 'RSVP', intro: 'Come along', questions: [question], submit },
    counts[2]);
  deepEqual(formWords(form), {
    title: 'RSVP', intro: 'Come along', submit: 'Send', href: '/rsvp', fields: [{ label: 'Meal', value: 'Fish' }],
  });
  const twice = counts.flatMap((each) => Object.keys(each).filter((key) => each[key] > 1));
  deepEqual(twice, []);
});

test('a hostile or revoked form, list, question, option or submit is no data and never throws', () => {
  const got = [
    attempt(() => formWords(hostile())), attempt(() => formName(hostile())),
    attempt(() => formWords({ type: 'form', questions: revoked(), submit: hostile() })),
    attempt(() => formWords({ type: 'form', questions: [hostile(), { prompt: 'Name', options: revoked() }] })),
    attempt(() => formWords({ type: 'form', questions: [{ prompt: 'Meal', options: [hostile(), 'Fish'] }] })?.fields),
    attempt(() => formQuestions(hostile())), attempt(() => formQuestions({ questions: revoked() })),
    attempt(() => [formIntroKey(hostile()), formLabelKey(hostile())]),
  ];
  deepEqual(got, [
    null, 'Form', bare,
    { ...bare, fields: [{ label: 'Field 1', value: EMPTY_VALUE }, { label: 'Name', value: EMPTY_VALUE }] },
    [{ label: 'Meal', value: 'Fish' }], [], [], ['intro', 'prompt'],
  ]);
});

test('a page that replaces array methods changes no form words', () => {
  const form = { type: 'form', title: 'RSVP', questions: [{ prompt: 'Meal', options: ['Fish', 'Soup'] }] };
  const boom = function () { throw new Error('replaced'); };
  const got = planted(Array.prototype, { map: boom, filter: boom, join: boom, flatMap: boom, find: boom,
    push: boom }, () => [formWords(form), formQuestions(form).length]);
  deepEqual(got, [{ ...bare, title: 'RSVP', fields: [{ label: 'Meal', value: 'Fish / Soup' }] }, 1]);
});

test('a question or option list met twice in one call is described once', () => {
  /** @type {Record<string, number>[]} */ const counts = [{}, {}, {}];
  const options = counted(['Fish'], counts[0]);
  const question = counted({ prompt: 'Meal', options }, counts[1]);
  const questions = counted([question, question, { prompt: 'Side', options }], counts[2]);
  deepEqual(formWords({ type: 'form', questions })?.fields, [
    { label: 'Meal', value: 'Fish' }, { label: 'Meal', value: 'Fish' }, { label: 'Side', value: 'Fish' },
  ]);
  const twice = counts.flatMap((each) => Object.keys(each).filter((key) => each[key] > 1));
  deepEqual(twice, []);
});

test('a page that replaces string or set methods changes no form words', () => {
  const boom = function () { throw new Error('replaced'); };
  const form = { type: 'form', title: ' RSVP\u202e ', intro: 'Tell\tus\u0007 soon',
    questions: [{ prompt: ' Meal ', options: [' Fish ', { label: 'Soup\n' }] }] };
  const strings = planted(String.prototype, { trim: boom, replace: boom, replaceAll: boom, split: boom,
    [Symbol.iterator]: boom }, () => formWords(form));
  const sets = planted(Set.prototype, { has: boom }, () => formIntroBound({ type: 'form', intro: 'Hello' }));
  deepEqual([strings, sets], [
    { ...bare, title: 'RSVP', intro: 'Tell us soon', fields: [{ label: 'Meal', value: 'Fish / Soup' }] }, false,
  ]);
});
