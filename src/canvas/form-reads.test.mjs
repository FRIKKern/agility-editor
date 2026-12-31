import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { buildForm, formHtml, formParts } from './form.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{ mark: string, escape: (text: unknown) => string, note?: string }} Opts */

const asBlock = (/** @type {unknown} */ value) => /** @type {Block} */ (value);
const asOpts = (/** @type {unknown} */ value) => /** @type {Opts} */ (value);
const escape = (/** @type {unknown} */ text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const opts = () => ({ mark: 'data-block="f"', escape, note: 'n' });
const form = () => ({ id: 'f', type: 'form', title: 'RSVP', text: 'Tell us',
  questions: [{ id: 'q', type: 'text', prompt: 'Name' }, { id: 'q2', type: 'yesno', prompt: 'Coming?' }] });

/** A document that serializes what the canvas builds as a string, with no array or object member of its own. */
function stringDoc() {
  const createElement = (/** @type {string} */ tag) => {
    let attrs = '', text = '', kids = '';
    const set = (/** @type {object} */ _, /** @type {PropertyKey} */ key, /** @type {string} */ value) => {
      attrs += ` data-${String(key)}="${value}"`;
      return true;
    };
    const dataset = new Proxy({}, { set });
    return {
      dataset,
      setAttribute: (/** @type {string} */ name, /** @type {string} */ value) => { attrs += ` ${name}="${value}"`; },
      set textContent(/** @type {string} */ value) { text = value; },
      append: (/** @type {{ markup: string }} */ node) => { kids += node.markup; },
      get markup() { return `<${tag}${attrs}>${text}${kids}</${tag}>`; },
    };
  };
  return /** @type {Document} */ (/** @type {unknown} */ ({ createElement }));
}
const dom = (/** @type {unknown} */ block) =>
  /** @type {{ markup: string } | null} */ (/** @type {unknown} */ (buildForm(stringDoc(), asBlock(block))))?.markup;
const live = (/** @type {unknown} */ block, /** @type {unknown} */ options = opts()) =>
  formHtml(asBlock(block), asOpts(options));

const BASE_LIVE = live(form()), BASE_DOM = dom(form());

/** A proxy over `target` that counts each trap by key. @param {object} target @param {Map<string, number>} reads */
function counted(target, reads) {
  /** @param {string} name @param {PropertyKey} key */
  const tick = (name, key) => reads.set(`${name}:${String(key)}`, (reads.get(`${name}:${String(key)}`) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('a key polluted onto Object.prototype adds no attribute, slot, child, note or escaper', () => {
  const proto = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Object.prototype));
  const planted = { attrs: ' onclick="planted()"', slot: 'planted', children: [{ tag: 'script', text: 'x' }],
    note: 'planted-note', escape: (/** @type {unknown} */ t) => `${t}`, mark: 'data-planted' };
  const keys = Object.keys(planted);
  let html = '', canvas = '', noOpts = '', noNote = '';
  try {
    for (const key of keys) proto[key] = planted[/** @type {keyof typeof planted} */ (key)];
    html = live(form());
    canvas = dom(form()) ?? '';
    noOpts = live(form(), {});
    noNote = live(form(), { mark: 'm', escape });
  } finally {
    for (const key of keys) delete proto[key];
  }
  equal(html, BASE_LIVE);
  equal(canvas, BASE_DOM);
  equal(noOpts, '', 'an inherited escaper is none');
  equal(noNote, live(form(), { mark: 'm', escape }), 'an inherited note is none');
  equal(noNote.includes('planted'), false);
});

test('a setter planted on Array.prototype indexes never runs, and replaced array built-ins never run', () => {
  const arrays = /** @type {Record<PropertyKey, unknown>} */ (/** @type {unknown} */ (Array.prototype));
  const saved = { push: arrays.push, map: arrays.map, join: arrays.join, iterator: arrays[Symbol.iterator] };
  let runs = 0, html = '', canvas = '', parts = 0;
  const trap = { __proto__: null, configurable: true, get() { runs += 1; }, set() { runs += 1; } };
  try {
    for (let i = 0; i < 6; i += 1) Object.defineProperty(Array.prototype, i, trap);
    arrays.push = arrays.map = arrays.join = arrays[Symbol.iterator] = () => { runs += 1; return []; };
    html = live(form());
    canvas = dom(form()) ?? '';
    parts = formParts(asBlock(form()))?.children?.length ?? -1;
  } finally {
    for (let i = 0; i < 6; i += 1) delete arrays[i];
    arrays.push = saved.push;
    arrays.map = saved.map;
    arrays.join = saved.join;
    arrays[Symbol.iterator] = saved.iterator;
  }
  equal(runs, 0);
  equal(html, BASE_LIVE);
  equal(canvas, BASE_DOM);
  equal(parts, 5);
});

test('built-ins replaced after load change nothing', () => {
  const reflect = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Reflect));
  const objects = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Object));
  const saved = { apply: reflect.apply, construct: reflect.construct, define: objects.defineProperty,
    describe: objects.getOwnPropertyDescriptor, hasOwn: objects.hasOwn };
  let runs = 0, html = '';
  const planted = () => { runs += 1; throw new Error('planted'); };
  try {
    reflect.apply = reflect.construct = objects.defineProperty = planted;
    objects.getOwnPropertyDescriptor = objects.hasOwn = planted;
    html = live(form());
  } finally {
    reflect.apply = saved.apply;
    reflect.construct = saved.construct;
    objects.defineProperty = saved.define;
    objects.getOwnPropertyDescriptor = saved.describe;
    objects.hasOwn = saved.hasOwn;
  }
  equal(runs, 0);
  equal(html, BASE_LIVE);
});

