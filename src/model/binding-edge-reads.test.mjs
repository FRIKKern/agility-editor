// Edge reads of the binding exports: an own undefined is charged, an image's src and alt sit under the depth cap,
// the memo is asked before any live check, handed-back copies are built by definition, URL is taken at load, and a
// reordered list with a hidden slot is read slot by slot, once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './binding-read.js';
import { acceptsFieldValue, bindingFinding, projectBlock, projectSectionWithDoc, validateBindings } from './binding.js';

/** @type {import('./binding.js').DocSchema} */
const schema = { type: 'page', fields: [{ name: 'hero.title', type: 'string', title: 'Heading' }] };
/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
const heading = (/** @type {unknown} */ binding) =>
  /** @type {BindingBlock} */ (/** @type {unknown} */ ({ type: 'heading', id: 'h', heading: 'Local', binding }));

test('an own undefined binding is charged as a visit, to the exact edge of the budget', () => {
  const block = { binding: undefined };
  // Section 2, list 1 + (count + 1) keys, then each block: its visit, its one key and its own undefined binding.
  const steps = (/** @type {number} */ count) => 2 + 1 + (count + 1) + 3 * count;
  const edge = (STEPS - 4) / 4;
  assert.equal(steps(edge), STEPS);
  const run = (/** @type {number} */ count) => validateBindings({ blocks: Array(count).fill(block) }, {}, schema)
    .map(({ code }) => code);
  assert.deepEqual(run(edge), []);
  assert.deepEqual(run(edge + 1), ['binding-input']);
});

test("an image's src and alt are visited one level under it, so the depth cap holds for them", () => {
  /** @param {number} steps an image record at depth `steps` */
  const run = (steps) => {
    let doc = /** @type {unknown} */ ({ src: '/a.png', alt: 'A' });
    for (let i = steps - 1; i >= 0; i--) doc = { [`p${i}`]: doc };
    const field = Array.from({ length: steps }, (_, i) => `p${i}`).join('.');
    /** @type {import('./binding.js').DocSchema} */
    const image = { type: 'page', fields: [{ name: field, type: 'image', title: 'Image' }] };
    const block = { type: 'image', id: 'i', binding: { field } };
    return validateBindings({ blocks: [block] }, /** @type {Record<string, unknown>} */ (doc), image)
      .map(({ code }) => code);
  };
  assert.deepEqual(run(DEPTH - 1), []);
  assert.deepEqual(run(DEPTH), ['binding-input']);
});

test('a doc value revoked after its first read keeps what was read, for the rest of the call', () => {
  const { proxy: hero, revoke } = Proxy.revocable({ title: 'Live' }, {});
  // The second block's binding revokes the hero when its own keys are read, after the first block read the hero.
  const late = new Proxy({ field: 'hero.title' }, { ownKeys: (t) => { revoke(); return Reflect.ownKeys(t); } });
  const section = { blocks: [heading({ field: 'hero.title' }), heading(late)] };
  const projected = projectSectionWithDoc(section, { hero });
  assert.deepEqual(projected.blocks.map((block) => block.heading), ['Live', 'Live']);
  assert.throws(() => Object.keys(hero), TypeError);
});

test('handed-back copies keep the ordinary prototypes, and are defined so no planted setter runs', () => {
  let setters = 0;
  const names = ['content', 'text', 'heading', 'src', 'alt', 'href', 'blocks', 'k', 'id', 'type', 'binding'];
  const block = { type: 'image', id: 'i', binding: { field: 'cover' } };
  const doc = { cover: { src: '/a.png', alt: 'A', k: ['x'] } };
  let projected, section;
  try {
    for (let i = 0; i < names.length; i++) {
      Object.defineProperty(Object.prototype, names[i], { configurable: true, set() { setters++; } });
    }
    Object.defineProperty(Array.prototype, '0', { configurable: true, set() { setters++; } });
    projected = projectBlock(block, doc);
    section = projectSectionWithDoc({ blocks: [block] }, doc);
  } finally {
    for (let i = 0; i < names.length; i++) delete Object.prototype[names[i]];
    delete Array.prototype[0];
  }
  assert.equal(setters, 0);
  assert.deepEqual(projected.content, { src: '/a.png', alt: 'A', k: ['x'] });
  assert.equal(Object.getPrototypeOf(projected), Object.prototype);
  assert.equal(Object.getPrototypeOf(section.blocks), Array.prototype);
  assert.deepEqual([projected.src, projected.alt], ['/a.png', 'A']);
});

test('URL is taken at load, so a throwing global URL never runs during a call', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'URL');
  assert.ok(saved);
  let ran = 0;
  let results;
  try {
    Object.defineProperty(globalThis, 'URL', { configurable: true, get() { ran++; throw new Error('URL read'); } });
    results = [acceptsFieldValue('url', 'https://a.test/'), acceptsFieldValue('url', 'mailto:a@a.test'),
      acceptsFieldValue('url', '/local'), acceptsFieldValue('url', 'https://')];
  } finally {
    Object.defineProperty(globalThis, 'URL', saved);
  }
  assert.equal(ran, 0);
  assert.deepEqual(results, [true, true, true, false]);
});

test('a reordered list with a hidden slot describes each slot once and still finds the shown fields', () => {
  const field = (/** @type {number} */ i) => ({ name: `f${i}`, type: 'string', title: `F${i}` });
  /** @param {string[]} order @param {number} hidden */
  const run = (order, hidden) => {
    const fields = Array.from({ length: order.length - 1 }, (_, i) => field(i));
    Object.defineProperty(fields, hidden, { enumerable: false });
    /** @type {Record<string, number>} */
    const reads = {};
    const proxy = new Proxy(fields, {
      ownKeys: () => order,
      getOwnPropertyDescriptor: (t, k) => {
        reads[String(k)] = (reads[String(k)] ?? 0) + 1;
        return Reflect.getOwnPropertyDescriptor(t, k);
      },
    });
    // Each call has its own reader, so each slot is described at most once per call.
    return fields.map((_, i) => {
      for (const key of Object.keys(reads)) delete reads[key];
      const block = heading({ field: `f${i}`, mode: 'text' });
      const code = bindingFinding(block, /** @type {never} */ ({ type: 'page', fields: proxy }), 'binding')?.code;
      assert.ok(Object.values(reads).every((n) => n <= 1), JSON.stringify(reads));
      return code;
    });
  };
  assert.deepEqual(run(['length', '0', '1'], 0), ['binding-field', undefined]);
  assert.deepEqual(run(['2', '1', '0', 'length'], 0), ['binding-field', undefined, undefined]);
  assert.deepEqual(run(['2', '1', '0', 'length'], 1), [undefined, 'binding-field', undefined]);
});
