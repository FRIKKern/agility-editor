import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildList, listHtml } from './list.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('').window;

/** @param {string} text */
const escape = (text) => text.replaceAll('<', '&lt;');
const item = (/** @type {string} */ text, /** @type {any[]} */ lists = []) => ({ text, checked: false, lists });
const list = (/** @type {any} */ items, more = {}) => ({ ordered: false, start: 1, task: false, items, ...more });
/** @param {any} value @param {any} [opts] */
const html = (value, opts = { escape }) => listHtml(value, opts);
/** An element as markup, written from its tags, attributes and words. @param {Element} node @returns {string} */
const markup = (node) => `<${node.localName}${[...node.attributes].map((at) => ` ${at.name}="${at.value}"`).join('')}>`
  + ([...node.children].map(markup).join('') || node.textContent) + `</${node.localName}>`;
/** @param {any} value */
const dom = (value) => markup(buildList(document, value));
const li = (/** @type {string} */ words, nested = '') => `<li><div dir="auto">${words}</div>${nested}</li>`;

/** A proxy over `target` that counts each trap by key, so a test can see what was read and how often.
 * @param {object} target @param {Map<string, number>} reads */
function counted(target, reads) {
  /** @param {string} name @param {PropertyKey} key */
  const tick = (name, key) => reads.set(`${name}:${String(key)}`, (reads.get(`${name}:${String(key)}`) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
  });
}

test('a key polluted onto Object.prototype or Array.prototype supplies no item, words or nested list', () => {
  const proto = /** @type {any} */ (Object.prototype), arrays = /** @type {any} */ (Array.prototype);
  proto.items = [item('planted item')];
  proto.lists = [list([item('planted list')])];
  proto.text = 'planted words';
  arrays[0] = item('planted hole');
  try {
    const value = list([, { checked: false }, { text: 'own', checked: false }]); // eslint-disable-line no-sparse-arrays
    equal(html(value), `<ul>${li('')}${li('own')}</ul>`);
    equal(dom(value), `<ul>${li('')}${li('own')}</ul>`);
    equal(html({ ordered: true, start: 1, task: false }), '<ol></ol>', 'an inherited items list is none');
  } finally {
    delete proto.items;
    delete proto.lists;
    delete proto.text;
    delete arrays[0];
  }
});

test('a getter on a list, an item or the options never runs and supplies nothing', () => {
  let runs = 0;
  const value = list([{ get text() { runs += 1; return 'got'; }, lists: [] }, item('plain')]);
  Object.defineProperty(value, 'task', { get() { runs += 1; return true; }, enumerable: true });
  const opts = { get escape() { runs += 1; return escape; } };
  equal(html(value), `<ul>${li('')}${li('plain')}</ul>`);
  equal(dom(value), `<ul>${li('')}${li('plain')}</ul>`);
  equal(listHtml(/** @type {any} */ (value), /** @type {any} */ (opts)), `<ul>${li('')}${li('')}</ul>`);
  equal(runs, 0);
});

test('a revoked or throwing proxy, as the list, an item, its items or a length past any list, throws nothing', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const thrower = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  const endless = new Proxy([item('a')], {
    get: (t, key, r) => key === 'length' ? Infinity : Reflect.get(t, key, r),
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value: Infinity, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, key),
  });
  equal(html(revoked.proxy), '<ul></ul>');
  equal(dom(revoked.proxy), '<ul></ul>');
  equal(html(thrower), '<ul></ul>');
  equal(html(list([revoked.proxy, thrower, item('kept', [revoked.proxy])])), `<ul>${li('kept')}</ul>`);
  equal(html(list(endless)), '<ul></ul>', 'a length of Infinity is no list');
  equal(html(list(revoked.proxy)), '<ul></ul>');
});

test('a shared item or nested list is described once per key per call, and never read by get', () => {
  /** @type {Map<string, number>[]} */ const reads = [new Map(), new Map(), new Map(), new Map()];
  const nested = counted(list([item('inner')]), reads[0]), shared = counted(item('twice', [nested, nested]), reads[1]);
  const value = counted(list(counted([shared, shared], reads[2]), { task: true }), reads[3]);
  const inner = `<ul>${li('inner')}</ul>`, twice = li('☐ twice', inner + inner);
  equal(html(value), `<ul style="list-style: none;" role="list">${twice}${twice}</ul>`);
  for (const counts of reads) {
    equal([...counts.keys()].filter((key) => key.startsWith('get:')).length, 0, 'no get trap ran');
    equal(Math.max(...counts.values()), 1, 'each key described at most once');
  }
});

test('a list nested inside itself is drawn once there, and no deeper than list-items.js reads', () => {
  /** @type {any} */ const value = list([]);
  value.items.push(item('self', [value]));
  equal(html(value), `<ul>${li('self')}</ul>`);
  equal(dom(value), `<ul>${li('self')}</ul>`);
  /** @type {any} */ let deep = list([item('bottom')]);
  for (let i = 0; i < 20; i += 1) deep = list([item(`level ${19 - i}`, [deep])]);
  equal((html(deep).match(/<ul>/g) ?? []).length, 7);
});

test('an escaper that throws, is revoked or answers no string writes no words, and throws nothing', () => {
  const value = list([item('<b>')], { ordered: true, start: 3 });
  const revoked = Proxy.revocable(escape, {});
  revoked.revoke();
  const options = Proxy.revocable({ escape }, {});
  options.revoke();
  const empty = `<ol start="">${li('')}</ol>`;
  equal(html(value, { escape: () => { throw new Error('escape'); } }), empty);
  equal(html(value, { escape: revoked.proxy }), empty);
  equal(html(value, { escape: () => ({ toString: () => '<b>' }) }), empty);
  equal(html(value, options.proxy), empty);
  equal(html(value, { mark: 'data-block-id="x"', escape }), `<ol data-block-id="x" start="3">${li('&lt;b>')}</ol>`);
});

test('a replaced Array.prototype member changes no list', () => {
  const arrays = /** @type {any} */ (Array.prototype);
  const saved = { map: arrays.map, forEach: arrays.forEach, join: arrays.join, push: arrays.push };
  const value = list([item('one'), item('two', [list([item('three')])])], { ordered: true, start: 2 });
  let got = '';
  arrays.map = arrays.forEach = arrays.join = arrays.push = () => { throw new Error('replaced'); };
  try {
    got = listHtml(/** @type {any} */ (value), { escape: (text) => /** @type {string} */ (text) });
  } catch (error) {
    got = String(error);
  } finally {
    Object.assign(arrays, saved);
  }
  equal(got, `<ol start="2">${li('one')}${li('two', `<ul>${li('three')}</ul>`)}</ol>`);
});

test('a replaced Number.isSafeInteger changes no task box, on the canvas or the live page', () => {
  const saved = Number.isSafeInteger;
  const value = list([item('open'), { text: 'done', checked: true, lists: [] }], { task: true });
  /** @type {unknown[]} */ const got = [];
  Number.isSafeInteger = () => { throw new Error('replaced'); };
  try {
    got.push(listHtml(/** @type {any} */ (value), { escape: (text) => /** @type {string} */ (text) }));
    got.push(buildList(document, /** @type {any} */ (value)));
  } catch (error) {
    got.push(String(error));
  } finally {
    Number.isSafeInteger = saved;
  }
  const want = `<ul style="list-style: none;" role="list">${li('☐ open')}${li('☑ done')}</ul>`;
  equal(got[0], want);
  equal(got[1] instanceof document.defaultView.Element ? markup(/** @type {Element} */ (got[1])) : got[1], want);
});
