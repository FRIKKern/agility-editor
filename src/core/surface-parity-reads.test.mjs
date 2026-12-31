// The surface parity audit reads the Web document, the projection and the options as own data, once per call, with
// built-ins taken at load: a getter, a polluted prototype, a hostile or revoked proxy, a list with an extra key, a
// cycle, a shared chain, a replaced built-in or a planted index setter cannot steer the audit or throw a raw TypeError.
// Every fixture is synthetic, and every change is undone in finally.
import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSurfaceParity } from './surface-parity.js';

/** A synthetic Web document and its projection. */
function fixture() {
  const blocks = () => [
    { id: 'title', type: 'heading', level: 1, heading: 'Harbour walk', binding: { field: 'walk.title' } },
    { id: 'body', type: 'paragraph', text: 'The path follows the quay.' },
    { id: 'map', type: 'figure', caption: 'Quay map', child: { src: '/quay.png', alt: 'The quay at noon' },
      binding: { field: 'walk.map', mode: 'media' } },
  ];
  return { web: { blocks: [{ type: 'section', blocks: blocks() }] }, target: { blocks: blocks() } };
}

/** @param {{ issues: { code: string }[] }} result */
const codes = (result) => result.issues.map(({ code }) => code);

/** Defines `descriptor` at `key` on `target` for the length of `run`, then puts back what was there (and the length
 * of Array.prototype).
 * @template T @param {object} target @param {PropertyKey} key @param {PropertyDescriptor} descriptor
 * @param {() => T} run @returns {T} */
function planted(target, key, descriptor, run) {
  const before = Object.getOwnPropertyDescriptor(target, key), length = Array.prototype.length;
  const data = 'value' in descriptor ? { writable: true } : {};
  Object.defineProperty(target, key, { configurable: true, ...data, ...descriptor });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(target, key, before);
    else delete target[key];
    Array.prototype.length = length; // An index defined on Array.prototype grows its length.
  }
}

/** A proxy over `value` that counts each trap by name. @param {object} value @param {Record<string, number>} count */
function counted(value, count) {
  return new Proxy(value, new Proxy({}, {
    get: (_, name) => (/** @type {unknown[]} */ ...args) => {
      count[String(name)] = (count[String(name)] ?? 0) + 1;
      return Reflect[name](...args);
    },
  }));
}

test('an own getter never runs, and an object handed twice is read once', () => {
  const { web, target } = fixture();
  let runs = 0;
  const getter = { ...web };
  Object.defineProperty(getter, 'blocks', { enumerable: true, get: () => { runs += 1; return web.blocks; } });
  assert.deepEqual(codes(auditSurfaceParity(getter, 'mail', target)), ['block-list', 'empty-web', 'orphan-block',
    'orphan-block', 'orphan-block']);
  assert.equal(runs, 0);

  /** @type {Record<string, number>} */ const count = {};
  const shared = counted(target, count);
  auditSurfaceParity(shared, 'mail', shared, shared);
  assert.equal(count.get ?? 0, 0);
  assert.equal(count.ownKeys, 1);
  assert.equal(count.getOwnPropertyDescriptor, 1);
  assert.equal(count.getPrototypeOf ?? 0, 0);
});

test('a polluted Object.prototype supplies no blocks, type, schema or alt', () => {
  const { web, target } = fixture();
  const clean = auditSurfaceParity(web, 'mail', target);
  planted(Object.prototype, 'blocks', { value: web.blocks }, () => {
    assert.deepEqual(codes(auditSurfaceParity({}, 'mail', target)).slice(0, 2), ['block-list', 'empty-web']);
  });
  let reads = 0;
  planted(Object.prototype, 'type', { get: () => { reads += 1; return 'paragraph'; } }, () => {
    const untyped = fixture();
    delete untyped.target.blocks[1].type;
    assert.deepEqual(codes(auditSurfaceParity(untyped.web, 'mail', untyped.target)), ['block-shape',
      'missing-block']);
  });
  assert.equal(reads, 0);
  const schema = { fields: [{ name: 'walk.title', type: 'boolean' }] };
  planted(Object.prototype, 'schema', { value: schema }, () => {
    assert.deepEqual(auditSurfaceParity(web, 'mail', target), clean);
    assert.deepEqual(auditSurfaceParity(web, 'mail', target, {}), clean);
  });
  planted(Object.prototype, 'alt', { value: 'Planted' }, () => {
    const bare = fixture();
    delete bare.target.blocks[2].child;
    assert.deepEqual(codes(auditSurfaceParity(bare.web, 'mail', bare.target)), ['media-fallback']);
  });
});

test('a revoked or throwing proxy is a finding, never a raw TypeError', () => {
  const { web, target } = fixture();
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new TypeError('trap'); } });
  assert.deepEqual(codes(auditSurfaceParity(revoked.proxy, 'mail', target)).slice(0, 2), ['block-list', 'empty-web']);
  assert.deepEqual(codes(auditSurfaceParity(throwing, 'mail', target)).slice(0, 2), ['block-list', 'empty-web']);
  const bad = fixture();
  bad.target.blocks[1] = /** @type {never} */ (revoked.proxy);
  bad.target.blocks[0].binding = /** @type {never} */ (throwing);
  assert.deepEqual(codes(auditSurfaceParity(bad.web, 'mail', bad.target, revoked.proxy)),
    ['block-shape', 'binding-field', 'missing-block']);
  assert.deepEqual(auditSurfaceParity(web, 'mail', target, throwing), auditSurfaceParity(web, 'mail', target));
});

