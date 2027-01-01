// mail-transform's reader limits: nesting past DEPTH, a call past STEPS (shared subtrees, list lengths and every sort
// comparison spent), and built-ins replaced or members planted on Object.prototype after load.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as mailTransform from './mail-transform.js';
import { DEPTH, STEPS } from './mail-transform-read.js';

const { MailTransformError } = mailTransform;
/** @typedef {import('./mail-context.js').BindingContext} BindingContext */
/** @param {unknown} section @param {unknown} [context] */
const transformWebToMail = (section, context) => mailTransform.transformWebToMail(section,
  /** @type {BindingContext} */ (context));
/** @param {unknown} section @param {unknown} mail @param {unknown} [context] */
const verifyMailIntegrity = (section, mail, context) => mailTransform.verifyMailIntegrity(section, mail,
  /** @type {BindingContext} */ (context));

const context = () => ({ doc: { story: { title: 'Bound news' } },
  schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story heading' }] } });
/** @param {Record<string, unknown>} [extra] */
const section = (extra = {}) => ({ type: 'section', id: 'main', layout: {}, ...extra, blocks: [
  { id: 'title', type: 'heading', level: 2, binding: { field: 'story.title' }, intent: { readingGroup: 'top' } },
  { id: 'body', type: 'paragraph', text: 'A note', intent: { readingGroup: 'top', priority: 2 } },
  { id: 'cover', type: 'figure', src: '/cover.png', alt: 'A kite', intent: { fallbackKind: 'card' } },
  { id: 'clip', type: 'video', src: '/clip.mp4' },
] });

/** The finding `run` is refused with, or null. @param {() => unknown} run */
function refusal(run) {
  try {
    run();
    return null;
  } catch (error) {
    assert.ok(error instanceof MailTransformError, String(error));
    return { ...error.finding };
  }
}
/** @param {string} path */
const overBudget = (path) => ({ code: 'mail-data', path, message: `needs more than ${STEPS} read steps` });

/** @param {number} depth @param {(value: unknown) => unknown} make */
const nest = (depth, make) => {
  /** @type {unknown} */ let value = 'leaf';
  for (let i = 0; i < depth; i++) value = make(value);
  return value;
};

test('a value at the depth cap is read, and one level more is refused at its path', () => {
  assert.equal(DEPTH, 256);
  // In the context's doc, which is read but not sent, so only the reader's own cap applies.
  /** @param {unknown} deep */
  const bound = (deep) => ({ ...context(), doc: { ...context().doc, deep } });
  /** @param {unknown} deep */
  const read = (deep) => refusal(() => transformWebToMail(section(), bound(deep)));
  assert.equal(read(nest(DEPTH - 1, (a) => ({ a }))), null);
  assert.deepEqual(read(nest(DEPTH, (a) => ({ a }))),
    { code: 'mail-data', path: 'doc.deep' + '.a'.repeat(DEPTH), message: `nests deeper than ${DEPTH} levels` });
  // A list's length is visited one level below the list.
  assert.equal(read(nest(DEPTH - 1, (a) => [a])), null);
  assert.equal(read(nest(DEPTH, (a) => [a]))?.message, `nests deeper than ${DEPTH} levels`);
});

test('a doubling graph is refused at the argument it hides in, never walked, and the next call runs whole', () => {
  /** @type {object} */ let shared = {};
  // Walked, this is a million million visits and never ends. So no clock is needed: a slow machine failed on one.
  for (let i = 0; i < 40; i++) shared = { left: shared, right: shared };
  assert.deepEqual(refusal(() => transformWebToMail(section({ shared }), context())), overBudget('section'));
  assert.deepEqual(refusal(() => transformWebToMail(section(), { ...context(), doc: { shared } })), overBudget('doc'));
  const mail = transformWebToMail(section(), context());
  assert.deepEqual(verifyMailIntegrity(section(), { ...mail, shared }, context()),
    { ok: false, findings: [overBudget('mail')] });
  assert.deepEqual(verifyMailIntegrity(section(), structuredClone(mail), context()), { ok: true, findings: [] });
});

test('a shared list spends a step for its length on every visit, a shared record does not', () => {
  const count = 340000;
  // In the context's doc, which is read but not sent, so only the read is spent.
  /** @param {unknown} many */
  const bound = (many) => ({ ...context(), doc: { ...context().doc, many } });
  assert.equal(refusal(() => transformWebToMail(section(), bound(new Array(count).fill({})))), null);
  assert.deepEqual(refusal(() => transformWebToMail(section(), bound(new Array(count).fill([])))), overBudget('doc'));
});

test('each key comparison of a sort spends a step', () => {
  const count = 150000;
  const record = Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${(i * 7919) % count}`, 0]));
  assert.equal(refusal(() => transformWebToMail(section({ many: new Array(count).fill(0) }), context())), null);
  assert.deepEqual(refusal(() => transformWebToMail(section({ many: record }), context())), overBudget('section'));
});

/** A section of `count` headings bound to one field whose schema entry holds `keys` extra keys.
 * @param {number} count @param {number} keys */
function fanOut(count, keys) {
  const extra = Object.fromEntries(Array.from({ length: keys }, (_, i) => [`k${i}`, i]));
  const web = { type: 'section', id: 'main', layout: {}, blocks: Array.from({ length: count },
    (_, i) => ({ id: `b${i}`, type: 'heading', level: 2, binding: { field: 'story.title' } })) };
  const bound = { doc: { story: { title: 'Bound' } },
    schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Title', extra }] } };
  return /** @type {const} */ ([web, bound]);
}

test('what the table copies is spent: a small input cannot fan out past the budget, and what fits checks', () => {
  const [web, bound] = fanOut(512, 2048);
  assert.deepEqual(refusal(() => transformWebToMail(web, bound)), overBudget('section'));
  assert.deepEqual(refusal(() => verifyMailIntegrity(web, {}, bound)), overBudget('section'));
  let fits = 1, refused = 512;
  while (refused - fits > 1) {
    const mid = (fits + refused) >> 1;
    if (refusal(() => transformWebToMail(...fanOut(mid, 256))) === null) fits = mid;
    else refused = mid;
  }
  const [largest, context] = fanOut(fits, 256);
  const mail = transformWebToMail(largest, context);
  assert.deepEqual(verifyMailIntegrity(largest, structuredClone(mail), context), { ok: true, findings: [] });
});

/** Runs `body` with `key` on `target` replaced by `value`, then puts the original back.
 * @template T @param {object} target @param {PropertyKey} key @param {unknown} value @param {() => T} body */
function replacing(target, key, value, body) {
  const before = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: false });
  try {
    return body();
  } finally {
    if (before) Object.defineProperty(target, key, before);
    else Reflect.deleteProperty(target, key);
  }
}

/** @type {Record<string, [object, PropertyKey, unknown]>} */
const replaced = {
  'Array.prototype.push': [Array.prototype, 'push', () => 0],
  'Array.prototype.map': [Array.prototype, 'map', () => []],
  'Array.prototype.flatMap': [Array.prototype, 'flatMap', () => []],
  'Array.prototype.every': [Array.prototype, 'every', () => true],
  'Array.prototype.some': [Array.prototype, 'some', () => false],
  'Array.prototype.sort': [Array.prototype, 'sort', function backwards() { return this.reverse(); }],
  'Array.prototype.toString': [Array.prototype, 'toString', () => 'x'],
  'Object.keys': [Object, 'keys', () => []],
  'Object.entries': [Object, 'entries', () => []],
  'Object.hasOwn': [Object, 'hasOwn', () => true],
  'Set.prototype.add': [Set.prototype, 'add', function same() { return this; }],
  'Set.prototype.has': [Set.prototype, 'has', () => false],
  'Set.prototype[Symbol.iterator]': [Set.prototype, Symbol.iterator, function* none() {}],
  'Map.prototype.has': [Map.prototype, 'has', () => true],
  'Map.prototype.values': [Map.prototype, 'values', function* none() {}],
  'Number.isInteger': [Number, 'isInteger', () => false],
  structuredClone: [globalThis, 'structuredClone', () => ({})],
};

test('built-ins replaced after load change no mail table and no integrity finding', () => {
  const mail = transformWebToMail(section(), context());
  const changed = structuredClone(mail);
  changed.chunks[0].nodes[0].content.text = 'Changed';
  Reflect.deleteProperty(changed, 'responsive');
  const findings = verifyMailIntegrity(section(), structuredClone(changed), context()).findings;
  assert.equal(findings.length, 2);
  for (const [name, [target, key, value]] of Object.entries(replaced)) {
    const candidates = [structuredClone(mail), structuredClone(changed)];
    const got = replacing(target, key, value, () => [transformWebToMail(section(), context()),
      verifyMailIntegrity(section(), candidates[0], context()),
      verifyMailIntegrity(section(), candidates[1], context())]);
    assert.deepEqual(got, [mail, { ok: true, findings: [] }, { ok: false, findings }], name);
  }
});

test('members planted on Object.prototype never stand in for the copies\' own', () => {
  const mail = transformWebToMail(section(), context());
  const changed = structuredClone(mail);
  Reflect.deleteProperty(changed, 'responsive');
  Reflect.deleteProperty(changed.ledger.entries[2], 'fallback');
  const findings = verifyMailIntegrity(section(), structuredClone(changed), context()).findings;
  assert.deepEqual(findings.map(({ path }) => path), ['responsive', 'ledger']);
  for (const key of ['fallback', 'responsive', 'layout', 'chunks', 'nodes', 'readingGroup', 'keepTogether', 'losses',
    'sectionData', 'content', 'sourceType', 'boundFields', 'ledger', 'columns', 'bands']) {
    const candidates = [structuredClone(mail), structuredClone(changed)];
    const planted = key === 'responsive' ? true : key === 'fallback' ? mail.ledger.entries[2].fallback : 'planted';
    const got = replacing(Object.prototype, key, planted, () => [transformWebToMail(section(), context()),
      verifyMailIntegrity(section(), candidates[0], context()),
      verifyMailIntegrity(section(), candidates[1], context())]);
    assert.deepEqual(got, [mail, { ok: true, findings: [] }, { ok: false, findings }], key);
  }
});
