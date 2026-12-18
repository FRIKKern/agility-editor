// Shortcuts per shell profile, read as own data. Built-ins are taken at load, called through the saved Reflect.apply.
import { SHELL_PROFILES } from './shell-profile.js';

/** @typedef {import('./shell-profile.js').ShellId} ShellId */
/** @typedef {'shell' | 'editor'} Scope */
/** @typedef {{ platform?: string }} PlatformOptions */
/** @typedef {PlatformOptions & { scope?: Scope, shortcuts?: Readonly<Record<string, string | null>> }} Options */
/** @typedef {Readonly<{ profileId: ShellId, scope: Scope, commandId: string, shortcut: string | null }>} Binding */
/** @typedef {Readonly<{
 *   profileId: ShellId, scope: Scope, shortcut: string, commandIds: readonly string[] }>} Conflict */

const GLOBAL = globalThis;
const { apply, construct, ownKeys } = Reflect;
const { getOwnPropertyDescriptor: describe, defineProperty: define, hasOwn, freeze } = Object;
const isArray = Array.isArray, isSafe = Number.isSafeInteger, exec = RegExp.prototype.exec;
const { TypeError: TypeErr, RangeError: RangeErr, Number: toNumber } = GLOBAL;
const { trim, toLowerCase, toUpperCase, slice, indexOf } = String.prototype;

const run = (fn, ...args) => apply(fn, undefined, args), call = (fn, self, ...args) => apply(fn, self, args);
const fail = (Kind, message) => { throw construct(Kind, [message]); };
const clean = (text) => call(toLowerCase, call(trim, text));
const seal = (value) => run(freeze, value);
// Appends past any setter on Array.prototype.
const put = (list, value) =>
  run(define, list, list.length, { __proto__: null, value, writable: true, enumerable: true, configurable: true });

const CTRL = 1, META = 8, MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];
const FLAGS = ['ctrlKey', 'altKey', 'shiftKey', 'metaKey'];
const ALIASES = { __proto__: null, ctrl: 1, control: 1, alt: 2, option: 2, shift: 4, meta: 8, cmd: 8, command: 8 };
const PLATFORMS = { __proto__: null, mac: META, macos: META, darwin: META, windows: CTRL, win32: CTRL, linux: CTRL };
const KEYS = { __proto__: null, esc: 'Escape', '+': 'Plus' };
const NAMES = 'Escape Enter Tab Space Backspace Delete Insert Home End PageUp PageDown ArrowUp ArrowDown ArrowLeft';
for (const key of `${NAMES} ArrowRight Plus`.split(' ')) KEYS[clean(key)] = key;
const LETTER = /^(?:[a-z]|f(?:[1-9]|1\d|2[0-4]))$/, SINGLE = /^[^\s\p{C}]$/u;

// A non-list object; a revoked proxy is none.
function isRecord(value) {
  try { return value !== null && typeof value === 'object' && !run(isArray, value); } catch { return false; }
}

// Own data or undefined (with `listed`, enumerable only); a getter or a throwing trap is refused.
function ownData(record, key, listed = false) {
  let entry = null;
  try { entry = run(describe, record, key); } catch {}
  if (entry === undefined) return undefined;
  if (entry === null || !run(hasOwn, entry, 'value')) fail(TypeErr, `Expected an own data property for ${key}`);
  return listed && entry.enumerable !== true ? undefined : entry.value;
}

function primaryModifier(options) {
  if (!isRecord(options)) fail(TypeErr, 'Expected shortcut options');
  const platform = ownData(options, 'platform');
  if (platform === undefined) return CTRL;
  return PLATFORMS[typeof platform === 'string' ? clean(platform) : ''] ?? fail(RangeErr, 'Unknown shortcut platform');
}

function readScope(scope) {
  if (scope === undefined || scope === 'shell' || scope === 'editor') return scope;
  fail(RangeErr, 'Unknown shortcut scope');
}

function profileOf(id) {
  if (typeof id !== 'string' || !run(hasOwn, SHELL_PROFILES, id)) fail(RangeErr, 'Unknown shell profile');
  return SHELL_PROFILES[id];
}

function canonicalKey(key) {
  if (key === ' ') return 'Space';
  const name = clean(key);
  if (KEYS[name] !== undefined) return KEYS[name];
  if (call(exec, LETTER, name) !== null) return call(toUpperCase, name);
  return call(exec, SINGLE, name) !== null ? name : null;
}

// Ctrl, Alt, Shift, Meta order.
function chord(bits, key) {
  let text = '';
  for (let at = 0; at < 4; at++) if (bits & (1 << at)) text += `${MODIFIERS[at]}+`;
  return text + key;
}

function canonicalShortcut(input, primary) {
  if (typeof input !== 'string') return null;
  const text = call(trim, input);
  let bits = 0, from = 0;
  for (let at; (at = call(indexOf, text, '+', from)) !== -1; from = at + 1) {
    const name = clean(call(slice, text, from, at));
    const bit = name === 'mod' ? primary : ALIASES[name];
    if (!bit || bits & bit) return null;
    bits |= bit;
  }
  const key = canonicalKey(call(slice, text, from));
  return key ? chord(bits, key) : null;
}

function configuredShortcut(value, primary) {
  if (value === null) return null;
  return canonicalShortcut(value, primary) ?? fail(TypeErr, 'Invalid shortcut binding');
}

