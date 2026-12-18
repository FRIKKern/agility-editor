// transformWebToMail and verifyMailIntegrity read their context once, as data: null is no context, and a getter, a
// proxy that throws or is revoked, or a section or document a proxy makes unreadable is a MailTransformError, never
// a TypeError or what a trap threw. A key only Object.prototype holds is never read as the section's, a block's or
// an intent's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MailTransformError, transformWebToMail, verifyMailIntegrity } from './mail-transform.js';

/** @returns {any} */
const section = () => ({ type: 'section', id: 'main', layout: {}, blocks: [
  { id: 'title', type: 'heading', level: 2, heading: 'News', binding: { field: 'story.title' } },
  { id: 'one', type: 'paragraph', text: 'One' },
  { id: 'two', type: 'paragraph', text: 'Two' },
  { id: 'leaf', type: 'figure', alt: 'A leaf' },
] });
/** @returns {any} */
const context = () => ({ doc: { story: { title: 'Bound news' } },
  schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story heading' }] } });
const trap = () => { throw new Error('trap'); };
const hostile = () => new Proxy({}, { get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap,
  getPrototypeOf: trap });
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
/** @param {() => unknown} run @param {string} path */
const refusedAt = (run, path) => assert.throws(run, (error) => {
  assert.ok(error instanceof MailTransformError, String(error));
  assert.deepEqual([error.finding.code, error.finding.path], ['mail-data', path]);
  return true;
});
/** Runs `run` with `key` set on Object.prototype, and takes it off again whatever happens.
 * @param {string} key @param {unknown} value @param {() => void} run */
function polluted(key, value, run) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  try {
    run();
  } finally {
    delete /** @type {any} */ (Object.prototype)[key];
  }
}

test('null context is no context, for the transform and its integrity check', () => {
  const unbound = section().blocks.slice(1);
  const web = { ...section(), blocks: unbound };
  const mail = transformWebToMail(web);
  assert.deepEqual(transformWebToMail(web, null), mail);
  assert.deepEqual(verifyMailIntegrity(web, structuredClone(mail), null), { ok: true, findings: [] });
});

test('a context that throws, is revoked or holds a getter is refused at context, never thrown through', () => {
  let ran = false;
  const getter = Object.defineProperty({}, 'doc', { enumerable: true, get: () => { ran = true; return {}; } });
  for (const bad of [hostile(), revoked(), getter]) {
    refusedAt(() => transformWebToMail(section(), /** @type {any} */ (bad)), 'context');
    refusedAt(() => verifyMailIntegrity(section(), {}, /** @type {any} */ (bad)), 'context');
  }
  assert.equal(ran, false, 'no getter of the context runs');
});

test('a section or document a proxy makes unreadable is a mail-data refusal', () => {
  for (const bad of [hostile(), revoked()]) {
    refusedAt(() => transformWebToMail(bad), 'section');
    refusedAt(() => transformWebToMail(section(), { ...context(), doc: bad }), 'doc');
    refusedAt(() => transformWebToMail({ ...section(), blocks: [bad] }), 'section');
  }
});

test('the context is read once, and its data is still honoured', () => {
  let reads = 0;
  const counted = new Proxy(context(), {
    get: (target, key) => { reads++; return Reflect.get(target, key); },
    getOwnPropertyDescriptor: (target, key) => { reads++; return Reflect.getOwnPropertyDescriptor(target, key); },
  });
  const mail = transformWebToMail(section(), context());
  const changed = structuredClone(mail);
  changed.chunks[0].nodes[0].content.heading = 'Changed';
  const { findings } = verifyMailIntegrity(section(), changed, counted);
  assert.deepEqual(findings.map(({ code, message }) => [code, message]),
    [['mail-block-changed', 'changed “Bound news”']]);
  assert.equal(reads, 2, 'doc and schema, once each, though a finding names the block from them');
  const [title] = mail.chunks[0].nodes;
  assert.deepEqual(title.boundFields.map(({ field, value }) => [field.name, value]), [['story.title', 'Bound news']]);
});

test('Object.prototype never stands in for the context, an intent or a block field', () => {
  const plain = JSON.stringify(transformWebToMail(section(), context()));
  const pollutions = /** @type {[string, unknown][]} */ ([['readingGroup', 'all'], ['keepTogether', true],
    ['priority', 9], ['fallbackKind', 'card'], ['src', '/elsewhere.png'], ['caption', 'Not written'],
    ['child', { src: '/child.png' }], ['level', 9]]);
  for (const [key, value] of pollutions) {
    polluted(key, value, () => assert.equal(JSON.stringify(transformWebToMail(section(), context())), plain, key));
  }
  const unbound = { ...section(), blocks: section().blocks.slice(1) };
  const bare = JSON.stringify(transformWebToMail(unbound));
  polluted('schema', { type: 'page', fields: 7 },
    () => assert.equal(JSON.stringify(transformWebToMail(unbound)), bare));
  polluted('doc', 7, () => assert.equal(JSON.stringify(transformWebToMail(unbound, {})), bare));
  const blank = { ...section(), blocks: [{ id: 'h', type: 'heading', level: 2 }, { id: 'p', type: 'paragraph' }] };
  const omitted = transformWebToMail(blank).ledger.losses;
  polluted('heading', 'Not written', () => assert.deepEqual(transformWebToMail(blank).ledger.losses, omitted));
});

test('an inherited intent or boundFieldRefs is never read as a block\'s', () => {
  const unbound = { ...section(), blocks: section().blocks.slice(1) };
  const plain = JSON.stringify(transformWebToMail(unbound));
  polluted('boundFieldRefs', 7, () => assert.equal(JSON.stringify(transformWebToMail(unbound)), plain));
  polluted('intent', { readingGroup: 'all', keepTogether: true },
    () => assert.equal(JSON.stringify(transformWebToMail(unbound)), plain));
  const withContext = JSON.stringify(transformWebToMail(unbound, context()));
  polluted('binding', { field: 'story.title' },
    () => assert.equal(JSON.stringify(transformWebToMail(unbound, context())), withContext));
});

test('a schema and its fields must hold their own fields, name, type and title', () => {
  /** @param {unknown} schema @param {string} path */
  const refused = (schema, path) => assert.throws(() => transformWebToMail(section(), { ...context(), schema }),
    (error) => error instanceof MailTransformError && error.finding.code === 'mail-schema'
      && error.finding.path === path);
  polluted('fields', [], () => refused({ type: 'page' }, 'schema'));
  const untitled = { type: 'page', fields: [{ name: 'story.title', type: 'string' }] };
  polluted('title', 'Story heading', () => refused(untitled, 'schema.fields'));
  polluted('type', 'string', () => refused({ type: 'page', fields: [{ name: 'story.title', title: 'T' }] },
    'schema.fields'));
  polluted('name', 'story.title', () => refused({ type: 'page', fields: [{ type: 'string', title: 'T' }] },
    'schema.fields'));
  polluted('required', 'yes', () => assert.equal(transformWebToMail(section(), context()).id, 'main'));
});

test('a block without its own intent, id or type never runs a getter Object.prototype holds for one', () => {
  const unbound = { ...section(), blocks: section().blocks.slice(1) };
  const clean = transformWebToMail(unbound, context());
  /** @type {string[]} */ const ran = [];
  for (const key of ['intent', 'id', 'type']) {
    Object.defineProperty(Object.prototype, key, { configurable: true, get: () => { ran.push(key); return 'x'; } });
  }
  let mail;
  try {
    mail = transformWebToMail(unbound, context());
  } finally {
    for (const key of ['intent', 'id', 'type']) delete /** @type {any} */ (Object.prototype)[key];
  }
  assert.deepEqual(ran, [], 'no inherited getter runs');
  assert.deepEqual(mail, clean);
});
