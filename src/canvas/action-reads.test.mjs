import { equal, doesNotThrow } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { actionHref, appendActionHint, buildAction } from './action.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
/** @type {Document} */
const document = new JSDOM('').window.document;

/** @typedef {import('../model/types.js').Block} Block */
/** @param {unknown} value */
const asBlock = (value) => /** @type {Block} */ (value);
/** @param {unknown} block @param {string} [label] */
const draw = (block, label = '') => buildAction(document, asBlock(block), label);
/** @param {unknown} block */
const shape = (block) => {
  const node = draw(block, 'Label');
  const { localName, dataset, textContent, style } = node;
  return `${localName} ${node.getAttribute('href')} ${dataset.slot} ${textContent} [${style.cssText}]`;
};
/** @param {unknown} block */
const hint = (block) => {
  const group = document.createElement('div');
  appendActionHint(group, asBlock(block));
  return `${group.getAttribute('aria-description')} ${group.children.length}`;
};

/** A stand-in document whose elements keep every field this module writes as their own data, so it runs under
 * Array.prototype setters and replaced built-ins that jsdom itself cannot. */
const stub = /** @type {Document} */ (/** @type {unknown} */ ({
  createElement: (/** @type {string} */ localName) => ({
    localName, href: null, dir: '', textContent: '', tabIndex: 0, draggable: true, events: '',
    dataset: { slot: '' }, style: { cssText: '' },
    /** @param {string} type */
    addEventListener(type) { this.events += `${type} `; },
  }),
}));
/** @param {unknown} block */
const stubbed = (block) => {
  const node = /** @type {HTMLAnchorElement & { events: string }} */ (buildAction(stub, asBlock(block), 'Label'));
  const { localName, href, dataset, textContent, events, style } = node;
  return `${localName} ${href} ${dataset.slot} ${textContent} ${events}[${style.cssText}]`;
};

/** A proxy over `target` counting each trap by key. @param {object} target @param {Map<string, number>} reads */
function counted(target, reads) {
  /** @param {string} name @param {PropertyKey} key */
  const tick = (name, key) => reads.set(`${name}:${String(key)}`, (reads.get(`${name}:${String(key)}`) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    has(t, key) { tick('has', key); return Reflect.has(t, key); },
    ownKeys(t) { tick('ownKeys', ''); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('fields polluted onto Object.prototype, and setters on Array.prototype, reach no link, words or style', () => {
  const proto = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Object.prototype));
  const arrays = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype));
  let sets = 0;
  proto.href = 'https://planted.example/';
  proto.type = 'action';
  proto.tone = 'lead';
  proto.text = 'planted words';
  proto.binding = { field: 'planted' };
  try {
    equal(shape({ type: 'link' }), 'a # agility-link Label [color: inherit; text-decoration: underline;]');
    equal(shape({ type: 'action', binding: {} }), 'a null agility-action Label []');
    equal(hint({ type: 'action' }), 'No URL yet 1');
    equal(hint({ type: 'link' }), 'null 0');
    for (const at of ['0', '1', '2', '3']) {
      Object.defineProperty(Array.prototype, at, { set() { sets += 1; }, configurable: true });
    }
    equal(actionHref(asBlock({ type: 'link' })), '#');
    equal(actionHref(asBlock({})), '#');
    equal(stubbed({ type: 'link', binding: [] }),
      'a # agility-link Label click auxclick [color: inherit; text-decoration: underline;]');
    equal(sets, 0);
  } finally {
    delete proto.href;
    delete proto.type;
    delete proto.tone;
    delete proto.text;
    delete proto.binding;
    for (const at of ['0', '1', '2', '3']) delete arrays[at];
  }
});

test('a getter on the block or its binding never runs and supplies nothing', () => {
  let runs = 0;
  const block = { type: 'action', text: 'Go', get href() { runs += 1; return 'https://got.example/'; } };
  const bound = { type: 'action', binding: { get field() { runs += 1; return 'title'; } } };
  Object.defineProperty(block, 'tone', { get() { runs += 1; return 'lead'; }, enumerable: true });
  equal(shape(block), 'a null agility-action Go []');
  equal(actionHref(asBlock(block)), '');
  equal(hint(block), 'No URL yet 1');
  equal(shape(bound), 'a null agility-action Label []', 'a binding whose field is a getter is none');
  equal(runs, 0);
});

test('each call lists the block and its binding once, describes each key once and runs no get', () => {
  for (const call of [
    (/** @type {unknown} */ b) => draw(b, 'L'),
    (/** @type {unknown} */ b) => actionHref(asBlock(b)),
    (/** @type {unknown} */ b) => hint(b),
  ]) {
    /** @type {Map<string, number>} */ const reads = new Map();
    const binding = counted({ field: 'link', mode: 'link' }, reads);
    call(counted({ type: 'action', text: 'Go', tone: 'lead', binding }, reads));
    const seen = [...reads].map(([key, n]) => `${key}=${n}`).sort().join(' ');
    equal(seen, 'describe:binding=1 describe:field=1 describe:mode=1 describe:text=1 describe:tone=1 '
      + 'describe:type=1 ownKeys:=2');
  }
});

test('a revoked or throwing proxy, as the block or its binding, throws nothing and draws an empty link', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const thrown = new Error('trap');
  const thrower = new Proxy({}, { ownKeys() { throw thrown; }, get() { throw thrown; } });
  for (const block of [revoked.proxy, thrower]) {
    doesNotThrow(() => draw(block));
    equal(shape(block), 'a # agility-action Label []');
    equal(actionHref(asBlock(block)), '#');
    equal(hint(block), 'null 0');
  }
  equal(shape({ type: 'action', href: 'https://ok.example/', binding: revoked.proxy }),
    'a https://ok.example/ agility-action Label []');
  equal(shape({ type: 'link', binding: thrower }),
    'a # agility-link Label [color: inherit; text-decoration: underline;]');
  equal(thrown.message, 'trap');
});

test('built-ins replaced after load are never called', () => {
  const saved = {
    iterator: Array.prototype[Symbol.iterator], ownKeys: Reflect.ownKeys, apply: Reflect.apply,
    describe: Object.getOwnPropertyDescriptor, hasOwn: Object.hasOwn, isArray: Array.isArray, create: Object.create,
  };
  let calls = 0;
  const trap = () => { calls += 1; throw new Error('replaced'); };
  let shown = '';
  try {
    Array.prototype[Symbol.iterator] = trap;
    Reflect.ownKeys = trap;
    Reflect.apply = trap;
    Object.getOwnPropertyDescriptor = trap;
    Object.hasOwn = trap;
    Array.isArray = /** @type {typeof Array.isArray} */ (/** @type {unknown} */ (trap));
    Object.create = trap;
    shown = stubbed({ type: 'link', text: 'Read', href: 'https://ok.example/', binding: { field: 'x' } });
  } finally {
    Array.prototype[Symbol.iterator] = saved.iterator;
    Reflect.ownKeys = saved.ownKeys;
    Reflect.apply = saved.apply;
    Object.getOwnPropertyDescriptor = saved.describe;
    Object.hasOwn = saved.hasOwn;
    Array.isArray = saved.isArray;
    Object.create = saved.create;
  }
  equal(shown, 'a https://ok.example/ agility-link Read click auxclick '
    + '[color: inherit; text-decoration: underline;]');
  equal(calls, 0);
});
