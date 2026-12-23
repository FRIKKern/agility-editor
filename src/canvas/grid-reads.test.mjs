// The canvas reads a section and a render state as own data, once per call, with built-ins taken at load: no
// prototype, getter, lying length, throwing or revoked proxy, or later replaced built-in decides what is drawn.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { paintArea, renderCanvas, sectionPadding, syncSelection } from './grid.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** Hostile input, typed as what the canvas is handed. @template T @param {unknown} value @returns {T} */
const as = (value) => /** @type {T} */ (value);
/** @typedef {Parameters<typeof renderCanvas>} Args */
/** @type {(value: unknown) => Args[1]} */ const asSection = as;
/** @type {(value: unknown) => Args[3]} */ const asState = as;
/** @type {Record<string, unknown>} */ const objectProto = as(Object.prototype);
/** @type {Record<string, unknown>} */ const arrayProto = as(Array.prototype);

/** A fresh canvas in its own window. @param {import('node:test').TestContext} t */
function canvasFor(t) {
  const { window } = new JSDOM('<div data-slot="agility-canvas"></div>');
  t.after(() => window.close());
  return /** @type {HTMLElement} */ (window.document.querySelector('div'));
}

/** Two words blocks on the M1 page's frames: p1 has a place there, b2 stacks after it.
 * @param {boolean} [article] whether the page has the article look, which reads more of it */
function blocksOf(article = false) {
  const page = /** @type {any} */ (structuredClone(createM1Page()));
  if (article) page.layout.article = true;
  const blocks = [{ type: 'paragraph', id: 'p1', text: 'One' }, { type: 'paragraph', id: 'b2', text: 'Two' }];
  return { ...page, blocks };
}

/** The same test on a plain page and on an article.
 * @param {string} name @param {(t: import('node:test').TestContext, twoBlocks: () => any) => void} run */
const both = (name, run) => [false, true].forEach((article) =>
  test(`${name}${article ? ', in an article' : ''}`, (t) => run(t, () => blocksOf(article))));

/** @param {HTMLElement} canvas */
const drawn = (canvas) => Array.from(canvas.querySelectorAll('[data-slot=agility-block]'),
  (node) => `${node.getAttribute('data-block-id')}:${node.getAttribute('aria-selected')}`).join(' ');

/** Wraps `value` and every object under it so each trap call is counted by object and key. */
function watched(value, calls = { get: 0, describe: new Map(), keys: new Map() }) {
  const seen = new WeakMap();
  /** @param {unknown} item @returns {unknown} */
  const wrap = (item) => {
    if (item === null || typeof item !== 'object') return item;
    if (seen.has(item)) return seen.get(item);
    const proxy = new Proxy(item, {
      get(target, key, receiver) {
        calls.get++;
        return wrap(Reflect.get(target, key, receiver));
      },
      getOwnPropertyDescriptor(target, key) {
        const name = String(key);
        const byKey = calls.describe.get(target) ?? new Map();
        calls.describe.set(target, byKey.set(name, (byKey.get(name) ?? 0) + 1));
        const entry = Reflect.getOwnPropertyDescriptor(target, key);
        if (entry && 'value' in entry) entry.value = wrap(entry.value);
        return entry;
      },
      ownKeys(target) {
        calls.keys.set(target, (calls.keys.get(target) ?? 0) + 1);
        return Reflect.ownKeys(target);
      },
    });
    seen.set(item, proxy);
    seen.set(proxy, proxy);
    return proxy;
  };
  return { value: wrap(value), calls };
}

both('a prototype supplies no variant, block, place or selection', (t, twoBlocks) => {
  const canvas = canvasFor(t), section = twoBlocks();
  section.blocks.length = 3; // index 2 is a hole
  const planted = ['variant', 'selected', 'lifted'];
  try {
    objectProto.variant = 'inset';
    objectProto.selected = ['p1', 'b2'];
    arrayProto[2] = { type: 'paragraph', id: 'ghost', text: 'Boo' };
    assert.ok(renderCanvas(canvas, section, 'wide', asState({ lifted: null })));
    assert.equal(drawn(canvas), 'p1:false b2:false');
    assert.equal(canvas.style.paddingInline, '');
    assert.equal(sectionPadding(asSection({ id: 's' })), '');
  } finally {
    for (const key of planted) delete objectProto[key];
    delete arrayProto[2];
    Array.prototype.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Object.prototype, 'variant'), false);
});

both('no getter runs, each key is described once, and a lying length is not believed', (t, twoBlocks) => {
  const canvas = canvasFor(t);
  const { value: section, calls } = watched(twoBlocks());
  let stateGetter = 0;
  const state = { lifted: null, get selected() { stateGetter++; return ['b2']; } };
  assert.ok(renderCanvas(canvas, asSection(section), 'wide', state));
  assert.equal(calls.get, 0, 'no get trap runs');
  assert.equal(stateGetter, 0, 'no getter runs');
  for (const byKey of calls.describe.values()) {
    for (const [key, n] of byKey) assert.equal(n, 1, `${key} described once`);
  }
  for (const n of calls.keys.values()) assert.equal(n, 1, 'keys listed once');
  assert.equal(drawn(canvas), 'p1:false b2:false');

  const list = twoBlocks();
  const lying = new Proxy(list.blocks, { get: (target, key, receiver) =>
    key === 'length' ? 0 : Reflect.get(target, key, receiver) });
  assert.ok(renderCanvas(canvas, { ...list, blocks: lying }, 'wide', { selected: ['b2'], lifted: null }));
  assert.equal(drawn(canvas), 'p1:false b2:true', 'the own length, read once');
});