test('the options are read as own data, each once, and a getter never runs', () => {
  const reads = new Map();
  equal(live(counted(form(), reads), counted(opts(), reads)), BASE_LIVE);
  for (const key of ['type', 'title', 'questions']) equal(reads.get(`describe:${key}`), 1, key);
  for (const key of ['mark', 'escape', 'note']) equal(reads.get(`describe:${key}`), 1, key);
  equal([...reads.keys()].some((key) => key.startsWith('get:')), false, 'no get trap runs');
  let runs = 0;
  const getters = { mark: 'm', get escape() { runs += 1; return escape; } };
  const noted = { mark: 'm', escape, get note() { runs += 1; return 'got'; } };
  equal(live(form(), getters), '');
  equal(live(form(), noted), live(form(), { mark: 'm', escape }));
  equal(runs, 0);
});

test('a revoked or throwing proxy is no options and no block, and its error is left alone', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  let touched = 0;
  const error = new Proxy({}, { get() { touched += 1; }, getPrototypeOf() { touched += 1; return null; } });
  const throwing = new Proxy(opts(), { getOwnPropertyDescriptor() { throw error; }, get() { throw error; } });
  equal(live(form(), revoked), '');
  equal(live(form(), throwing), '');
  equal(live(revoked), '');
  equal(formParts(asBlock(revoked)), null);
  equal(touched, 0);
});

test('a list whose length says 0 but holds index 0 draws no question, its length read once', () => {
  const reads = new Map();
  const lying = counted(new Proxy([{ prompt: 'Hidden' }], {
    get: (t, key, r) => key === 'length' ? 0 : Reflect.get(t, key, r),
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value: 0, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, key),
  }), reads);
  const html = live({ ...form(), questions: lying });
  equal(html.includes('Hidden'), false);
  equal(html.includes('<dl'), false);
  equal(reads.get('describe:length') ?? 0, 1);
  equal(reads.get('get:length') ?? 0, 0);
});

test('an escaper that throws or answers no string leaves those words out', () => {
  let thrown = 0;
  const boom = () => { thrown += 1; throw new Error('escaper'); };
  const html = live(form(), { mark: 'm', escape: boom });
  equal(html.startsWith('<div m data-slot="agility-form"'), true);
  equal(html.replace(/<[^>]*>/g, ''), '', 'no words, and no throw');
  equal(thrown > 0, true);
  equal(live(form(), { mark: 'm', escape: () => ({ toString: () => 'planted' }) }).includes('planted'), false);
  equal(live(form(), { mark: { toString: () => 'planted' }, escape }).includes('planted'), false);
});
