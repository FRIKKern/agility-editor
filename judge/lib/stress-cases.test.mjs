import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../../src/model/m1-page.js';
import { readingOrder, validateSection } from '../../src/model/place.js';
import { STRESS_CASES, buildStressSection, buildStressSuite } from './stress-cases.mjs';

/** @param {unknown} root @returns {Set<object>} */
function objectsIn(root) {
  const objects = new Set();
  if (root && typeof root === 'object') objects.add(root);
  for (const parent of objects) {
    for (const value of Object.values(parent)) {
      if (value && typeof value === 'object') objects.add(value);
    }
  }
  return objects;
}

test('the five cases are deterministic, valid, frozen and independently detached', () => {
  const source = createM1Page();
  const before = structuredClone(source);
  const originalObjects = objectsIn(source);
  const suite = buildStressSuite(source);
  const modes = ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image'];
  assert.deepEqual(STRESS_CASES, modes);
  assert.deepEqual(suite.map(({ stress }) => stress.mode), modes);
  assert.deepEqual(suite, buildStressSuite(source));
  assert.ok(Object.isFrozen(STRESS_CASES));
  assert.ok(Object.isFrozen(suite));

  const seen = new Set(originalObjects);
  for (const variant of suite) {
    assert.deepEqual(variant, buildStressSection(source, variant.stress.mode));
    assert.deepEqual(validateSection(variant), []);
    assert.equal(variant.id, source.id);
    assert.deepEqual(variant.blocks.map(({ id }) => id), readingOrder(source));
    assert.deepEqual(variant.layout, source.layout);
    for (const value of objectsIn(variant)) {
      assert.ok(Object.isFrozen(value));
      assert.ok(!seen.has(value));
      seen.add(value);
    }
  }
  assert.deepEqual(source, before);
  for (const value of originalObjects) assert.ok(!Object.isFrozen(value));
  for (const value of originalObjects) Object.freeze(value);
  assert.deepEqual(suite, buildStressSuite(source));
});

test('text+40% grows headings, paragraphs, captions and actions by at least 40%', () => {
  const source = createM1Page();
  const [heading, paragraph, figure, action] = source.blocks;
  const result = buildStressSection(source, 'text+40%');
  const [newHeading, newParagraph, newFigure, newAction] = result.blocks;
  for (const [before, after] of [
    [heading.heading, newHeading.heading], [paragraph.text, newParagraph.text],
    [figure.caption, newFigure.caption], [action.label, newAction.label],
  ]) {
    assert.ok(typeof before === 'string' && typeof after === 'string');
    const added = after.slice(before.length);
    assert.equal(after.slice(0, before.length), before);
    assert.ok(added.length >= Math.ceil(2 * before.length / 5));
    assert.match(added, /^(?: [a-z]+)+$/);
  }
  assert.deepEqual(newHeading, { ...heading, heading: newHeading.heading });
  assert.equal(newAction.href, action.href);
  assert.equal(newFigure.src, figure.src);
  assert.equal(newFigure.alt, figure.alt);
});

test('heading-3x supplies three readable copies and preserves the heading level', () => {
  const source = createM1Page();
  const [heading, ...rest] = source.blocks;
  const [updated, ...unchanged] = buildStressSection(source, 'heading-3x').blocks;
  assert.ok(typeof heading.heading === 'string' && typeof updated.heading === 'string');
  assert.ok(updated.heading.length >= 3 * heading.heading.length);
  assert.deepEqual(updated.heading.split(' '), [heading.heading, heading.heading, heading.heading]);
  assert.deepEqual(updated, { ...heading, heading: updated.heading });
  assert.deepEqual(unchanged, rest);
});

test('rtl sets the section direction and rewrites visible copy with Arabic text', () => {
  const source = createM1Page();
  const result = buildStressSection(source, 'rtl');
  const [heading, paragraph, figure, action] = result.blocks;
  assert.equal(result.dir, 'rtl');
  for (const text of [heading.heading, paragraph.text, figure.caption, action.label]) {
    assert.ok(typeof text === 'string');
    assert.match(text, /\p{Script=Arabic}/u);
  }
  assert.equal(action.href, source.blocks[3].href);
  assert.deepEqual(result.layout, source.layout);
});

test('zoom-200 doubles text scale, halving the effective viewport width', () => {
  const source = createM1Page();
  const result = buildStressSection(source, 'zoom-200');
  assert.deepEqual(result.stress, { mode: 'zoom-200', textScale: 2 });
  assert.equal(320 / result.stress.textScale, 160);
  assert.deepEqual(result.blocks, source.blocks);
  assert.deepEqual(result.layout, source.layout);
});

test('missing-image breaks both figure and image sources and preserves the presence of alt', () => {
  const source = createM1Page();
  source.blocks.push({ id: 'bare', type: 'image', src: 'bare.png' });
  source.blocks.push({ id: 'decorative', type: 'image', src: 'ornament.png', alt: '', decorative: true });
  const result = buildStressSection(source, 'missing-image');
  const [, , figure, , bare, decorative] = result.blocks;
  assert.equal(figure.src, 'data:image/png;base64,AA==');
  assert.deepEqual(figure, { ...source.blocks[2], src: figure.src });
  assert.deepEqual(bare, { ...source.blocks[4], src: figure.src });
  assert.ok(!Object.hasOwn(bare, 'alt'));
  assert.deepEqual(decorative, { ...source.blocks[5], src: figure.src });
  assert.deepEqual(validateSection(result), []);
});

