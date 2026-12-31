import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './import-fe.js';
import { DEPTH, reader, STEPS } from './import-fe-read.js';

/** Each export, taking caller data of any shape, as page code may pass it.
 * @template {(...args: never[]) => unknown} F @param {F} fn */
const loose = (fn) => /** @type {(...args: unknown[]) => ReturnType<F>} */ (/** @type {unknown} */ (fn));
const importFluidSection = loose(typed.importFluidSection), auditFluidImport = loose(typed.auditFluidImport);

const source = () => ({ id: 's', blocks: [{ id: 'a', type: 'paragraph',
  wide: { rowStart: 1, colStart: 1, rowEnd: 3, colEnd: 5 } }] });
/** `count` lists wrapped around a zero. @param {number} count @returns {unknown} */
const nest = (count) => count === 0 ? 0 : [nest(count - 1)];
/** @param {string | RegExp} message */
const refused = (message) => ({ name: 'OpRefused', code: 'fluid-import', message });

test('data nested past DEPTH refuses as too deep, and data at DEPTH reads to the next refusal', () => {
  assert.throws(() => importFluidSection({ ...source(), extra: nest(DEPTH - 1) }),
    refused('source: expected a plain record with supported fields'));
  assert.throws(() => importFluidSection({ ...source(), extra: nest(DEPTH) }),
    refused(new RegExp(`^source(\\.extra)(\\.0)+: expected data at most ${DEPTH} deep$`)));
  const audit = auditFluidImport({ blocks: nest(DEPTH + 1) });
  assert.equal(audit.findings[0].message, `expected data at most ${DEPTH} deep`);
});

test('a memo hit is charged as a fresh read, while each own key is described once per call', () => {
  const items = 60000;
  assert.ok(3 * 2 * items < STEPS && 5 * 2 * items > STEPS);
  const shared = Array.from({ length: items }, (_, i) => i);
  let described = 0;
  const counted = new Proxy(shared, {
    getOwnPropertyDescriptor(target, key) { described++; return Reflect.getOwnPropertyDescriptor(target, key); },
  });
  assert.throws(() => importFluidSection({ ...source(), extra: [counted, counted, counted] }),
    refused('source: expected a plain record with supported fields'));
  assert.equal(described, items + 1);
  assert.throws(() => importFluidSection({ ...source(), extra: [counted, counted, counted, counted, counted] }),
    refused(`source.extra.4: expected at most ${STEPS} reads`));
});

test('every own key and every key comparison is charged: a wide record refuses where a long list does not', () => {
  const count = 60000;
  const wide = {};
  for (let i = 0; i < count; i++) wide[`k${(i * 7919) % count}`] = i;
  assert.throws(() => importFluidSection({ ...source(), extra: wide }), refused(/^source\.extra: expected at most/));
  assert.throws(() => importFluidSection({ ...source(), extra: Array.from({ length: count }, () => 1) }),
    refused('source: expected a plain record with supported fields'));
  const keyed = new Proxy({}, { ownKeys: () => Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`),
    getOwnPropertyDescriptor() { throw new Error('described before the keys were charged'); } });
  assert.throws(() => importFluidSection(keyed), refused(`source: expected at most ${STEPS} reads`));
});

test('one reader keeps a refusal: the same failing proxy read twice gives it again and runs no trap', () => {
  const log = [];
  const failing = new Proxy({ ok: 1 }, {
    ownKeys(target) { log.push('ownKeys'); return [...Reflect.ownKeys(target), 'bad']; },
    getOwnPropertyDescriptor(target, key) {
      log.push(`describe ${String(key)}`);
      return key === 'bad' ? { get: () => 1, enumerable: true, configurable: true }
        : Reflect.getOwnPropertyDescriptor(target, key);
    },
    getPrototypeOf(target) { log.push('getPrototypeOf'); return Reflect.getPrototypeOf(target); },
  });
  const read = reader();
  assert.throws(() => read.read(failing, 'first'), refused('first: expected enumerable data properties'));
  const traps = log.length;
  assert.throws(() => read.read(failing, 'second'), refused('second: expected enumerable data properties'));
  assert.throws(() => read.read({ inner: failing }, 'third'),
    refused('third.inner: expected enumerable data properties'));
  const holder = { inner: failing };
  const again = reader();
  assert.throws(() => again.read(holder, 'a'), refused('a.inner: expected enumerable data properties'));
  assert.throws(() => again.read(holder, 'b'), refused('b.inner: expected enumerable data properties'));
  assert.equal(log.length, 2 * traps);
});

test('the memo is asked first: a proxy revoked after its read keeps its answer, in a fresh copy', () => {
  const { proxy, revoke } = Proxy.revocable({ id: 'x', list: [1, 2] }, {});
  const read = reader();
  const first = read.read(proxy, 'v');
  revoke();
  const second = read.read(proxy, 'v');
  assert.deepEqual(second, first);
  assert.notEqual(second, first);
  assert.equal(Object.getPrototypeOf(second), null);
  assert.throws(() => reader().read(proxy, 'v'), refused('v: expected plain, acyclic data'));
});

test('a cycle refuses at the value that ends it, and its refusal is kept for the call', () => {
  const loop = { id: 'x' };
  Object.assign(loop, { self: [loop] });
  const read = reader();
  assert.throws(() => read.read(loop, 'v'), refused('v.self.0: expected acyclic JSON data'));
  assert.throws(() => read.read(loop, 'w'), refused('w.self.0: expected acyclic JSON data'));
});
