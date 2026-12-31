// The mail preview reads its section and context once per call, as own data: each object's traps fire once, a shared
// object is read once across both, a lying list is refused before an item is described, and a read past its step
// budget or depth cap stops with a finding of its own.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MailTransformError } from '../ops/mail-transform.js';
import { planMailPreview } from './mail-preview.js';

// The read's step budget and depth cap (mail-preview-read.js).
const MAX_STEPS = 100000, MAX_DEPTH = 64;
const LENGTH = Reflect.getOwnPropertyDescriptor(Array.prototype, 'length');
/** @param {string} text */
const body = (text) => ({ id: 'body', type: 'body', text });
/** @param {unknown[]} blocks @param {Record<string, unknown>} [data] */
const section = (blocks, data = {}) => ({ id: 'story', type: 'section', ...data, blocks });
/** @type {import('../model/binding.js').DocSchema} */
const schema = { type: 'story', fields: [{ name: 'story.copy', title: 'Story copy', type: 'string' }] };

/** A proxy over `target` that logs every trap it runs, with the key, as `trap:key`.
 * @template {object} T @param {T} target @param {string[]} log @returns {T} */
function watched(target, log) {
  return /** @type {T} */ (new Proxy(/** @type {object} */ (target), {
    get(t, key, r) { log.push(`get:${String(key)}`); return Reflect.get(t, key, r); },
    ownKeys(t) { log.push('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) {
      log.push(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    getPrototypeOf(t) { log.push('proto'); return Reflect.getPrototypeOf(t); },
    has(t, key) { log.push(`has:${String(key)}`); return Reflect.has(t, key); },
  }));
}

/** The finding of the MailTransformError `run` throws. @param {() => unknown} run */
function finding(run) {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof MailTransformError, `expected a MailTransformError, got ${error}`);
    return error.finding;
  }
  return assert.fail('expected a refusal');
}

test('a list whose length lies is refused before an item is described', () => {
  const log = [];
  const items = [body('One.')];
  const lying = new Proxy(items, {
    get(t, key, r) { log.push(`get:${String(key)}`); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) {
      log.push(`describe:${String(key)}`);
      return key === 'length' ? { value: 2 ** 32, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const seen = finding(() => planMailPreview(section(/** @type {unknown[]} */ (lying))));
  assert.deepEqual({ code: seen.code, path: seen.path, message: seen.message },
    { code: 'mail-data', path: 'section.blocks', message: 'expected a dense list' });
  assert.deepEqual(log, ['describe:length']);
  assert.deepEqual(Reflect.getOwnPropertyDescriptor(Array.prototype, 'length'), LENGTH);
});

test('keys past the step budget stop the read before one of them is described', () => {
  const log = [];
  const wide = watched(Object.fromEntries(Array.from({ length: MAX_STEPS + 1 }, (_, i) => [`k${i}`, i])), log);
  const seen = finding(() => planMailPreview(section([{ ...body('Wide.'), wide }])));
  assert.deepEqual({ code: seen.code, path: seen.path }, { code: 'read-steps', path: 'section' });
  assert.equal(log.filter((entry) => entry.startsWith('describe:')).length, 0);
});

test('a chain of shared objects costs what it expands to', () => {
  /** @type {object} */ let node = { leaf: 'x' };
  for (let i = 0; i < 17; i += 1) node = { left: node, right: node };
  const seen = finding(() => planMailPreview(section([{ ...body('Deep.'), node }])));
  assert.deepEqual({ code: seen.code, path: seen.path }, { code: 'read-steps', path: 'section' });
});

test('the step budget is the call\'s own: two calls near it each pass', () => {
  const half = Object.fromEntries(Array.from({ length: 30000 }, (_, i) => [`k${i}`, 1]));
  const sectionOf = () => section([{ ...body('Half.'), half }]);
  assert.equal(planMailPreview(sectionOf()).checkpoint.preheader.text, 'Half.');
  assert.equal(planMailPreview(sectionOf()).checkpoint.preheader.text, 'Half.');
});

test('a copy past the depth cap stops, a primitive at the bottom included', () => {
  /** @type {unknown} */ let deep = 'bottom';
  for (let i = 0; i < MAX_DEPTH; i += 1) deep = [deep];
  const seen = finding(() => planMailPreview(section([{ ...body('Deep.'), deep }])));
  assert.deepEqual({ code: seen.code, path: seen.path }, { code: 'read-depth', path: 'section' });
  /** @type {unknown} */ let docDeep = 'bottom';
  for (let i = 0; i < MAX_DEPTH; i += 1) docDeep = { docDeep };
  const inDoc = finding(() => planMailPreview(section([body('Deep.')]), { doc: { docDeep }, schema }));
  assert.deepEqual({ code: inDoc.code, path: inDoc.path }, { code: 'read-depth', path: 'context' });
});

test('a getter in the section or on the context is refused and never runs', () => {
  let runs = 0;
  const block = body('Hi.');
  Object.defineProperty(block, 'extra', { enumerable: true, get() { runs += 1; return 'x'; } });
  assert.equal(finding(() => planMailPreview(section([block]))).code, 'mail-data');
  const context = { schema };
  Object.defineProperty(context, 'doc', { enumerable: true, get() { runs += 1; return {}; } });
  const seen = finding(() => planMailPreview(section([body('Hi.')]), context));
  assert.deepEqual({ code: seen.code, path: seen.path }, { code: 'mail-data', path: 'context' });
  assert.equal(runs, 0);
});

test('a primitive at depth 65 stops the copy, and one at depth 64 does not', () => {
  /** @param {number} levels */
  const nested = (levels) => {
    /** @type {unknown} */ let deep = 'leaf';
    for (let i = 0; i < levels; i += 1) deep = [deep];
    return section([{ ...body('Deep.'), deep }]);
  };
  // Section 0, blocks 1, block 2, `deep` 3: the leaf is at 3 + levels.
  const over = finding(() => planMailPreview(nested(MAX_DEPTH - 2)));
  assert.deepEqual({ code: over.code, path: over.path }, { code: 'read-depth', path: 'section' });
  let code = 'none';
  try {
    planMailPreview(nested(MAX_DEPTH - 3));
  } catch (error) {
    code = error instanceof MailTransformError ? error.finding.code : 'other';
  }
  assert.notEqual(code, 'read-depth');
});
