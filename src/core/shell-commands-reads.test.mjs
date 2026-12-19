import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './shell-commands.js';
import { shellReader } from './shell-commands-read.js';

// Hostile and loosely typed input is the point here, so the verbs are called untyped.
const { checkShortcutConflicts, planShellCommand, resolveShellCommands } = /** @type {Record<string, Function>} */ (
  /** @type {unknown} */ (typed));
const PAGE = 'page-builder';
const UNREAD = /^TypeError: Unreadable shell command data$/;
const refusal = { ok: false, reason: 'shell-data' };
const context = () => ({
  section: { id: 's1', blocks: [{ id: 'hero', type: 'heading', heading: 'Welcome' }] },
  selection: { section: 's1', ids: ['hero'] },
  doc: { _rev: 'r7', page: { title: 'Published title' } },
  schema: { type: 'page', fields: [{ name: 'page.title', type: 'string', title: 'Page title' },
    { name: 'summary', type: 'text', title: 'Summary' }] },
  shortcuts: { 'turn-into': 'Ctrl+Shift+K', 'inspect-taste': 'ctrl+shift+k' },
});
const palette = (/** @type {unknown} */ ctx, surface = 'web') => resolveShellCommands(PAGE, surface, ctx);
const plan = (/** @type {unknown} */ ctx, /** @type {unknown} */ trigger, /** @type {unknown} */ input) =>
  planShellCommand(PAGE, 'web', ctx, trigger, input);
const BIND = { id: 'bind-field' }, TURN = { id: 'turn-into' }, NEW = { id: 'new-field' };
const clean = () => ({ palette: palette(context(), 'email'), bind: plan(context(), BIND, { field: 'summary' }),
  turn: plan(context(), TURN, { type: 'paragraph', map: { heading: 'text' } }), create: plan(context(), NEW),
  key: plan(context(), { shortcut: 'alt+shift+t' }, { type: 'quote' }) });

/** @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => unknown} read */
function lured(proto, key, value, read) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true });
  try { return read(); } finally { delete proto[key]; }
}

test('a key planted on Object.prototype never reaches a reason, a choice or an intent', () => {
  const before = clean();
  const lures = { section: { id: 's1', blocks: [] }, selection: null, ids: ['x', 'y'], readOnly: true,
    locked: true, shortcuts: { 'new-field': 'k' }, choices: ['planted'],
    tasteStage: 3, id: 'planted', newField: { label: '' }, map: { label: 'text' }, field: 'summary',
    fallback: 7, _rev: 'planted', inspector: false, fieldBinding: false, fields: [], bindingModes: [] };
  for (const [key, value] of Object.entries(lures))
    assert.deepEqual(lured(Object.prototype, key, value, clean), before, key);
});

test('an index or length planted on Array.prototype is no item, and a hole is unreadable', () => {
  const before = clean();
  assert.deepEqual(lured(Array.prototype, 0, { id: 'hero', type: 'heading' }, clean), before);
  const holed = context();
  holed.section.blocks = [, holed.section.blocks[0]];
  assert.throws(() => palette(holed), UNREAD);
  assert.deepEqual(lured(Array.prototype, 0, { id: 'hero', type: 'heading' }, () => plan(holed, BIND)), refusal);
});

test('a getter never runs, on any key: string or symbol, enumerable or not', () => {
  let runs = 0;
  const getter = () => { runs += 1; return 'hero'; };
  const cases = [
    Object.defineProperty(context(), 'section', { get: getter, enumerable: true }),
    Object.defineProperty(context(), 'hidden', { get: getter, enumerable: false }),
    Object.defineProperty(context(), Symbol('lure'), { get: getter, enumerable: true }),
    Object.defineProperty(context(), Symbol('hidden'), { get: getter, enumerable: false }),
  ];
  const deep = context();
  Object.defineProperty(deep.section.blocks[0], 'id', { get: getter, enumerable: true });
  for (const ctx of [...cases, deep]) {
    assert.throws(() => palette(ctx), UNREAD);
    assert.deepEqual(plan(ctx, BIND, { field: 'summary' }), refusal);
  }
  assert.deepEqual(plan(context(), { get id() { runs += 1; return 'bind-field'; } }), refusal);
  assert.deepEqual(plan(context(), BIND, { get field() { runs += 1; return 'summary'; } }), refusal);
  assert.throws(() => checkShortcutConflicts([{ get id() { runs += 1; return 'a'; } }]), TypeError);
  assert.equal(runs, 0);
});

test('every own slot is read: non-enumerable and symbol data still count toward the copy', () => {
  const reader = shellReader(), symbol = Symbol('note');
  const source = Object.defineProperty({ [symbol]: { deep: 1 } }, 'hidden', { value: 'kept', enumerable: false });
  const copy = /** @type {Record<PropertyKey, unknown>} */ (reader.read(source));
  assert.notEqual(copy, source);
  assert.deepEqual(Reflect.ownKeys(copy), ['hidden', symbol]);
  assert.deepEqual(Object.getOwnPropertyDescriptor(copy, 'hidden'),
    { value: 'kept', writable: false, enumerable: false, configurable: false });
  assert.deepEqual(copy[symbol], { deep: 1 });
  assert.notEqual(copy[symbol], source[symbol]);
  const cyclic = { [symbol]: {} };
  Object.defineProperty(cyclic[symbol], 'back', { value: cyclic, enumerable: false });
  const fresh = shellReader();
  assert.equal(fresh.read(cyclic), fresh.unread);
});

