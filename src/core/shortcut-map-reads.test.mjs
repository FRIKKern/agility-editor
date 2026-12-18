// Shortcut lists, routes and conflicts read their input as own data: a throwing or revoked proxy is refused with the
// module's own error, a binding list needs each index below its length as an own enumerable key, and built-ins
// replaced after load (Array.prototype.length too) change nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectShortcutConflicts, listProfileShortcuts, resolveShortcut } from './shortcut-map.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const SavedTypeError = TypeError, SavedRangeError = RangeError;
const PAGE = 'page-builder', PALETTE = 'open-command-palette';
/** @param {string} commandId @param {string | null} [shortcut] @returns {any} */
const row = (commandId, shortcut = 'Mod+K') => ({ profileId: PAGE, scope: 'shell', commandId, shortcut });

/** Runs `fn` with each [object, key, descriptor] defined, then puts back each original descriptor. Only index loops
 * and saved functions run while the patches are in place.
 * @param {[any, PropertyKey, PropertyDescriptor][]} list @param {() => any} fn */
function patched(list, fn) {
  const saved = list.map(([obj, key]) => describe(obj, key));
  let done = 0;
  try {
    for (; done < list.length; done++) define(list[done][0], list[done][1], list[done][2]);
    return fn();
  } finally {
    for (let at = done - 1; at >= 0; at--) {
      if (saved[at]) define(list[at][0], list[at][1], saved[at]);
      else delete list[at][0][list[at][1]];
    }
  }
}

/** @param {() => unknown} fn */
const attempt = (fn) => {
  try {
    return { value: fn() };
  } catch (error) {
    return { error };
  }
};

/** The call throws exactly this error. @param {() => unknown} fn @param {Function} Kind @param {string} message */
function refuses(fn, Kind, message) {
  assert.throws(fn, (/** @type {any} */ error) => {
    assert.equal(error.constructor, Kind);
    assert.equal(error.message, message);
    return true;
  });
}

const scenario = () => ({
  mac: attempt(() =>
    listProfileShortcuts(PAGE, { platform: ' MacOS ', shortcuts: { 'turn-into': 'mod + shift + f5' } })),
  editor: attempt(() => listProfileShortcuts(PAGE, { scope: 'editor' })),
  typed: attempt(() => resolveShortcut(PAGE, ' control + k ')),
  snapshot: attempt(() => resolveShortcut(PAGE, { key: 'n', altKey: true, shiftKey: true })),
  byId: attempt(() => resolveShortcut(PAGE, { id: 'turn-into' })),
  conflicts: attempt(() => detectShortcutConflicts([row('a'), row('b', 'Ctrl+K'), row('a'), row('c', null)])),
  scope: attempt(() => listProfileShortcuts(PAGE, /** @type {any} */ ({ scope: 'nope' }))),
  chord: attempt(() => listProfileShortcuts(PAGE, { shortcuts: { [PALETTE]: 'Ctrl+' } })),
  list: attempt(() => detectShortcutConflicts(/** @type {any} */ ({}))),
  profile: attempt(() => listProfileShortcuts('constructor')),
});

/** @param {ReturnType<typeof scenario>} result @returns {Record<string, any>} */
const plain = (result) => Object.fromEntries(Object.entries(result).map(([name, { value, error }]) =>
  [name, error ? `${error.constructor === SavedTypeError ? 'TypeError' : error.constructor === SavedRangeError
    ? 'RangeError' : 'other'}: ${error.message}` : value]));

