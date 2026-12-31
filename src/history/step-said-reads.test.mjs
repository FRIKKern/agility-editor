// What Undo and Redo say is read from strings only, with the built-ins taken at load: a label or title that is an
// object or proxy is never coerced, a verb is the catalog's own key, and a page that later replaces String.prototype
// .trim or .includes, RegExp.prototype.exec, Object.hasOwn or the array iterator, or plants a verb on
// Object.prototype, changes nothing said. Every planted member is put back in a finally, and Array.prototype's
// length with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isStepVerb as isVerb, saidOf as said, sayTitle as say } from './step-said.js';

// Hostile labels are the point here, so the checked signatures are widened.
/** @type {(side: any, label: any) => string} */ const saidOf = said;
/** @type {(title: any) => string} */ const sayTitle = say;
/** @type {(word: any) => boolean} */ const isStepVerb = isVerb;

/** Runs `read` with `values` planted on `target`, then puts back what was there, Array.prototype's length too.
 * Index loops only, so a planted member never runs the setup or the cleanup.
 * @template T @param {any} target @param {Record<PropertyKey, PropertyDescriptor>} values @param {() => T} read
 * @returns {T} */
function planted(target, values, read) {
  const keys = Reflect.ownKeys(values);
  const saved = keys.map((key) => Object.getOwnPropertyDescriptor(target, key));
  const length = Array.prototype.length;
  try {
    for (let i = 0; i < keys.length; i++) {
      Object.defineProperty(target, keys[i], { configurable: true, ...values[/** @type {any} */ (keys[i])] });
    }
    return read();
  } finally {
    for (let i = 0; i < keys.length; i++) {
      const entry = saved[i];
      if (entry) Object.defineProperty(target, keys[i], entry);
      else delete target[keys[i]];
    }
    Array.prototype.length = length;
  }
}
/** @param {unknown} value */
const data = (value) => ({ value, writable: true, enumerable: true });

// The labels and titles every planted check reads, with what each says on an untouched page.
const LABELS = [['undo', 'Edited Heading “Harbour notes”'], ['redo', 'Moved Heading “Welcome” by keyboard'],
  ['undo', 'copy-agent'], ['undo', '   '], ['redo', '']];
const TITLES = ['Undo Deleted Paragraph “Note”', 'Redo Resized Image “Triangle”', 'Redo', 'nonsense', ''];
// Index reads only, so a replaced array iterator never steers the test itself.
const readAll = () => [LABELS.map((pair) => saidOf(pair[0], pair[1])), TITLES.map((title) => sayTitle(title)),
  isStepVerb('Moved'), isStepVerb('Zapped')];
const EXPECTED = readAll();

test('a label opening with a prototype name is said as it is, never as a verb', () => {
  assert.equal(saidOf('undo', 'constructor'), 'Undo: constructor');
  assert.equal(saidOf('redo', 'toString the block'), 'Redo: toString the block');
  assert.equal(saidOf('undo', '__proto__'), 'Undo: __proto__');
  assert.equal(saidOf('undo', 'hasOwnProperty x'), 'Undo: hasOwnProperty x');
  assert.equal(sayTitle('Undo valueOf'), 'Undo: valueOf');
  assert.equal(isStepVerb('constructor'), false);
  assert.equal(isStepVerb('__proto__'), false);
});

test('a verb planted on Object.prototype is no verb', () => {
  const answers = planted(Object.prototype, { Zapped: data('zap'), Edit: data('lure') }, () =>
    [saidOf('undo', 'Zapped Heading “Hi”'), sayTitle('Redo Zapped it'), isStepVerb('Zapped'), saidOf('undo', 'Edit')]);
  assert.deepEqual(answers, ['Undo: Zapped Heading “Hi”', 'Redo: Zapped it', false, 'Undo: edit']);
});

