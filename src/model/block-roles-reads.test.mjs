import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateHeadingLevels, validateLandmarksAndMedia, validateReadingOrderRoleParity } from './block-roles.js';

/** @typedef {import('./types.js').Finding} Finding */
/** @param {Finding[]} findings */
const codes = (findings) => findings.map(({ code, path }) => `${code} ${path}`);
/** @type {(blocks: unknown) => Finding[]} */ const heading = /** @type {any} */ (validateHeadingLevels);
/** @type {(blocks: unknown, options?: unknown) => Finding[]} */
const landmarks = /** @type {any} */ (validateLandmarksAndMedia);
/** @type {(web: unknown, surface: string, target: unknown) => Finding[]} */
const parity = /** @type {any} */ (validateReadingOrderRoleParity);
/** @type {any} */ const ArrayProto = Array.prototype;

/** Runs `run` with `plants` defined on their targets, then restores every key and Array.prototype's length. Index
 * loops only, as a plant may replace the array iterator. @template T @param {[any, PropertyKey, unknown][]} plants
 * @param {() => T} run @returns {T} */
function planted(plants, run) {
  const saved = plants.map((plant) => Object.getOwnPropertyDescriptor(plant[0], plant[1]));
  const length = ArrayProto.length;
  try {
    for (let i = 0; i < plants.length; i++) {
      const target = plants[i][0], key = plants[i][1], value = plants[i][2];
      Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
    }
    return run();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      if (saved[i]) Object.defineProperty(plants[i][0], plants[i][1], saved[i]);
      else delete plants[i][0][plants[i][1]];
    }
    ArrayProto.length = length;
  }
}

/** A proxy that counts each read of each key, by get and by descriptor. @param {object} target */
function counted(target) {
  /** @type {Record<string, number>} */ const reads = {};
  const count = (/** @type {PropertyKey} */ key) => { reads[String(key)] = (reads[String(key)] ?? 0) + 1; };
  const proxy = new Proxy(target, {
    get(on, key, receiver) { count(key); return Reflect.get(on, key, receiver); },
    getOwnPropertyDescriptor(on, key) { count(key); return Reflect.getOwnPropertyDescriptor(on, key); },
  });
  return { proxy, reads };
}

const hostile = () => new Proxy([], new Proxy({}, { get() { return () => { throw new Error('trap'); }; } }));
const revoked = () => { const { proxy, revoke } = Proxy.revocable([], {}); revoke(); return proxy; };
const revokedRecord = () => { const { proxy, revoke } = Proxy.revocable({}, {}); revoke(); return proxy; };

test('Object.prototype supplies no role, level, alt, flag or landmark list', () => {
  const found = planted([[Object.prototype, 'role', 'hero'], [Object.prototype, 'level', 1],
    [Object.prototype, 'alt', 'Planted words'], [Object.prototype, 'requiredLandmarks', []]], () => [
    heading([{ role: 'heading' }]), heading([{}]), landmarks([{ role: 'media' }], {}),
  ]);
  assert.deepEqual(found.map(codes), [
    ['missing-h1 blocks'], ['missing-h1 blocks'], ['missing-alt blocks[0].alt', 'missing-landmark landmarks'],
  ]);
});

test('Array.prototype fills no hole and no place past a list\'s end', () => {
  const found = planted([[ArrayProto, 0, { role: 'hero' }], [ArrayProto, 1, 'body']], () => [
    // eslint-disable-next-line no-sparse-arrays
    heading([, { role: 'heading', level: 2 }]), parity(['hero', 'body'], 'tui', ['hero']),
    // eslint-disable-next-line no-sparse-arrays
    parity(['hero', , 'body'], 'mail', ['hero', 'body', 'body']), landmarks([], { requiredLandmarks: [, 'main'] }),
  ]);
  assert.equal(ArrayProto.length, 0);
  assert.deepEqual(found.map(codes), [
    ['missing-h1 blocks'], ['role-order-mismatch tui.roles[1]'], ['unknown-role web.roles[1]'],
    ['missing-landmark landmarks'],
  ]);
});

test('replaced built-ins change no finding', () => {
  const blocks = [{ role: 'hero' }, { role: 'media', alt: '​' }, { role: 'nav' }];
  const options = { documentLandmarks: ['main'], requiredLandmarks: ['main', 'navigation', 'contentinfo'] };
  const fail = () => { throw new Error('replaced'); };
  const outline = [...blocks, { role: 'heading', level: 7 }];
  const found = planted([[ArrayProto, 'push', fail], [Set.prototype, 'add', fail], [Set.prototype, 'has', fail],
    [RegExp.prototype, 'test', () => true], [RegExp.prototype, 'exec', fail], [Object, 'hasOwn', () => true],
    [ArrayProto, 'entries', fail], [ArrayProto, Symbol.iterator, fail], [Number, 'isInteger', () => true],
    [Math, 'max', fail], [Map.prototype, 'get', fail], [Map.prototype, 'set', fail]], () => [
    heading(outline), landmarks(blocks, options),
    parity(['hero', 'toString'], 'tui', ['hero']),
  ]);
  assert.deepEqual(found.map(codes), [
    ['heading-level blocks[3].level'], ['missing-alt blocks[1].alt', 'missing-landmark landmarks'],
    ['unknown-role web.roles[1]'],
  ]);
});

