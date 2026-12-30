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
const DENSE = 'expected a dense list';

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