function profileBindings(profileId, primary, overrides, scope) {
  const { id, capabilities: can, previewTargets: targets } = profileOf(profileId);
  if (overrides !== undefined && !isRecord(overrides)) fail(TypeErr, 'Expected shortcut overrides');
  const bindings = [];
  const add = (commandId, kind, fallback = null) => {
    const value = overrides === undefined ? undefined : ownData(overrides, commandId);
    const shortcut = configuredShortcut(value === undefined ? fallback : value, primary);
    if (scope === undefined || scope === kind) put(bindings, seal({ profileId: id, scope: kind, commandId, shortcut }));
  };
  add('open-command-palette', 'shell', 'Mod+K');
  if (can.inlineNewField) add('new-field', 'editor', 'Alt+Shift+N');
  if (can.fieldBinding) add('bind-field', 'editor'), add('unbind-field', 'editor');
  add('turn-into', 'editor', 'Alt+Shift+T');
  let other = false;
  for (let at = 0; at < targets.length; at++) other ||= targets[at] !== 'web';
  if (can.inspector && other) add('inspect-taste', 'shell', 'Alt+Shift+I');
  for (let at = 0; at < targets.length; at++) add(`switch-surface:${targets[at]}`, 'shell');
  return bindings;
}

/** Bindings in palette order; a null override clears one, Mod is Ctrl with no platform.
 * @param {string} profileId @param {Options} [options] @returns {readonly Binding[]} */
export function listProfileShortcuts(profileId, options = {}) {
  const primary = primaryModifier(options), scope = readScope(ownData(options, 'scope'));
  return seal(profileBindings(profileId, primary, ownData(options, 'shortcuts'), scope));
}

function snapshotShortcut(trigger, key) {
  const name = typeof key === 'string' ? canonicalKey(key) : null;
  if (!name) return null;
  let bits = 0;
  for (let at = 0; at < 4; at++) {
    const value = ownData(trigger, FLAGS[at]);
    if (value !== undefined && typeof value !== 'boolean') return null;
    if (value) bits |= 1 << at;
  }
  return chord(bits, name);
}

/** A chord, key snapshot or palette id; editor keys win over shell keys.
 * @param {string} profileId @param {unknown} trigger @param {Options} [options] @returns {Binding | null} */
export function resolveShortcut(profileId, trigger, options = {}) {
  const primary = primaryModifier(options), scope = readScope(ownData(options, 'scope')) ?? 'editor';
  const bindings = profileBindings(profileId, primary, ownData(options, 'shortcuts'));
  let shortcut = canonicalShortcut(trigger, primary);
  if (isRecord(trigger)) {
    const id = ownData(trigger, 'id'), given = ownData(trigger, 'shortcut'), key = ownData(trigger, 'key');
    if (+(id !== undefined) + +(given !== undefined) + +(key !== undefined) !== 1) return null;
    if (id !== undefined) {
      for (let at = 0; at < bindings.length; at++) if (bindings[at].commandId === id) return bindings[at];
      return null;
    }
    shortcut = given === undefined ? snapshotShortcut(trigger, key) : canonicalShortcut(given, primary);
  }
  // null: none yet, false: several.
  let local = null, shell = null;
  for (let at = 0; shortcut && at < bindings.length; at++) {
    const row = bindings[at];
    if (row.shortcut !== shortcut) continue;
    if (row.scope === scope) local = local === null ? row : false;
    else if (row.scope === 'shell') shell = shell === null ? row : false;
  }
  return (local === null ? shell : local) || null;
}

// The own length, once every index below it is an own key.
function listLength(list) {
  let length, keys;
  try { if (run(isArray, list)) length = run(describe, list, 'length').value, keys = run(ownKeys, list); } catch {}
  const ok = keys && run(isSafe, length) && length >= 0 && length <= 2 ** 32 - 1;
  if (!ok) fail(TypeErr, 'Expected a shortcut binding list');
  let count = 0;
  for (let at = 0; at < keys.length; at++) {
    const key = keys[at], index = typeof key === 'string' ? run(toNumber, key) : -1;
    if (run(isSafe, index) && index >= 0 && index < length && `${index}` === key) count++;
  }
  return count === length ? length : fail(TypeErr, 'Expected an own shortcut binding');
}

/** Distinct commands on one chord in one profile and scope, in input order.
 * @param {readonly Binding[]} bindings @param {PlatformOptions} [options] @returns {readonly Conflict[]} */
export function detectShortcutConflicts(bindings, options = {}) {
  const primary = primaryModifier(options), length = listLength(bindings);
  const groups = { __proto__: null }, seen = { __proto__: null }, order = [], conflicts = [];
  for (let index = 0; index < length; index++) {
    const row = ownData(bindings, index, true);
    if (!isRecord(row)) fail(TypeErr, 'Expected an own shortcut binding');
    const { id: profileId } = profileOf(ownData(row, 'profileId'));
    const scope = readScope(ownData(row, 'scope')), commandId = ownData(row, 'commandId');
    if (!scope || typeof commandId !== 'string' || !commandId) fail(TypeErr, 'Invalid shortcut binding');
    const shortcut = configuredShortcut(ownData(row, 'shortcut'), primary), name = `${profileId}/${scope}/${shortcut}`;
    const pair = `${name}\n${commandId}`;
    if (shortcut === null || seen[pair]) continue;
    seen[pair] = true;
    if (!groups[name]) put(order, groups[name] = { profileId, scope, shortcut, commandIds: [] });
    put(groups[name].commandIds, commandId);
  }
  for (let at = 0; at < order.length; at++) {
    const group = order[at];
    if (group.commandIds.length > 1) put(conflicts, seal({ ...group, commandIds: seal(group.commandIds) }));
  }
  return seal(conflicts);
}