test('a proxy is read through its descriptors only: no get trap runs, and a throwing trap is unreadable', () => {
  let gets = 0;
  /** @param {object} value */
  const watched = (value) => new Proxy(value, { get(target, key) { gets += 1; return Reflect.get(target, key); } });
  const ctx = context();
  const proxied = { ...ctx, section: watched({ id: 's1', blocks: watched([watched(ctx.section.blocks[0])]) }),
    schema: watched(ctx.schema), shortcuts: watched(ctx.shortcuts) };
  assert.deepEqual(palette(watched(proxied), 'email'), clean().palette);
  assert.deepEqual(plan(watched(proxied), watched(BIND), watched({ field: 'summary' })), clean().bind);
  assert.equal(gets, 0);
  for (const trap of ['ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf']) {
    const hostile = { ...context(), doc: new Proxy({ a: 1 }, { [trap]() { throw new Error('trap'); } }) };
    assert.throws(() => palette(hostile), UNREAD, trap);
    assert.deepEqual(plan(hostile, BIND), refusal, trap);
  }
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.deepEqual(plan({ ...context(), doc: proxy }, BIND), refusal);
});

test('a callable proxy, a function or a class instance is refused before any trap', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps += 1; return undefined; } });
  const callable = new Proxy(function shell() {}, handler);
  for (const value of [callable, () => 'web', new (class Shell {})(), new Map(), new Date(0)]) {
    assert.deepEqual(plan({ ...context(), doc: value }, BIND), refusal);
    assert.throws(() => resolveShellCommands(value, 'web', {}), UNREAD);
    assert.throws(() => checkShortcutConflicts(value), TypeError);
  }
  assert.equal(traps, 0);
});

test('one reader remembers a failure: the same failing proxy is described once however often it is read', () => {
  let traps = 0;
  const failing = new Proxy({}, { ownKeys() { traps += 1; throw new Error('trap'); } });
  const reader = shellReader();
  assert.equal(reader.read(failing), reader.unread);
  assert.equal(reader.read(failing), reader.unread);
  assert.equal(reader.read({ again: failing }), reader.unread);
  assert.equal(traps, 1);
  assert.deepEqual(plan({ ...context(), doc: failing, schema: { fields: [failing] } }, BIND, { map: failing }),
    refusal);
  assert.equal(traps, 2);
});

test('the memo comes first: a proxy revoked after its first read still reads as its copy', () => {
  const { proxy, revoke } = Proxy.revocable({ id: 'hero', type: 'heading' }, {});
  const reader = shellReader();
  const first = reader.read(proxy);
  revoke();
  assert.equal(reader.read(proxy), first);
  assert.equal(/** @type {unknown[]} */ (reader.read([proxy]))[0], first);
  assert.deepEqual(first, { id: 'hero', type: 'heading' });
  let described = 0;
  const shared = new Proxy({ heading: 'text' },
    { ownKeys(target) { described += 1; return Reflect.ownKeys(target); } });
  plan({ ...context(), shortcuts: shared, doc: { _rev: 'r7', shared } }, TURN, { type: 'paragraph', map: shared });
  assert.equal(described, 1);
});

test('tampered built-ins never change a palette or an intent', () => {
  const shortcuts = { 'turn-into': ' SHIFT + Control + K ', 'switch-surface:web': 'x+y' };
  const ctx = () => ({ ...context(), shortcuts });
  const run = () => ({ palette: resolveShellCommands('word-doc', 'web', ctx()),
    key: planShellCommand('word-doc', 'web', ctx(), { shortcut: 'ctrl+shift+k' }, { type: 'quote' }).ok,
    conflicts: checkShortcutConflicts([{ id: 'a', enabled: true, shortcut: 'cmd+k' },
      { id: 'b', enabled: true, shortcut: 'Meta + K' }]) });
  const before = run();
  const patches = /** @type {[object, PropertyKey][]} */ ([
    [RegExp.prototype, 'exec'], [RegExp.prototype, 'test'], [RegExp.prototype, Symbol.split],
    [String.prototype, 'split'], [String.prototype, 'toLowerCase'], [String.prototype, 'trim'],
    [Array.prototype, 'includes'], [Array.prototype, 'filter'], [Array.prototype, 'map'], [Array.prototype, 'find'],
    [Array.prototype, 'push'], [Array.prototype, 'pop'], [Array.prototype, 'join'], [Array.prototype, Symbol.iterator],
    [Set.prototype, 'add'], [Map.prototype, 'get'], [Object, 'keys'], [Object, 'hasOwn'], [Array, 'isArray'],
    [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'], [WeakMap.prototype, 'get']]);
  for (const [owner, key] of patches) {
    const saved = Object.getOwnPropertyDescriptor(owner, key);
    Object.defineProperty(owner, key, { ...saved, value: () => { throw new Error(`tampered ${String(key)}`); } });
    let after;
    try { after = run(); } finally { Object.defineProperty(owner, key, saved); }
    assert.deepEqual(after, before, String(key));
  }
});
