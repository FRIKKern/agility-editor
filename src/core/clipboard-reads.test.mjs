// The clipboard reads what it is handed once, as own data, on built-ins taken at load: no Object.prototype or
// Array.prototype key, swapped built-in, proxy that answers twice, revoked proxy or chain of shared lists changes a
// copy or a paste, or escapes as anything but the clipboard's own refusal.
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePaste, parseClipboard, serializeClipboard } from './clipboard.js';

/** @type {import('./clipboard.js').ClipboardBlock} */
const title = { id: 'title', type: 'heading', heading: 'Stored title',
  binding: { field: 'page.title', mode: 'text', fallback: 'Fallback title' } };
const note = { id: 'note', type: 'paragraph', content: { nodes: [{ id: 'mark', text: 'Body' }] } };
const wire = serializeClipboard([title, note]);
/** @type {import('../model/binding.js').DocSchema} */
const schema = { type: 'page', fields: [{ name: 'page.title', type: 'string', title: 'Title' }] };
const OWN = /^Invalid Agility clipboard: /;

/** Runs `run`, giving back what it returned or threw. @param {() => unknown} run */
function outcome(run) {
  try {
    return run();
  } catch (error) {
    return error;
  }
}

test('keys planted on Object.prototype are never read as options, bindings or envelope parts', () => {
  const keys = ['schema', 'fieldMap', 'web', 'existingIds', 'kind', 'mode', 'fallback', 'blocks', 'binding'];
  /** @type {string[]} */ const reads = [];
  /** @type {unknown} */ let found;
  try {
    for (const key of keys) {
      Object.defineProperty(Object.prototype, key, { configurable: true, get() { reads.push(key); } });
    }
    Object.defineProperty(Object.prototype, 'detachMissing', { configurable: true, value: true });
    found = outcome(() => normalizePaste(wire, {}).blocks.map((block) => block.id));
  } finally {
    for (const key of [...keys, 'detachMissing']) Reflect.deleteProperty(Object.prototype, key);
  }
  for (const key of [...keys, 'detachMissing']) assert.equal(Object.hasOwn(Object.prototype, key), false);
  assert.deepEqual(reads, []);
  assert.deepEqual(found, ['paste-1', 'paste-2']);
});

