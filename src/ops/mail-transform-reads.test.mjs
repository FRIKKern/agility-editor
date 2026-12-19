// mail-transform reads its section, context and mail candidate once per call, by one reader: an accessor never runs,
// a trap that throws is refused at its argument, a callable is refused before a trap fires, and what a hidden or
// symbol key holds is visited before the key is refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as mailTransform from './mail-transform.js';

const { MailTransformError } = mailTransform;
/** @typedef {import('./mail-context.js').BindingContext} BindingContext */
/** The transform, taking whatever caller value a test hands it. @param {unknown} section @param {unknown} [context] */
const transformWebToMail = (section, context) => mailTransform.transformWebToMail(section,
  /** @type {BindingContext} */ (context));
/** The integrity check, taking whatever caller value a test hands it.
 * @param {unknown} section @param {unknown} mail @param {unknown} [context] */
const verifyMailIntegrity = (section, mail, context) => mailTransform.verifyMailIntegrity(section, mail,
  /** @type {BindingContext} */ (context));

const context = () => ({ doc: { story: { title: 'Bound news' } },
  schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story heading' }] } });
/** @param {Record<string, unknown>} [extra] */
const section = (extra = {}) => ({ type: 'section', id: 'main', layout: {}, blocks: [
  { id: 'title', type: 'heading', level: 2, binding: { field: 'story.title' } },
  { id: 'body', type: 'paragraph', text: 'A note', ...extra },
] });

/** A proxy over `target` that logs each trap by name before it forwards. @param {object} target
 * @param {PropertyKey[]} log */
function watch(target, log) {
  return new Proxy(target, new Proxy({}, { get: (_, trap) => (/** @type {unknown[]} */ ...args) => {
    log.push(trap);
    return Reflect.apply(/** @type {Function} */ (Reflect[/** @type {keyof typeof Reflect} */ (trap)]), Reflect,
      args);
  } }));
}

/** The finding `run` is refused with. @param {() => unknown} run */
function refusal(run) {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof MailTransformError, String(error));
    return { ...error.finding };
  }
  return assert.fail('expected a refusal');
}

/** @param {string} path @param {string} message */
const data = (path, message) => ({ code: 'mail-data', path, message });
const UNREADABLE = 'expected JSON data that can be read', DATA = 'expected enumerable data properties';
const PLAIN = 'expected acyclic JSON data', DENSE = 'expected a dense list';

test('one reader per call: an object shared by section, doc and mail is read once, and again on the next call', () => {
  /** @type {PropertyKey[]} */ const log = [];
  const shared = watch({ note: 'kept', list: [1, 2] }, log);
  const web = section({ meta: shared });
  const bound = { ...context(), doc: { ...context().doc, meta: shared } };
  const mail = transformWebToMail(web, bound);
  assert.deepEqual(log.filter((trap) => trap === 'ownKeys'), ['ownKeys']);
  log.length = 0;
  const candidate = { ...structuredClone(mail), meta: shared };
  const { findings } = verifyMailIntegrity(web, candidate, bound);
  assert.deepEqual(findings, []);
  assert.deepEqual(log.filter((trap) => trap === 'ownKeys'), ['ownKeys']);
  assert.deepEqual(log.filter((trap) => trap === 'get' || trap === 'has' || trap === 'apply'), []);
  const plain = transformWebToMail(section({ meta: { note: 'kept', list: [1, 2] } }), context());
  assert.deepEqual(mail, plain);
});

test('a context the section already holds is taken from what the call read, never touched again', () => {
  /** @type {PropertyKey[]} */ const log = [];
  const bound = watch(context(), log);
  const mail = transformWebToMail(section({ meta: bound }), bound);
  assert.deepEqual(log.filter((trap) => trap === 'ownKeys'), ['ownKeys']);
  assert.equal(log.filter((trap) => trap === 'getOwnPropertyDescriptor').length, 2);
  assert.deepEqual(log.filter((trap) => trap === 'get'), []);
  assert.deepEqual(mail.chunks[0].nodes[0].boundFields.map(({ value }) => value), ['Bound news']);
});

test('a revoked proxy or a throwing trap is refused at its argument, and what a trap threw never escapes', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const planted = new Error('planted');
  const loud = new Proxy({}, { ownKeys() { throw planted; } });
  for (const bad of [proxy, loud]) {
    assert.deepEqual(refusal(() => transformWebToMail(bad)), data('section', UNREADABLE));
    assert.deepEqual(refusal(() => transformWebToMail(section({ meta: bad }))), data('section', UNREADABLE));
    assert.deepEqual(refusal(() => transformWebToMail(section(), { ...context(), doc: bad })), data('doc', UNREADABLE));
    const schema = { type: 'page', fields: [bad] };
    assert.deepEqual(refusal(() => transformWebToMail(section(), { ...context(), schema })),
      data('schema', UNREADABLE));
    const mail = transformWebToMail(section(), context());
    assert.deepEqual(verifyMailIntegrity(section(), { ...mail, bad }, context()),
      { ok: false, findings: [data('mail', UNREADABLE)] });
  }
});