both('a throwing or revoked proxy is no value, and its error never escapes', (t, twoBlocks) => {
  const canvas = canvasFor(t);
  const boom = new Proxy({}, { ownKeys() { throw new Error('trap'); },
    getOwnPropertyDescriptor() { throw new Error('trap'); }, get() { throw new Error('trap'); } });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.doesNotThrow(() => renderCanvas(canvas, asSection(boom), 'wide', { selected: [], lifted: null }));
  assert.equal(canvas.dataset.section, undefined, 'an unreadable section draws as none');
  assert.ok(renderCanvas(canvas, twoBlocks(), 'wide', asState(revoked)));
  assert.equal(drawn(canvas), 'p1:false b2:false');
  const withBoom = { ...twoBlocks(), blocks: [boom, { type: 'paragraph', id: 'b2', text: 'Two' }] };
  const liftedRevoked = asState({ selected: [], lifted: { frame: 'wide', ids: revoked } });
  assert.ok(renderCanvas(canvas, asSection(withBoom), 'wide', liftedRevoked));
  assert.equal(drawn(canvas), 'b2:false');
  assert.doesNotThrow(() => syncSelection(canvas, as(boom)));
  assert.equal(sectionPadding(asSection(boom)), '');
  const node = canvas.ownerDocument.createElement('div');
  assert.doesNotThrow(() => paintArea(node, as(revoked)));
});

both('a built-in replaced after load decides nothing', (t, twoBlocks) => {
  const canvas = canvasFor(t);
  const saved = { has: Set.prototype.has, join: Array.prototype.join, includes: Array.prototype.includes,
    values: Object.values };
  try {
    Set.prototype.has = function has(value) { return value === 'b2' || saved.has.call(this, value); };
    Array.prototype.join = function join(sep) {
      return this.length === 4 && this.every((n) => typeof n === 'number') ? 'x' : saved.join.call(this, sep);
    };
    Array.prototype.includes = function includes(value) {
      return value === 'b2' || value === 'paragraph' || saved.includes.call(this, value);
    };
    Object.values = (value) => (value && typeof value === 'object' && 'p1' in value ? [] : saved.values(value));
    assert.ok(renderCanvas(canvas, twoBlocks(), 'wide', { selected: [], lifted: { frame: 'wide', ids: ['p1'] } }));
    assert.equal(drawn(canvas), 'p1:false b2:false');
    const b2 = /** @type {HTMLElement} */ (canvas.querySelector('[data-block-id=b2]'));
    assert.equal(b2.hasAttribute('aria-grabbed'), false);
    assert.equal(canvas.querySelector('[data-slot=agility-action]'), null, 'words are not drawn as an action');
    assert.match(b2.dataset.area ?? '', /^\d+,1,\d+,\d+$/);
    const p1 = /** @type {HTMLElement} */ (canvas.querySelector('[data-block-id=p1]'));
    assert.ok(Number(b2.dataset.area?.split(',')[0]) >= Number(p1.dataset.area?.split(',')[2]), 'b2 stacks after p1');
    syncSelection(canvas, { selected: ['p1'], lifted: null, frameName: 'wide' });
    assert.equal(drawn(canvas), 'p1:true b2:false');
  } finally {
    Set.prototype.has = saved.has;
    Array.prototype.join = saved.join;
    Array.prototype.includes = saved.includes;
    Object.values = saved.values;
  }
});

both('a record where text or a number belongs draws as it does on main, and never throws', (t, twoBlocks) => {
  const canvas = canvasFor(t);
  const state = asState({ selected: [{}], lifted: { frame: {}, ids: [{}] }, fields: [{ name: {}, title: {} }] });
  const fields = ['id', 'type', 'text', 'heading', 'label', 'caption', 'alt', 'href', 'level'];
  for (const type of ['paragraph', 'heading', 'figure', 'form', 'action', 'link', 'divider', 'list']) {
    for (const key of fields) {
      const section = twoBlocks();
      section.blocks[0] = { type, id: 'p1', text: 'One', [key]: {} };
      assert.doesNotThrow(() => renderCanvas(canvas, asSection(section), 'wide', state), `${type}.${key}`);
    }
  }
  const objectId = twoBlocks();
  objectId.blocks[0] = { type: 'paragraph', id: as({}), text: 'One' };
  objectId.id = as({});
  assert.ok(renderCanvas(canvas, asSection(objectId), 'wide', state));
  assert.equal(canvas.dataset.section, '', 'a record is no section id');
  assert.equal(drawn(canvas), ':false b2:false', 'a record is no block id');
  const objectCols = twoBlocks();
  objectCols.layout.frames.wide.cols = as({});
  assert.ok(renderCanvas(canvas, asSection(objectCols), 'wide', state));
  assert.equal(canvas.dataset.cols, undefined, 'a frame with no whole column count draws nothing');
  assert.equal(drawn(canvas), '');
  const area = twoBlocks(), places = Object.values(area.layout.frames.wide.places ?? {});
  for (const place of places) place.area = as([{}, {}, {}, {}]);
  assert.doesNotThrow(() => renderCanvas(canvas, asSection(area), 'wide', state));
  const node = canvas.ownerDocument.createElement('div');
  paintArea(node, [as({}), 2, as({}), 3]);
  assert.equal(node.dataset.area, ',2,,3');
});
