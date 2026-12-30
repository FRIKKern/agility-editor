import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './block-template-ids.js';

// Hostile input is the point, so the declared types do not apply here.
const { mint, mintGroup, reservedNames } = /** @type {any} */ (typed);

/** A plain template state: one bound block, one document value and two fields. */
const state = (/** @type {any} */ blocks, /** @type {any} */ fields = [{ name: 'title' }, { name: 'body.lead' }]) => ({
  section: { id: 's1', blocks }, schema: { fields }, doc: { headline: 'x' },
});
const sorted = (/** @type {Set<string>} */ names) => [...names].sort();
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); }, getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };
/** @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Runs `body` with `keys` planted on `proto`, then deletes them and puts back what they replaced, Array.prototype's
 * length too. @param {any} proto @param {any} keys @param {() => any} body */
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

const ORDINARY = ['b1', 'body', 'headline', 's1', 'title'];

test('Object.prototype supplies no id, binding, field, name or state part', () => {
  const got = planted(Object.prototype, { id: 'planted-id', binding: { field: 'planted' }, name: 'planted-name' },
    () => sorted(reservedNames(state([{ id: 'b1', binding: { field: 'body.text' } }, { type: 'text' }],
      [{ name: 'title' }, { name: 'body.lead' }, {}]))));
  deepEqual(got, ORDINARY);
  const inherited = planted(Object.prototype, { section: { id: 'ghost', blocks: [{ id: 'ghost-b' }] } },
    () => sorted(reservedNames({ schema: { fields: [] }, doc: {} })));
  deepEqual(inherited, []);
});

test('getters on the state, a block, a binding or a field never run', () => {
  let calls = 0;
  const getter = (/** @type {string} */ value) => ({ get() { calls += 1; return value; }, enumerable: true });
  const block = Object.defineProperty({ type: 'text' }, 'id', getter('got-id'));
  const bound = { id: 'b2', binding: Object.defineProperty({}, 'field', getter('got-field')) };
  const field = Object.defineProperty({}, 'name', getter('got-name'));
  const doc = Object.defineProperty(state([block, bound], [field]), 'schema', getter('x'));
  const got = attempt(() => sorted(reservedNames(doc)));
  equal(calls, 0);
  deepEqual(got, ['b2', 'headline', 's1']);
});

test('a hostile or revoked proxy reads as no data and never throws', () => {
  const got = attempt(() => sorted(reservedNames({
    section: { id: 's1', blocks: [{ id: 'b1' }, hostile(), revoked()] }, schema: { fields: hostile() }, doc: hostile(),
  })));
  deepEqual(got, ['b1', 's1']);
  deepEqual(attempt(() => sorted(reservedNames(state(revoked(), revoked())))), ['headline', 's1']);
  deepEqual(attempt(() => sorted(reservedNames(hostile()))), []);
});