test('swapped built-ins change no copy, parse or paste', () => {
  /** @type {import('./clipboard.js').PasteOptions} */
  const options = { schema, existingIds: ['paste-1'], web: { cols: 4, areas: { note: [1, 9, 3, 2] } } };
  const expected = [serializeClipboard([title, note]), parseClipboard(wire), normalizePaste(wire, options)];
  const boom = () => { throw new Error('swapped built-in ran'); };
  const saved = {
    stringify: JSON.stringify, parse: JSON.parse, keys: Object.keys, entries: Object.fromEntries, from: Array.from,
    isArray: Array.isArray, names: Object.getOwnPropertyNames, symbols: Object.getOwnPropertySymbols,
    proto: Object.getPrototypeOf, describe: Object.getOwnPropertyDescriptor, hasOwn: Object.hasOwn,
    ownKeys: Reflect.ownKeys, safe: Number.isSafeInteger, finite: Number.isFinite, min: Math.min, max: Math.max,
    map: Array.prototype.map, sort: Array.prototype.sort, some: Array.prototype.some, every: Array.prototype.every,
    at: Array.prototype.at, push: Array.prototype.push, iterator: Array.prototype[Symbol.iterator],
    trim: String.prototype.trim, matchAll: String.prototype.matchAll, setHas: Set.prototype.has,
    setAdd: Set.prototype.add, exec: RegExp.prototype.exec,
  };
  /** @type {unknown} */ let found;
  try {
    Object.assign(JSON, { stringify: boom, parse: boom });
    Object.assign(Object, { keys: boom, fromEntries: boom, getOwnPropertyNames: boom, getOwnPropertySymbols: boom,
      getPrototypeOf: boom, getOwnPropertyDescriptor: boom, hasOwn: boom });
    Object.assign(Array, { from: boom, isArray: boom });
    Object.assign(Number, { isSafeInteger: boom, isFinite: boom });
    Object.assign(Math, { min: boom, max: boom });
    Reflect.ownKeys = boom;
    Object.assign(Array.prototype, { map: boom, sort: boom, some: boom, every: boom, at: boom, push: boom,
      [Symbol.iterator]: boom });
    Object.assign(String.prototype, { trim: boom, matchAll: boom });
    Object.assign(Set.prototype, { has: boom, add: boom });
    RegExp.prototype.exec = boom;
    Array.prototype.length = 4;
    found = outcome(() => [serializeClipboard([title, note]), parseClipboard(wire), normalizePaste(wire, options)]);
  } finally {
    Object.assign(JSON, { stringify: saved.stringify, parse: saved.parse });
    Object.assign(Object, { keys: saved.keys, fromEntries: saved.entries, getOwnPropertyNames: saved.names,
      getOwnPropertySymbols: saved.symbols, getPrototypeOf: saved.proto, getOwnPropertyDescriptor: saved.describe,
      hasOwn: saved.hasOwn });
    Object.assign(Array, { from: saved.from, isArray: saved.isArray });
    Object.assign(Number, { isSafeInteger: saved.safe, isFinite: saved.finite });
    Object.assign(Math, { min: saved.min, max: saved.max });
    Reflect.ownKeys = saved.ownKeys;
    Object.assign(Array.prototype, { map: saved.map, sort: saved.sort, some: saved.some, every: saved.every,
      at: saved.at, push: saved.push, [Symbol.iterator]: saved.iterator });
    Object.assign(String.prototype, { trim: saved.trim, matchAll: saved.matchAll });
    Object.assign(Set.prototype, { has: saved.setHas, add: saved.setAdd });
    RegExp.prototype.exec = saved.exec;
    Array.prototype.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(JSON.stringify, saved.stringify);
  assert.deepEqual(found, expected);
});

test('revoked and throwing proxies are refused as the clipboard’s own TypeError', () => {
  const revocable = Proxy.revocable({}, {});
  revocable.revoke();
  const trap = new Error('trap ran');
  const throwing = new Proxy({}, { ownKeys() { throw trap; } });
  const cases = [
    () => serializeClipboard([{ ...note, content: revocable.proxy }]),
    () => serializeClipboard([{ ...note, content: throwing }]),
    () => normalizePaste(wire, /** @type {never} */ (revocable.proxy)),
    () => normalizePaste(wire, { web: { cols: 4, areas: throwing } }),
    () => normalizePaste(wire, { schema: /** @type {never} */ ({ fields: revocable.proxy }) }),
    () => normalizePaste(wire, /** @type {never} */ (null)),
  ];
  for (const run of cases) {
    const error = outcome(run);
    assert.notEqual(error, trap);
    assert.ok(error instanceof TypeError && OWN.test(error.message), String(error));
  }
});

test('a Web area is read exactly: no hole filled from Array.prototype, no stray key', () => {
  const holed = [1, 1, 2];
  holed.length = 4;
  const stray = Object.assign([1, 1, 2, 2], { extra: 1 });
  /** @type {unknown[]} */ const found = [];
  try {
    Array.prototype[3] = 2;
    for (const area of [holed, stray]) {
      const web = { cols: 4, areas: { note: /** @type {never} */ (area) } };
      found.push(outcome(() => normalizePaste(wire, { web }).places));
    }
  } finally {
    Reflect.deleteProperty(Array.prototype, 3);
    Array.prototype.length = 0;
  }
  assert.equal(Object.hasOwn(Array.prototype, 3), false);
  for (const error of found) assert.match(String(/** @type {Error} */ (error)?.message), /four integer Web grid/);
  assert.equal(Array.prototype.length, 0);
});
