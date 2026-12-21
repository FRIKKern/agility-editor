import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './shell-commands.js';
import { MAX_DEPTH, MAX_VISITS, shellReader } from './shell-commands-read.js';

// Hostile and loosely typed input is the point here, so the verbs are called untyped.
const { checkShortcutConflicts, planShellCommand, resolveShellCommands } = /** @type {Record<string, Function>} */ (
  /** @type {unknown} */ (typed));
const UNREAD = /^TypeError: Unreadable shell command data$/;
const LIST = /^TypeError: Expected a list of commands$/;
const refusal = { ok: false, reason: 'shell-data' };
const rows = () => [{ id: 'a', enabled: true, shortcut: 'cmd+k' }, { id: 'b', enabled: true, shortcut: 'meta+K' }];
const conflict = [{ shortcut: 'meta+k', commandIds: ['a', 'b'] }];
const switchWeb = (/** @type {unknown} */ context) => planShellCommand('page-builder', 'email', context,
  { id: 'switch-surface:web' });

/** A record `levels` deep. @param {number} levels */
function nest(levels) {
  let value = {};
  for (let i = 0; i < levels; i++) value = { inner: value };
  return value;
}

test('depth is capped: MAX_DEPTH levels read, one more is unreadable, never a stack overflow', () => {
  assert.equal(switchWeb({ doc: nest(MAX_DEPTH - 1) }).ok, true);
  assert.deepEqual(switchWeb({ doc: nest(MAX_DEPTH) }), refusal);
  assert.deepEqual(switchWeb({ doc: nest(100_000) }), refusal);
  assert.throws(() => resolveShellCommands('page-builder', 'web', { doc: nest(MAX_DEPTH) }), UNREAD);
  const shared = nest(MAX_DEPTH - 2);
  assert.deepEqual(switchWeb({ doc: shared, again: { deeper: { still: shared } } }), refusal);
});

test('a cycle is unreadable, through string, symbol and non-enumerable keys alike', () => {
  const plain = /** @type {Record<PropertyKey, unknown>} */ ({});
  plain.self = plain;
  const symbol = /** @type {Record<PropertyKey, unknown>} */ ({});
  symbol[Symbol('self')] = { back: symbol };
  const hidden = Object.defineProperty({}, 'self', { value: null, writable: true, enumerable: false });
  Reflect.set(hidden, 'self', hidden);
  for (const doc of [plain, symbol, hidden]) {
    assert.deepEqual(switchWeb({ doc }), refusal);
    assert.throws(() => resolveShellCommands('page-builder', 'web', { doc }), UNREAD);
  }
});

test('the budget is one per call: every visit, primitive and undefined included, and every key is charged', () => {
  const reader = shellReader();
  // One visit for the record, one per key, one per value: 1 + 2n steps.
  const width = (MAX_VISITS - 2) / 2;
  const wide = /** @type {Record<PropertyKey, unknown>} */ ({});
  for (let i = 0; i < width; i++) wide[i % 2 ? Symbol(String(i)) : `k${i}`] = undefined;
  assert.notEqual(reader.read(wide), reader.unread);
  assert.equal(reader.read(undefined), undefined);
  assert.equal(reader.read(undefined), reader.unread);
  assert.equal(reader.read('web'), reader.unread);
  const big = /** @type {Record<string, unknown>} */ ({});
  for (let i = 0; i < MAX_VISITS / 2; i++) big[`k${i}`] = 1;
  assert.deepEqual(switchWeb({ doc: big }), refusal);
  const half = /** @type {Record<string, unknown>} */ ({});
  for (let i = 0; i < MAX_VISITS / 4; i++) half[`k${i}`] = 1;
  assert.equal(switchWeb({ doc: half }).ok, true);
  assert.deepEqual(planShellCommand('page-builder', 'email', { doc: half }, { id: 'switch-surface:web' },
    { again: { ...half } }), refusal);
});

test('keys are counted before any descriptor is read', () => {
  let described = 0;
  const keys = Array.from({ length: MAX_VISITS + 1 }, (_, i) => `k${i}`);
  const target = Object.fromEntries(keys.map((key) => [key, 1]));
  const flood = new Proxy(target, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor(object, key) { described += 1; return Reflect.getOwnPropertyDescriptor(object, key); },
  });
  assert.deepEqual(switchWeb({ doc: flood }), refusal);
  assert.equal(described, 0);
});