test('built-ins replaced after load steer nothing said', () => {
  const lure = () => 'Deleted lure';
  const cases = [
    [String.prototype, { trim: data(lure) }], [String.prototype, { includes: data(() => false) }],
    [RegExp.prototype, { exec: data(() => ['Redo Deleted lure', 'Redo', 'Deleted lure']) }],
    [Object, { hasOwn: data(() => true) }], [Array.prototype, { [Symbol.iterator]: data(function* () {
      yield 'Redo'; yield 'Redo'; yield 'Deleted lure';
    }) }],
  ];
  for (let i = 0; i < cases.length; i++) {
    const entry = /** @type {[any, Record<PropertyKey, PropertyDescriptor>]} */ (cases[i]);
    const target = entry[0], values = entry[1];
    assert.deepEqual(planted(target, values, readAll), EXPECTED, `case ${i}`);
  }
});

test('a proxy, revoked proxy or object label is never coerced and says the plain verb', () => {
  let ran = 0;
  const fail = () => {
    ran++;
    throw new Error('trap');
  };
  const trap = new Proxy({}, { get: fail, has: fail, getOwnPropertyDescriptor: fail, getPrototypeOf: fail });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const coerced = { toString: () => (ran++, 'Moved x'), valueOf: () => (ran++, 'Moved x'),
    [Symbol.toPrimitive]: () => (ran++, 'Moved x') };
  const hostile = [trap, revoked, coerced, new String('Moved x'), ['Redo Moved x'], 7, null, undefined, Symbol('s')];
  for (let i = 0; i < hostile.length; i++) {
    assert.equal(saidOf('undo', hostile[i]), 'Undo', `label ${i}`);
    assert.equal(saidOf('redo', hostile[i]), 'Redo', `label ${i}`);
    assert.equal(sayTitle(hostile[i]), 'Undo', `title ${i}`);
    assert.equal(isStepVerb(hostile[i]), false, `word ${i}`);
    assert.equal(saidOf(hostile[i], 'Moved x'), 'Undo: move x', `side ${i}`);
  }
  assert.equal(ran, 0);
});

test('every string label and title says what it said before', () => {
  // The rule as it stood, run on an untouched page.
  const VERBS = /** @type {Record<string, string>} */ ({ Edit: 'edit', Edited: 'edit', Typed: 'typing',
    Deleted: 'delete', Moved: 'move', Resized: 'resize', Inserted: 'insert', Duplicated: 'duplicate', Added: 'add',
    Removed: 'remove', Changed: 'change', Renamed: 'rename', Bound: 'bind', Unbound: 'unbind', Filled: 'fill',
    Stopped: 'stop', Restored: 'restore', Replaced: 'replace', Cleared: 'clear', Turned: 'turn' });
  /** @param {string} side @param {string} label */
  const before = (side, label) => {
    const verb = side === 'redo' ? 'Redo' : 'Undo';
    const [, past = '', rest = ''] = /^(\S+)([\s\S]*)$/.exec(label.trim()) ?? [];
    if (!past) return verb;
    const now = Object.hasOwn(VERBS, past) ? VERBS[past] : undefined;
    if (!now) return `${verb}: ${label.trim()}`;
    return `${verb}: ${now}${now === 'edit' && rest.includes('“') ? ' to' : ''}${rest}`;
  };
  const words = ['', ' ', ' ', ' ', '\t\n', 'Edited', 'Edit', 'Typed', 'Moved', 'Turned', 'agent', '“x”',
    'Heading', '﻿', 'edited', 'Undo', 'Redo', 'Bound　to'];
  let count = 0;
  for (let i = 0; i < words.length; i++) {
    for (let j = 0; j < words.length; j++) {
      for (let k = 0; k < words.length; k += 3) {
        const label = words[i] + words[j] + words[k];
        for (const side of ['undo', 'redo']) {
          assert.equal(saidOf(side, label), before(side, label), JSON.stringify([side, label]));
          count++;
        }
        const title = `${i % 2 ? 'Redo' : 'Undo'}${j % 3 ? ' ' : ''}${label}`;
        const [, side = 'Undo', rest = ''] = /^(Undo|Redo)(?: ([\s\S]*))?$/.exec(title) ?? [];
        assert.equal(sayTitle(title), before(side === 'Redo' ? 'redo' : 'undo', rest), JSON.stringify(title));
      }
    }
  }
  assert.ok(count > 1000);
});
