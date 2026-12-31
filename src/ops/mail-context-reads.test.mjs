// mail-context's reads and refusals hold when the world around them changes after load: a built-in replaced later,
// a Map whose methods lie, or a setter planted on a prototype for a refusal's fields changes nothing it returns or
// throws, and no getter of the context runs.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { bindingContext, MailTransformError, refuse } from './mail-context.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, hasOwn = Object.hasOwn, ProxyCtor = Proxy, MapProto = Map.prototype;
/** A descriptor with no prototype, so a planted `get` or `set` cannot join it.
 * @param {PropertyDescriptor} fields @returns {PropertyDescriptor} */
const entry = (fields) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...fields });

/** Runs `body` with `fields` (descriptors) on `target`, then puts back what they replaced, whatever happens.
 * @param {object} target @param {Record<PropertyKey, PropertyDescriptor>} fields @param {() => void} body */
function planted(target, fields, body) {
  const names = ownKeys(fields), before = names.map((name) => describe(target, name));
  try {
    for (let i = 0; i < names.length; i += 1) {
      define(target, names[i], entry({ configurable: true, ...fields[/** @type {string} */ (names[i])] }));
    }
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      const was = before[i];
      if (was) define(target, names[i], entry(was));
      else remove(target, names[i]);
    }
  }
}

/** What `run` throws. @param {() => unknown} run @returns {unknown} */
function thrown(run) {
  try { run(); } catch (error) { return error; }
  return undefined;
}

/** The finding of a MailTransformError whose name and finding are its own data. @param {unknown} caught */
function finding(caught) {
  ok(caught instanceof MailTransformError, `expected a MailTransformError, got ${String(caught)}`);
  for (const key of ['name', 'finding']) ok(hasOwn(caught, key) && hasOwn(describe(caught, key) ?? {}, 'value'), key);
  equal(caught.name, 'MailTransformError');
  return { ...caught.finding };
}

const context = () => ({ doc: { story: { title: 'Bound news' } },
  schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story heading' }] } });
const fake = entry({ value: () => { throw new Error('a replaced built-in ran'); }, writable: true });
const ACCESSOR = { code: 'mail-data', path: 'context', message: 'expected doc and schema as data properties' };
const UNREADABLE = { code: 'mail-data', path: 'context', message: 'expected a context that can be read' };

test('built-ins replaced after load change neither which context refusal comes back nor its shape', () => {
  let calls = 0;
  const sly = define({}, 'doc', entry({ enumerable: true, get() { calls += 1; return {}; } }));
  const loud = new ProxyCtor({}, { getOwnPropertyDescriptor() { throw new Error('a trap ran'); } });
  /** @type {unknown[]} */ const got = [];
  planted(Object, { getOwnPropertyDescriptor: fake, hasOwn: entry({ value: () => true, writable: true }) }, () => {
    planted(Reflect, { defineProperty: fake, getOwnPropertyDescriptor: fake }, () => {
      planted(Array.prototype, { map: fake, some: fake }, () => {
        got.push(thrown(() => bindingContext(sly)), thrown(() => bindingContext(loud)));
      });
    });
  });
  deepEqual(finding(got[0]), ACCESSOR);
  deepEqual(finding(got[1]), UNREADABLE);
  equal(calls, 0, 'no getter of the context runs');
});

test('a replaced Map, or Map methods that lie, neither break nor bend the field schema', () => {
  const shown = { type: 'page', fields: [{ name: 'a', type: 'string', title: 'A' },
    { name: 'b', type: 'string', title: 'B', required: true }] };
  /** @type {ReturnType<typeof bindingContext> | undefined} */ let read;
  /** @type {unknown} */ let error;
  planted(globalThis, { Map: fake }, () => {
    planted(MapProto, { has: entry({ value: () => true, writable: true }), set: fake }, () => {
      error = thrown(() => { read = bindingContext({ doc: {}, schema: shown }); });
    });
  });
  equal(error, undefined);
  const fields = /** @type {ReturnType<typeof bindingContext>} */ (read).fields;
  deepEqual([...fields.keys()], ['a', 'b']);
  deepEqual(fields.get('b'), { name: 'b', type: 'string', title: 'B', required: true });
  const twice = { type: 'page', fields: [shown.fields[0], shown.fields[0]] };
  deepEqual(finding(thrown(() => bindingContext({ doc: {}, schema: twice }))), { code: 'mail-schema',
    path: 'schema.fields', message: 'expected unique safe field names, types, titles and required flags' });
});

test('setters planted on prototypes for a refusal\'s name and finding never run', () => {
  /** @type {string[]} */ const ran = [];
  const trap = (/** @type {string} */ key) => entry({ get() { return 'planted'; }, set() { ran.push(key); } });
  /** @type {unknown[]} */ const got = [];
  planted(Object.prototype, { finding: trap('finding') }, () => {
    planted(Error.prototype, { name: trap('name') }, () => {
      got.push(thrown(() => refuse('mail-data', 'doc', 'expected JSON data')));
      got.push(thrown(() => bindingContext(define({}, 'schema', entry({ get: () => ({}) })))));
    });
  });
  deepEqual(ran, []);
  deepEqual(finding(got[0]), { code: 'mail-data', path: 'doc', message: 'expected JSON data' });
  deepEqual(finding(got[1]), ACCESSOR);
  equal(/** @type {Error} */ (got[0]).message, 'doc: expected JSON data');
});

test('the context and its fields are still honoured once nothing is planted', () => {
  const { doc, fields } = bindingContext(context());
  deepEqual(doc, { story: { title: 'Bound news' } });
  deepEqual([...fields.keys()], ['story.title']);
  deepEqual(finding(thrown(() => bindingContext({ schema: { type: 'page' } }))), { code: 'mail-schema', path: 'schema',
    message: 'expected document values and a field schema' });
});
