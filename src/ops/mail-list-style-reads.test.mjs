import { equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { LIST_ITEM, listBox, readList } from './mail-list-style.js';
import { mailList } from './mail-list.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, assign = Object.assign, create = Object.create;
/** A descriptor with no prototype, so a planted `get` or `set` cannot join it. @param {PropertyDescriptor} fields
 * @returns {PropertyDescriptor} */
const entry = (fields) => assign(create(null), fields);
const LIST = { ordered: true, start: 9, items: ['Arrive & <sign>', { text: 'Leave', children: [
  { type: 'list', task: true, items: [{ text: 'Pack', checked: true }, 'Lock up'] }] }, 7] };
const DRAWN = mailList(LIST) ?? '';
const BOXES = [listBox(0), listBox(1), listBox(2, 'none'), listBox(5, 'decimal')];

/** @param {number} depth @param {string} inner */
const nested = (depth, inner) => `<ul${listBox(depth)}><li${LIST_ITEM}>x${inner}</li></ul>`;
/** Lists nested `count` deep, the deepest drawn by `deepest`. @param {number} count @param {string} deepest */
function deep(count, deepest) {
  let html = deepest;
  for (let depth = count - 1; depth >= 0; depth -= 1) html = nested(depth, html);
  return html;
}

/** Runs `body` with `keys` planted on `proto`, then puts back what they replaced (an array's length too).
 * @param {any} proto @param {Record<PropertyKey, unknown>} keys @param {() => void} body */
function planted(proto, keys, body) {
  const names = ownKeys(keys), before = names.map((name) => describe(proto, name));
  const length = describe(Array.prototype, 'length');
  try {
    for (let i = 0; i < names.length; i += 1) define(proto, names[i], entry({ value: keys[names[i]],
      writable: true, configurable: true }));
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      const was = before[i];
      if (was) define(proto, names[i], entry(was));
      else remove(proto, names[i]);
    }
    if (length) define(Array.prototype, 'length', entry(length));
  }
}

/** An object whose every trap and conversion is counted. @param {{ ran: number }} seen */
function hostile(seen) {
  const trap = () => { seen.ran += 1; throw new Error('trap'); };
  return new Proxy({}, { get: trap, getOwnPropertyDescriptor: trap, ownKeys: trap, has: trap, getPrototypeOf: trap });
}

test('valid lists read and style exactly as before', () => {
  equal(readList(DRAWN, 0), DRAWN.length);
  equal(readList(`ab${DRAWN}`, 2), DRAWN.length + 2);
  equal(readList(DRAWN, 1), -1);
  equal(readList(deep(7, ''), 0), deep(7, '').length, 'seven levels read');
  equal(readList(deep(8, ''), 0), -1, 'an eighth level is refused');
  equal(BOXES[0], ' style="margin: 1em 0 1em 24px; padding: 0; list-style-type: disc;"');
  equal(BOXES[1], ' style="margin: 4px 0 0 24px; padding: 0; list-style-type: circle;"');
  equal(BOXES[2], ' style="margin: 4px 0 0 24px; padding: 0; list-style-type: none;" role="list"');
  equal(BOXES[3], ' style="margin: 4px 0 0 24px; padding: 0; list-style-type: decimal;"');
  equal(listBox(3), listBox(0).replace('1em 0 1em', '4px 0 0'));
});

test('an index or key planted on Array.prototype or Object.prototype reads no level past the deepest', () => {
  const eighth = new RegExp(`<(ul)${listBox(7)}>`, 'y');
  planted(Array.prototype, { 7: eighth, 8: eighth }, () => {
    equal(readList(deep(8, ''), 0), -1, 'no eighth level from Array.prototype[7]');
    equal(readList(nested(7, ''), 0, 7), -1);
    equal(readList(DRAWN, 0), DRAWN.length);
  });
  equal(readList(DRAWN, 0, /** @type {any} */ ('length')), -1, 'a level that is a key, not a number');
  planted(Object.prototype, { '-1': 'leak', 1.5: 'leak', NaN: 'leak' }, () => {
    for (const level of [-1, 1.5, NaN, Infinity]) throws(() => listBox(level), TypeError);
    for (const depth of [-1, 1.5, NaN, Infinity, 2 ** 53]) equal(readList(DRAWN, 0, depth), -1);
    equal(listBox(1), BOXES[1]);
  });
  equal(Array.prototype.length, 0, 'Array.prototype keeps its length');
});

test('markup, places and levels that are not plain values run no trap and no conversion', () => {
  const seen = { ran: 0 };
  const sly = { toString() { seen.ran += 1; return DRAWN; }, valueOf() { seen.ran += 1; return 0; },
    [Symbol.toPrimitive]() { seen.ran += 1; return 0; } };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const html of [sly, hostile(seen), revoked.proxy, new String(DRAWN), null, 3, Symbol('x')]) {
    equal(readList(/** @type {any} */ (html), 0), -1);
  }
  for (const at of [sly, hostile(seen), revoked.proxy, -1, 0.5, '0', 1n, Symbol('x')]) {
    equal(readList(DRAWN, /** @type {any} */ (at)), -1);
  }
  equal(readList(DRAWN, 0, /** @type {any} */ (sly)), -1);
  for (const bad of [sly, hostile(seen), revoked.proxy, '1', 1n]) {
    throws(() => listBox(/** @type {any} */ (bad)), TypeError);
    throws(() => listBox(0, /** @type {any} */ (bad)), TypeError);
  }
  throws(() => listBox(0, /** @type {any} */ ('disc')), TypeError);
  equal(seen.ran, 0, 'no trap, toString or valueOf ran');
});

test('replaced RegExp, String, Number and Array members change no reading and no style', () => {
  const boom = () => { throw new Error('replaced'); };
  const html = `${deep(3, '')}${DRAWN}`;
  planted(RegExp.prototype, { exec: boom, test: boom, [Symbol.match]: boom }, () => planted(String.prototype,
    { startsWith: boom, slice: boom, [Symbol.iterator]: boom }, () => planted(Number, { isSafeInteger: boom },
    () => planted(Array.prototype, { at: boom, [Symbol.iterator]: boom }, () => {
      equal(readList(DRAWN, 0), DRAWN.length);
      equal(readList(html, 0), deep(3, '').length);
      equal(readList(html, deep(3, '').length), html.length);
      equal(readList(deep(8, ''), 0), -1);
      equal(`${listBox(0)}|${listBox(1)}|${listBox(2, 'none')}|${listBox(5, 'decimal')}`, BOXES.join('|'));
    }))));
  equal(readList(DRAWN, 0), DRAWN.length, 'everything put back');
});
