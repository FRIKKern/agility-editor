import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './tui-form.js';
import * as detail from './tui-detail.js';

// Hostile input is the point, so the declared types do not apply here.
const { formDetail } = /** @type {any} */ (typed);
const { paneDetail } = /** @type {any} */ (detail);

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
  deepEqual(formDetail({ ...join, submit: { label: 'Go', href: '/a​b' } })?.at(-1), '[ Go ]');
});

test('replaced Array members change no row and no list', () => {
  const got = planted(Array.prototype, {
    filter() { return ['planted']; }, map() { return ['planted']; }, join() { return 'planted'; },
    push() { return 0; }, [Symbol.iterator]: function* () { yield 'planted'; },
  }, all);
  deepEqual(got, WANT);
});

test('a replaced Array species makes no pane list of its own', () => {
  class Planted { constructor() { return { planted: true }; } }
  const got = planted(Array, { [Symbol.species]: Planted }, () => formDetail(join));
  equal(Array.isArray(got), true);
  equal(Object.getPrototypeOf(got), Array.prototype);
  deepEqual(got, WANT[0]);
});

test('replaced RegExp members neither add nor drop a colon, nor show a hidden link', () => {
  const plain = { type: 'form', questions: [{ label: 'Name' }, { label: 'Ready?' }] };
  const want = ['Name: [ — ]\nReady? [ — ]', '[ Submit ]'];
  deepEqual(formDetail(plain), want);
  deepEqual(planted(RegExp.prototype, { test() { return true; } }, () => formDetail(plain)), want);
  deepEqual(planted(RegExp.prototype, { test() { return false; } }, () => formDetail(plain)), want);
  deepEqual(planted(RegExp.prototype, { exec() { return null; } }, () => formDetail(plain)), want);
  deepEqual(planted(RegExp.prototype, { exec() { return ['']; } }, () => formDetail(plain)), want);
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

test('a form with more than 65535 questions gives the prompt; 65535 still list', () => {
  const many = (/** @type {number} */ count) => ({ type: 'form', questions: Array.from({ length: count }, () => ({
    label: 'Q' })) });
  deepEqual(formDetail(many(65536)), [OPEN]);
  const most = formDetail(many(65535));
  equal(most?.length, 2);
  equal(most?.[0].length, 65535 * 'Q: [ — ]\n'.length - 1);
});

test('a Terminal pane of a form keeps its rows when Array members are replaced', () => {
  const node = { block: join };
  const want = paneDetail(node);
  deepEqual(want, WANT[0]);
  deepEqual(planted(Array.prototype, { filter() { return ['planted']; }, map() { return ['planted']; },
    join() { return 'planted'; } }, () => paneDetail(node)), want);
});