test('a list with an accessor, an extra key, a symbol or a lying length is no list', () => {
  const { target } = fixture();
  let runs = 0;
  const accessor = fixture();
  Object.defineProperty(accessor.web.blocks, '0', { get: () => { runs += 1; return target.blocks[0]; } });
  const extra = fixture();
  Object.assign(extra.web.blocks, { extra: true });
  const symbol = fixture();
  Object.assign(symbol.web.blocks, { [Symbol('x')]: true });
  const lying = fixture();
  const long = new Proxy(lying.web.blocks, { getOwnPropertyDescriptor: (list, key) =>
    key === 'length' ? { value: 2, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(list, key) });
  for (const web of [accessor.web, extra.web, symbol.web, { blocks: long }]) {
    assert.deepEqual(codes(auditSurfaceParity(web, 'mail', target)).slice(0, 2), ['block-list', 'empty-web']);
  }
  assert.equal(runs, 0);
});

test('a cycle ends as a finding, and a shared chain is read once with the same answer on each path', () => {
  const { web, target } = fixture();
  /** @type {Record<string, unknown>} */ const loop = {};
  loop.text = loop;
  const looped = fixture();
  looped.target.blocks[0].heading = /** @type {never} */ (loop);
  assert.deepEqual(codes(auditSurfaceParity(looped.web, 'mail', looped.target)), ['heading-empty', 'text-erased']);
  const nested = fixture();
  const section = { type: 'section', blocks: /** @type {unknown[]} */ ([]) };
  section.blocks.push(section);
  nested.web.blocks.push(/** @type {never} */ (section));
  assert.deepEqual(codes(auditSurfaceParity(nested.web, 'mail', target)), ['block-nesting']);

  /** @type {Record<string, number>} */ const count = {};
  let chain = counted(['Harbour walk'], count);
  for (let i = 0; i < 24; i++) chain = counted([chain, chain], count);
  const shared = fixture();
  shared.web.blocks[0].blocks[0].heading = chain;
  shared.target.blocks[0].heading = chain;
  assert.deepEqual(auditSurfaceParity(shared.web, 'mail', shared.target), auditSurfaceParity(web, 'mail', target));
  assert.equal(count.get ?? 0, 0);
  assert.equal(count.ownKeys, 25);
});

test('replaced built-ins and a planted index setter change nothing', () => {
  const { web, target } = fixture();
  const clean = auditSurfaceParity(web, 'mail', target);
  const broken = fixture();
  broken.target.blocks[0].binding = { field: 'walk.title', mode: 'rich' };
  const failing = auditSurfaceParity(broken.web, 'mail', broken.target);
  const boom = () => { throw new Error('replaced built-in'); };
  const swaps = /** @type {[object, PropertyKey][]} */ ([
    [Array.prototype, 'entries'], [Array.prototype, 'some'], [Array.prototype, 'flatMap'],
    [Array.prototype, 'includes'], [Array.prototype, 'every'], [Array.prototype, 'push'], [Array.prototype, 'map'],
    [Array.prototype, Symbol.iterator], [Map.prototype, 'get'], [Map.prototype, 'set'], [Map.prototype, 'has'],
    [Set.prototype, 'has'], [Set.prototype, 'add'], [String.prototype, 'trim'], [Math, 'max'],
    [Number, 'isInteger'], [Array, 'isArray'], [Array, 'from'], [Object, 'hasOwn'], [Reflect, 'ownKeys'],
    [WeakMap.prototype, 'get'], [WeakSet.prototype, 'has'],
  ]);
  /** @type {ReturnType<typeof auditSurfaceParity> | undefined} */ let a;
  /** @type {ReturnType<typeof auditSurfaceParity> | undefined} */ let b;
  const run = (/** @type {number} */ at) => {
    if (at < swaps.length) return planted(swaps[at][0], swaps[at][1], { value: boom }, () => run(at + 1));
    a = auditSurfaceParity(web, 'mail', target);
    b = auditSurfaceParity(broken.web, 'mail', broken.target);
  };
  planted(Array.prototype, '0', { set: boom }, () => run(0));
  assert.deepEqual(a, clean);
  assert.deepEqual(b, failing);
  assert.deepEqual(codes(failing), ['binding-mode']);
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
  for (const key of ['blocks', 'type', 'schema', 'alt']) assert.equal(Object.hasOwn(Object.prototype, key), false);
});

test('a shared chain spends its steps once, so text after it still counts', () => {
  /** @type {unknown[]} */ let x = [];
  for (let i = 0; i < 16; i++) x = [x, x];
  const erased = fixture();
  erased.web.blocks[0].blocks[1].text = /** @type {never} */ ([x, ['Visible']]);
  erased.target.blocks[1].text = '';
  const result = auditSurfaceParity(erased.web, 'mail', erased.target);
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['text-erased']);
});

test('every string spends a step, and a walk past the steps is a finding, never ok', () => {
  const blank = Array(10000).fill('');
  const shared = fixture();
  shared.web.blocks[0].blocks[1].text = /** @type {never} */ (Array(10000).fill(blank));
  shared.target.blocks[1].text = '';
  const started = performance.now();
  assert.deepEqual(codes(auditSurfaceParity(shared.web, 'mail', shared.target)), []);
  assert.ok(performance.now() - started < 5000);

  const long = fixture();
  long.web.blocks[0].blocks[1].text = /** @type {never} */ ([Array(200000).fill(''), 'Visible']);
  long.target.blocks[1].text = '';
  const over = auditSurfaceParity(long.web, 'mail', long.target);
  assert.equal(over.ok, false);
  assert.deepEqual(codes(over), ['block-nesting']);
});