test('getters never run and supply nothing', () => {
  let runs = 0;
  const get = (/** @type {unknown} */ value) => ({ get() { runs++; return value; }, enumerable: true });
  const block = Object.defineProperties({ role: 'heading' }, { level: get(1) });
  const media = Object.defineProperties({ role: 'media' }, { alt: get('Words') });
  const options = Object.defineProperties({}, { requiredLandmarks: get([]) });
  const roles = Object.defineProperty(['hero', 'body'], 1, get('body'));
  const found = [heading([block]), landmarks([media], options), parity(roles, 'tui', ['hero', 'body'])];
  assert.equal(runs, 0);
  assert.deepEqual(found.map(codes), [
    ['missing-h1 blocks'], ['missing-alt blocks[0].alt', 'missing-landmark landmarks'],
    ['unknown-role web.roles[1]'],
  ]);
});

test('hostile and revoked proxies, as the root list or inside it, are no data and throw nothing', () => {
  for (const make of [hostile, revoked]) {
    assert.deepEqual(codes(heading(make())), ['missing-h1 blocks']);
    assert.deepEqual(codes(heading([{ role: 'hero' }, make(), revokedRecord()])), []);
    assert.deepEqual(codes(landmarks(make(), { requiredLandmarks: make() })), []);
    assert.deepEqual(codes(landmarks([make()], make())), ['missing-landmark landmarks']);
    assert.deepEqual(codes(landmarks([], revokedRecord())), ['missing-landmark landmarks']);
    assert.deepEqual(codes(parity(make(), 'email', ['hero'])), ['role-order web.roles']);
    assert.deepEqual(codes(parity(['hero'], 'tui', make())), ['role-order tui.roles']);
  }
});

test('a list-shaped record is no list, and a list keeps its own places only', () => {
  const record = { 0: { role: 'hero' }, length: 1 };
  assert.deepEqual(codes(heading(/** @type {any} */ (record))), ['missing-h1 blocks']);
  assert.deepEqual(codes(parity(/** @type {any} */ ({ 0: 'hero', length: 1 }), 'tui', ['hero'])),
    ['role-order web.roles']);
  const levels = Object.assign([{ role: 'hero' }], { 1: { role: 'heading', level: 9 }, extra: { role: 'hero' } });
  assert.deepEqual(codes(heading(levels)), ['heading-level blocks[1].level']);
});

test('a shared block, role list or landmark list is described once per key', () => {
  const block = counted({ role: 'heading', level: 1 });
  heading([block.proxy, block.proxy, block.proxy]);
  assert.deepEqual(block.reads, { role: 1, level: 1 });
  const media = counted({ role: 'media', alt: 'A harbour at dusk', decorative: false });
  const list = counted(['main', 'navigation']);
  landmarks([media.proxy, media.proxy], { documentLandmarks: list.proxy, requiredLandmarks: list.proxy });
  assert.deepEqual(media.reads, { role: 1, alt: 1, decorative: 1 });
  assert.deepEqual(list.reads, { length: 1, 0: 1, 1: 1 });
  const roles = counted(['hero', 'heading', 'body']);
  assert.deepEqual(parity(roles.proxy, 'tui', roles.proxy), []);
  assert.deepEqual(roles.reads, { length: 1, 0: 1, 1: 1, 2: 1 });
});

test('a list past 65535 places or with a spoofed length is no list', () => {
  assert.deepEqual(codes(parity(new Array(65536).fill('body'), 'tui', ['body'])), ['role-order web.roles']);
  assert.deepEqual(codes(parity(new Array(65535).fill('body'), 'tui', new Array(65535).fill('body'))), []);
  for (const length of [70000, 2.5, -1, '1']) {
    const spoofed = new Proxy(['hero'], {
      get: (on, key) => key === 'length' ? length : Reflect.get(on, key),
      getOwnPropertyDescriptor: (on, key) => key === 'length'
        ? { value: length, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(on, key),
    });
    assert.deepEqual(codes(parity(spoofed, 'tui', ['hero'])), ['role-order web.roles'], String(length));
  }
});

test('null or missing options keep the default main landmark, as an empty object does', () => {
  for (const options of [undefined, null, {}, { requiredLandmarks: undefined }]) {
    assert.deepEqual(codes(landmarks([{ role: 'hero' }], /** @type {any} */ (options))), [
      'missing-landmark landmarks',
    ]);
  }
  assert.deepEqual(codes(landmarks([], { requiredLandmarks: [1, Symbol('main'), {}, 'main', 'main'] })),
    ['missing-landmark landmarks']);
});