test('the command list is checked whole before an item: lies, holes, extra keys and cycles are refused', () => {
  assert.deepEqual(checkShortcutConflicts(rows()), conflict);
  assert.deepEqual(checkShortcutConflicts([]), []);
  const holed = rows();
  delete holed[0];
  const extra = Object.assign(rows(), { note: 'x' });
  const hiddenExtra = Object.defineProperty(rows(), 'note', { value: 'x', enumerable: false });
  const symbolic = Object.assign(rows(), { [Symbol('x')]: 1 });
  const cyclic = /** @type {unknown[]} */ (rows());
  cyclic.push(cyclic);
  const deep = /** @type {unknown[]} */ ([]);
  let at = deep;
  for (let i = 0; i < MAX_DEPTH + 1; i++) { const next = /** @type {unknown[]} */ ([]); at.push(next); at = next; }
  let items = 0;
  const lying = new Proxy(rows(), {
    ownKeys: () => ['0', '1', '2', 'length'],
    getOwnPropertyDescriptor(list, key) {
      if (key !== 'length') items += 1;
      return Reflect.getOwnPropertyDescriptor(list, key);
    },
  });
  const short = new Proxy(rows(), { ownKeys: () => ['0', 'length'] });
  const callable = new Proxy(function rowsList() {}, {});
  for (const value of [holed, extra, hiddenExtra, symbolic, cyclic, deep, lying, short, callable, rows]) {
    assert.throws(() => checkShortcutConflicts(value), LIST);
  }
  for (const value of [undefined, null, 'cmd+k', 7, { 0: rows()[0], length: 1 }]) {
    assert.throws(() => checkShortcutConflicts(value), LIST);
  }
  assert.equal(items, 0);
});

test('a list arriving in any argument meets the same checks', () => {
  const holed = ['hero'];
  holed.length = 2;
  const blocks = Object.assign([{ id: 'hero', type: 'heading' }], { extra: true });
  const context = { section: { id: 's1', blocks }, selection: { section: 's1', ids: holed } };
  assert.deepEqual(switchWeb(context), refusal);
  assert.throws(() => resolveShellCommands('page-builder', 'web', context), UNREAD);
  assert.deepEqual(planShellCommand('page-builder', 'web', {}, [{ id: 'switch-surface:tui' }]).reason,
    'invalid-shortcut');
  assert.deepEqual(planShellCommand('page-builder', 'web', {}, { id: 'switch-surface:tui' }, [, 1]), refusal);
});

test('a list length is charged like any slot: shared rows cannot slip past the budget', () => {
  // A list of n references to one 3-key row costs 1 + (n + 1) keys + 1 length + 7 for the row + (n - 1) reuses.
  const row = { id: 'a', enabled: false, shortcut: 'cmd+k' };
  const over = (MAX_VISITS - 8) / 2, fits = over - 1;
  assert.deepEqual(checkShortcutConflicts(Array.from({ length: fits }, () => row)), []);
  assert.throws(() => checkShortcutConflicts(Array.from({ length: over }, () => row)), LIST);
  const reader = shellReader();
  assert.notEqual(reader.read(Array.from({ length: fits }, () => row)), reader.unread);
  assert.equal(reader.read(1), 1);
  assert.equal(reader.read(1), reader.unread);
});

test('a list length is one level deeper: an empty list fits one level above where an empty record does', () => {
  /** @param {unknown} leaf @param {number} levels */
  const wrap = (leaf, levels) => {
    let value = leaf;
    for (let i = 0; i < levels; i++) value = { inner: value };
    return value;
  };
  const read = (/** @type {unknown} */ value) => {
    const reader = shellReader();
    return reader.read(value) !== reader.unread;
  };
  assert.equal(read(wrap({}, MAX_DEPTH)), true);
  assert.equal(read(wrap([], MAX_DEPTH - 1)), true);
  assert.equal(read(wrap([], MAX_DEPTH)), false);
  const list = /** @type {unknown[]} */ ([]);
  // A reused list keeps the height its length gave it, so it meets the same cap where it stands again.
  assert.equal(read({ a: wrap(list, MAX_DEPTH - 2), b: { c: wrap(list, MAX_DEPTH - 3) } }), true);
  assert.equal(read({ a: wrap(list, MAX_DEPTH - 2), b: wrap(list, MAX_DEPTH - 1) }), false);
});