test('built-ins replaced after load change no list, route, conflict or error', () => {
  const boom = () => { throw new Error('tampered'); };
  /** @param {any} obj @param {PropertyKey[]} keys @returns {[any, PropertyKey, PropertyDescriptor][]} */
  const throwers = (obj, keys) => keys.map((key) => [obj, key, { value: boom, writable: true, configurable: true }]);
  /** @param {any[]} list @returns {[any, PropertyKey, PropertyDescriptor][]} */
  const patches = (list) => list;
  const tamper = [
    ...throwers(Object, ['getOwnPropertyDescriptor', 'defineProperty', 'hasOwn', 'freeze', 'keys', 'entries']),
    ...throwers(Reflect, ['apply', 'construct', 'ownKeys']),
    ...throwers(Array, ['isArray']), ...throwers(Number, ['isSafeInteger']),
    ...throwers(Array.prototype, ['push', 'filter', 'map', 'find', 'some', 'includes', 'join', 'pop', Symbol.iterator]),
    ...throwers(String.prototype, ['trim', 'toLowerCase', 'toUpperCase', 'split', 'slice', 'indexOf', Symbol.split]),
    ...throwers(RegExp.prototype, ['exec', 'test', Symbol.split]),
    ...throwers(Set.prototype, ['has', 'add']), ...throwers(Map.prototype, ['get', 'has', 'set']),
    ...throwers(Function.prototype, ['call', 'apply', 'bind']),
    ...throwers(globalThis, ['TypeError', 'RangeError', 'Number']),
    ...patches([[Array.prototype, '0', { get: boom, set: boom, configurable: true }],
      [Array.prototype, 'length', { value: 7 }]]),
  ];
  const lengthBefore = describe(Array.prototype, 'length');
  const clean = plain(scenario());
  const tampered = plain(patched(tamper, scenario));
  assert.deepEqual(describe(Array.prototype, 'length'), lengthBefore);
  assert.equal(String.prototype.trim, describe(String.prototype, 'trim').value);
  assert.equal(' a '.trim(), 'a');

  assert.deepEqual(clean.mac.find((/** @type {any} */ b) => b.commandId === 'turn-into').shortcut, 'Shift+Meta+F5');
  assert.equal(clean.editor.length, 4);
  assert.equal(clean.typed.commandId, PALETTE);
  assert.equal(clean.snapshot.commandId, 'new-field');
  assert.equal(clean.byId.shortcut, 'Alt+Shift+T');
  assert.deepEqual(clean.conflicts, [{ profileId: PAGE, scope: 'shell', shortcut: 'Ctrl+K', commandIds: ['a', 'b'] }]);
  assert.equal(clean.scope, 'RangeError: Unknown shortcut scope');
  assert.equal(clean.chord, 'TypeError: Invalid shortcut binding');
  assert.equal(clean.list, 'TypeError: Expected a shortcut binding list');
  assert.equal(clean.profile, 'RangeError: Unknown shell profile');
  assert.deepEqual(tampered, clean);
  for (const name of ['mac', 'editor', 'conflicts']) assert.equal(Object.isFrozen(tampered[name]), true);
});

test('a throwing or revoked proxy is refused as data with the module\'s own error', () => {
  const trap = () => { throw new Error('trap'); };
  /** @param {object} target @returns {any} */
  const hostile = (target) => new Proxy(target, { getOwnPropertyDescriptor: trap, ownKeys: trap, get: trap });
  const { proxy: revoked, revoke } = Proxy.revocable([], {});
  revoke();
  refuses(() => resolveShortcut(PAGE, hostile({ key: 'k' })), SavedTypeError, 'Expected an own data property for id');
  refuses(() => listProfileShortcuts(PAGE, hostile({})), SavedTypeError, 'Expected an own data property for platform');
  refuses(() => listProfileShortcuts(PAGE, { shortcuts: hostile({}) }), SavedTypeError,
    `Expected an own data property for ${PALETTE}`);
  refuses(() => detectShortcutConflicts(hostile([])), SavedTypeError, 'Expected a shortcut binding list');
  refuses(() => detectShortcutConflicts(/** @type {any} */ (revoked)), SavedTypeError,
    'Expected a shortcut binding list');
  refuses(() => detectShortcutConflicts([hostile(row('a'))]), SavedTypeError,
    'Expected an own data property for profileId');
});

test('a binding list has only its length and each index below it, as own enumerable keys', () => {
  const hidden = [row('a'), row('b', 'Ctrl+K')];
  define(hidden, '1', { enumerable: false });
  refuses(() => detectShortcutConflicts(hidden), SavedTypeError, 'Expected an own shortcut binding');
  const unlisted = new Proxy([row('a'), row('b', 'Ctrl+K')], { ownKeys: () => ['length'] });
  refuses(() => detectShortcutConflicts(unlisted), SavedTypeError, 'Expected an own shortcut binding');
  const long = [row('a')];
  long.length = 2 ** 32 - 1;
  refuses(() => detectShortcutConflicts(long), SavedTypeError, 'Expected an own shortcut binding');

  // A proxy may report a writable length of 0 over two rows; the indices past it are not hidden.
  const short = new Proxy([row('a'), row('b', 'Ctrl+K')], {
    getOwnPropertyDescriptor: (target, key) => key === 'length'
      ? { value: 0, writable: true, enumerable: false, configurable: false } : describe(target, key),
  });
  refuses(() => detectShortcutConflicts(short), SavedTypeError, 'Expected a shortcut binding list');
  for (const extra of [{ note: 1 }, { [Symbol('mark')]: 2 }]) {
    const marked = Object.assign([row('a'), row('b', 'Ctrl+K')], extra);
    refuses(() => detectShortcutConflicts(marked), SavedTypeError, 'Expected a shortcut binding list');
  }
  assert.deepEqual(detectShortcutConflicts([row('a'), row('b', 'Ctrl+K')]),
    [{ profileId: PAGE, scope: 'shell', shortcut: 'Ctrl+K', commandIds: ['a', 'b'] }]);
});