test('no accessor runs, enumerable or hidden, string or symbol keyed, on a record or a list, in any argument', () => {
  let called = 0;
  const getter = { get() { called++; return 1; } };
  const enumerable = Object.defineProperty({}, 'a', { ...getter, enumerable: true });
  const hidden = Object.defineProperty({}, 'a', getter);
  const symbol = Object.defineProperty({}, Symbol('s'), { ...getter, enumerable: true });
  const item = Object.defineProperty([0], 0, { ...getter, enumerable: true });
  for (const bad of [enumerable, hidden, symbol, item]) {
    assert.deepEqual(refusal(() => transformWebToMail(section({ meta: bad }))), data('section.blocks.1.meta', DATA));
    assert.deepEqual(refusal(() => transformWebToMail(section(), { ...context(), doc: { bad } })),
      data('doc.bad', DATA));
    const mail = transformWebToMail(section(), context());
    assert.deepEqual(verifyMailIntegrity(section(), { ...mail, bad }, context()).findings, [data('mail.bad', DATA)]);
  }
  assert.equal(called, 0);
});

test('a function or a callable proxy is refused before any trap can fire, a context too', () => {
  /** @type {PropertyKey[]} */ const log = [];
  const callables = () => [() => 1, watch(function hook() {}, log), class Kept {}];
  for (const bad of callables()) {
    assert.deepEqual(refusal(() => transformWebToMail(bad)), data('section', PLAIN));
    assert.deepEqual(refusal(() => transformWebToMail(section({ meta: bad }))), data('section.blocks.1.meta', PLAIN));
    assert.deepEqual(refusal(() => transformWebToMail(section(), bad)),
      data('context', 'expected a context that can be read'));
    const mail = transformWebToMail(section(), context());
    assert.deepEqual(verifyMailIntegrity(section(), { ...mail, bad }, context()).findings, [data('mail.bad', PLAIN)]);
  }
  assert.deepEqual(log, []);
});

test('the value behind a symbol or hidden key is visited before the key is refused', () => {
  /** @type {PropertyKey[]} */ const log = [];
  assert.deepEqual(refusal(() => transformWebToMail(section({ meta: { [Symbol('s')]: watch({ a: 1 }, log) } }))),
    data('section.blocks.1.meta', 'expected string keys'));
  assert.ok(log.includes('ownKeys'));
  const loop = {};
  Object.defineProperty(loop, 'self', { value: loop });
  assert.deepEqual(refusal(() => transformWebToMail(section({ meta: loop }))),
    data('section.blocks.1.meta.self', PLAIN));
  const symbolLoop = {};
  Object.defineProperty(symbolLoop, Symbol('s'), { value: symbolLoop, enumerable: true });
  assert.deepEqual(refusal(() => transformWebToMail(section({ meta: symbolLoop }))),
    data('section.blocks.1.meta.<symbol>', PLAIN));
  assert.deepEqual(refusal(() => transformWebToMail(section({ meta: Object.defineProperty({}, 'h', { value: 1 }) }))),
    data('section.blocks.1.meta', DATA));
});

test('a hole, a trailing hole, a stray key or a lying length is refused before an item is described', () => {
  const stray = Object.assign([1], { x: 2 }), symbolList = Object.assign([1], { [Symbol('s')]: 2 });
  // eslint-disable-next-line no-sparse-arrays
  for (const meta of [[1, , 2], [1, 2, ,], new Array(3), stray, symbolList]) {
    assert.deepEqual(refusal(() => transformWebToMail(section({ meta }))), data('section.blocks.1.meta', DENSE));
  }
  /** @type {PropertyKey[]} */ const log = [];
  const lying = new Proxy(['a'], { ownKeys: () => ['0', '1', 'length'],
    getOwnPropertyDescriptor(target, key) { log.push(key); return Reflect.getOwnPropertyDescriptor(target, key); } });
  assert.deepEqual(refusal(() => transformWebToMail(section({ meta: lying }))), data('section.blocks.1.meta', DENSE));
  assert.deepEqual(log, ['length']);
});

test('a list\'s length is described once per call, so a trap that throws the second time changes nothing', () => {
  let lengths = 0;
  const once = new Proxy(['a', 'b'], { getOwnPropertyDescriptor(target, key) {
    if (key === 'length' && ++lengths > 1) throw new Error('described twice');
    return Reflect.getOwnPropertyDescriptor(target, key);
  } });
  const mail = transformWebToMail(section({ meta: once }), context());
  assert.equal(lengths, 1);
  assert.deepEqual(mail, transformWebToMail(section({ meta: ['a', 'b'] }), context()));
});

test('a candidate that is also the context has its doc and schema described once per call', () => {
  const mail = transformWebToMail(section(), context());
  /** @type {PropertyKey[]} */ const seen = [];
  const both = new Proxy({ ...structuredClone(mail), ...context() }, { getOwnPropertyDescriptor(target, key) {
    if ((key === 'doc' || key === 'schema') && seen.includes(key)) throw new Error('described twice');
    seen.push(key);
    return Reflect.getOwnPropertyDescriptor(target, key);
  } });
  assert.deepEqual(verifyMailIntegrity(section(), both, both), { ok: true, findings: [] });
  assert.deepEqual(seen.filter((key) => key === 'doc' || key === 'schema'), ['doc', 'schema']);
});
