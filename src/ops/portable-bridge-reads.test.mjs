import assert from 'node:assert/strict';
import test from 'node:test';
import { fromPortableDoc, toPortableDoc } from './portable-bridge.js';

/** @typedef {Record<string, unknown>} Rec */

/** @param {unknown} [extra] @returns {Rec} */
function fixture(extra) {
  const source = {
    title: 'Trail guide',
    sections: [{ id: 'start', type: 'section', blocks: [
      { id: 'title', type: 'heading', heading: 'Trail guide', text: 'Older copy',
        binding: { field: 'story.title', mode: 'text', fallback: 'Trail notes' } },
      { id: 'map', type: 'figure', src: '/trail.png', alt: 'A trail', caption: 'Route', width: 640, height: 480 },
      { id: 'guide', type: 'button', text: 'Details', url: './details#route' },
      { id: 'route', type: 'rich-text', content: { title: 'Route', blocks: [
        { id: 'steps', type: 'text', text: 'Follow the ridge.' },
        { id: 'turn', type: 'paragraph', content: [{ type: 'link', href: '../turn', text: 'Turn here' }] },
      ] } },
    ] }],
    schema: { type: 'page', fields: [
      { name: 'story.title', type: 'string', title: 'Title' },
      { name: 'story.link', type: 'url', title: 'Link', default: '/details' },
      { name: 'story.body', type: 'portableDoc', title: 'Body' },
    ] },
    doc: { story: { title: 'Creek trail', link: '/guide', body: { blocks: [{ id: 'copy', type: 'paragraph' }] } } },
    surfaces: { web: { frame: 'wide' } },
  };
  if (extra !== undefined) /** @type {Rec} */ (source).extra = extra;
  return source;
}

/** A refusal at `path` whose message matches `pattern`. @param {string} path @param {RegExp} [pattern] */
const json = (path, pattern = /./) => (/** @type {unknown} */ error) => error instanceof TypeError
  && /** @type {Rec} */ (/** @type {unknown} */ (error)).path === path && pattern.test(error.message);
const KEYS = ['type', 'blocks', 'child', 'content', 'href', 'url', 'label', 'text', 'heading', 'caption', 'binding',
  'agilityBridge', 'fields', 'schema', 'doc', 'src', 'alt', 'id', 'default', 'path', '0', 'length', 'entry'];

/** Plants a getter and a setter for every key on Object.prototype and Array.prototype while `run` runs. */
function planted(run) {
  const fired = [];
  /** @type {{ proto: object, key: string, slot: PropertyDescriptor | undefined }[]} */
  const saved = [];
  for (const proto of [Object.prototype, Array.prototype])
    for (const key of KEYS) saved.push({ proto, key, slot: Object.getOwnPropertyDescriptor(proto, key) });
  for (const proto of [Object.prototype, Array.prototype]) {
    for (const key of KEYS) {
      if (proto === Array.prototype && key === 'length') continue;
      Object.defineProperty(proto, key, { configurable: true,
        get() { fired.push(`get ${key}`); return 'planted'; }, set() { fired.push(`set ${key}`); } });
    }
  }
  try { return { value: run(), fired }; } catch (error) { return { error, fired }; } finally {
    for (const { proto, key, slot } of saved) {
      if (proto === Array.prototype && key === 'length') continue;
      if (slot) Object.defineProperty(proto, key, slot);
      else Reflect.deleteProperty(proto, key);
    }
  }
}

test('no planted prototype member answers a missing slot, or sees a written one', () => {
  const expected = toPortableDoc(fixture());
  const back = fromPortableDoc(expected);
  const there = planted(() => toPortableDoc(fixture()));
  const home = planted(() => fromPortableDoc(structuredClone(expected)));
  assert.deepEqual(there.fired, []);
  assert.deepEqual(home.fired, []);
  assert.deepEqual(there.value, expected);
  assert.deepEqual(home.value, back);
});

test('symbol keys are refused, an accessor behind one never runs, and a symbol cycle never loops', () => {
  let ran = 0;
  const accessor = { [Symbol('a')]: 1 };
  Object.defineProperty(accessor, Symbol('b'), { enumerable: true, get() { ran++; return 1; } });
  const loop = /** @type {Record<PropertyKey, unknown>} */ ({});
  loop[Symbol('self')] = loop;
  for (const extra of [{ [Symbol('a')]: 'x' }, accessor, loop])
    assert.throws(() => toPortableDoc(fixture(extra)), json('agility.extra', /string keys/));
  assert.equal(ran, 0);
});

test('getters, cycles and other prototypes are refused at their path without running', () => {
  let ran = 0;
  const getter = Object.defineProperty({}, 'x', { enumerable: true, get() { ran++; return 1; } });
  assert.throws(() => toPortableDoc(fixture(getter)), json('agility.extra'));
  const loop = /** @type {Rec} */ ({});
  loop.self = loop;
  assert.throws(() => toPortableDoc(fixture(loop)), json('agility.extra.self'));
  assert.throws(() => toPortableDoc(fixture(new Map())), json('agility.extra'));
  const top = /** @type {unknown[]} */ ([]);
  top.push(top);
  assert.throws(() => toPortableDoc(top), json('agility.0'));
  assert.equal(ran, 0);
});