test('handles rich paragraphs, fallback headings and figures with child images in a derived frame', () => {
  const source = createM1Page();
  source.layout.frames.compact = { cols: 8 };
  source.blocks[0] = { id: 'h1', type: 'heading', text: 'Résumé' };
  const run = { type: 'text', text: 'Read the café menu 🐾', marks: [{ type: 'strong' }] };
  source.blocks[1] = { id: 'p1', type: 'paragraph', content: { type: 'doc', content: [run] } };
  const child = { type: 'image', src: 'nested.png', alt: 'An example', caption: 'A nested caption' };
  source.blocks[2] = { id: 'img', type: 'figure', child };
  const [expanded, tripled, rtl, zoom, missing] = buildStressSuite(source);
  const content = /** @type {{ content: (typeof run)[] }} */ (expanded.blocks[1].content);
  const [copy] = content.content;
  assert.ok(copy.text.length >= Math.ceil(7 * run.text.length / 5));
  assert.deepEqual(copy, { ...run, text: copy.text });
  assert.ok(Object.isFrozen(copy.marks[0]));
  const expandedChild = /** @type {typeof child} */ (expanded.blocks[2].child);
  assert.ok(expandedChild.caption.length >= Math.ceil(7 * child.caption.length / 5));
  assert.ok(String(expanded.blocks[0].text).length >= Math.ceil(7 * 'Résumé'.length / 5));
  assert.ok(String(tripled.blocks[0].text).length >= 3 * 'Résumé'.length);
  assert.match(String(rtl.blocks[0].text), /\p{Script=Arabic}/u);
  assert.deepEqual(zoom.layout.frames.compact, { cols: 8 });
  assert.equal(Object.hasOwn(missing.blocks[2], 'src'), false);
  assert.deepEqual(missing.blocks[2].child, { ...child, src: 'data:image/png;base64,AA==' });
  for (const variant of [expanded, tripled, rtl, zoom, missing]) assert.deepEqual(validateSection(variant), []);
});

test('refuses unknown modes and invalid sections', () => {
  const source = createM1Page();
  for (const mode of ['zoom-200%', '__proto__', undefined, { toString: () => 'rtl' }]) {
    assert.throws(() => buildStressSection(source, mode), RangeError);
  }
  assert.throws(() => buildStressSuite({}), TypeError);
  source.layout.frames.wide.ref = false;
  assert.throws(() => buildStressSuite(source), /ref at layout.frames/);
});

test('rejects accessors, foreign prototypes and proxies without reading their data', () => {
  let reads = 0;
  const get = () => { reads++; return 'surprise'; };
  const root = Object.defineProperty(createM1Page(), 'blocks', { get });
  const nested = createM1Page();
  Object.defineProperty(nested.blocks[0], 'hidden', { get });
  const indexed = createM1Page();
  Object.defineProperty(indexed.blocks, '0', { get });
  for (const input of [root, nested, indexed]) {
    assert.throws(() => buildStressSection(input, 'rtl'), /own data properties/);
  }

  const inherited = createM1Page();
  Object.setPrototypeOf(inherited.blocks[0], Object.defineProperty({}, 'heading', { get }));
  const foreignArray = createM1Page();
  Object.setPrototypeOf(foreignArray.blocks, Object.create(Array.prototype));
  const proxy = new Proxy(createM1Page(), { getPrototypeOf() { reads++; return Object.prototype; } });
  for (const input of [inherited, foreignArray, proxy]) {
    assert.throws(() => buildStressSection(input, 'rtl'), /plain/);
  }
  assert.equal(reads, 0);
});

test('rejects sparse and cyclic data and preserves __proto__ as an own placement key', () => {
  const sparse = createM1Page();
  sparse.blocks.length = 2 ** 32 - 1;
  assert.throws(() => buildStressSuite(sparse), /dense array/);
  const holes = createM1Page();
  delete holes.blocks[0];
  Object.defineProperty(holes.blocks, 'other', { value: {}, enumerable: true });
  assert.throws(() => buildStressSuite(holes), /own data properties/);
  const cyclic = createM1Page();
  cyclic.metadata = cyclic;
  assert.throws(() => buildStressSuite(cyclic), /cyclic data/);

  const valid = createM1Page();
  valid.blocks.push({ id: '__proto__', type: 'paragraph', text: 'More copy' });
  const frame = valid.layout.frames.wide;
  const places = Object.assign(Object.create(null), frame.places);
  places.__proto__ = { area: [11, 1, 12, 2] };
  frame.places = places;
  const result = buildStressSection(valid, 'text+40%');
  const copiedPlaces = result.layout.frames.wide.places;
  assert.equal(Object.getPrototypeOf(copiedPlaces), null);
  assert.ok(Object.hasOwn(copiedPlaces, '__proto__'));
  assert.deepEqual(copiedPlaces.__proto__, { area: [11, 1, 12, 2] });
  assert.deepEqual(validateSection(result), []);
});
