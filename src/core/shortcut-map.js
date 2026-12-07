import { isRecord } from '../model/binding.js';
import { getShellProfile } from './shell-profile.js';

/** @typedef {import('./shell-profile.js').ShellId} ShellId */
/** @typedef {'shell' | 'editor'} Scope */
/** @typedef {{ platform?: string }} PlatformOptions */
/** @typedef {PlatformOptions & { scope?: Scope, shortcuts?: Readonly<Record<string, string | null>> }} Options */
/** @typedef {Readonly<{ profileId: ShellId, scope: Scope, commandId: string, shortcut: string | null }>} Binding */
/** @typedef {Readonly<{
 *   profileId: ShellId, scope: Scope, shortcut: string, commandIds: readonly string[]
 * }>} Conflict */

const KEY_FLAGS = [['Ctrl', 'ctrlKey'], ['Alt', 'altKey'], ['Shift', 'shiftKey'], ['Meta', 'metaKey']];
const MODIFIERS = KEY_FLAGS.map(([modifier]) => modifier);
const ALIASES = new Map([
  ['ctrl', 'Ctrl'], ['control', 'Ctrl'], ['alt', 'Alt'], ['option', 'Alt'], ['shift', 'Shift'],
  ['meta', 'Meta'], ['cmd', 'Meta'], ['command', 'Meta'],
]);
const KEYS = new Map([
  'Escape', 'Enter', 'Tab', 'Space', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Plus',
].map((key) => [key.toLowerCase(), key]));

/** @param {object} record @param {PropertyKey} key @returns {unknown} */
function ownData(record, key) {
  const entry = Object.getOwnPropertyDescriptor(record, key);
  if (!entry) return undefined;
  if (!Object.hasOwn(entry, 'value')) throw new TypeError(`Expected an own data property for ${String(key)}`);
  return entry.value;
}

/** @param {object} options */
function primaryModifier(options) {
  if (!isRecord(options)) throw new TypeError('Expected shortcut options');
  const platform = ownData(options, 'platform');
  if (platform === undefined) return 'Ctrl';
  const name = typeof platform === 'string' ? platform.trim().toLowerCase() : '';
  if (['mac', 'macos', 'darwin'].includes(name)) return 'Meta';
  if (['windows', 'win32', 'linux'].includes(name)) return 'Ctrl';
  throw new RangeError('Unknown shortcut platform');
}

/** @param {unknown} scope @returns {Scope | undefined} */
function readScope(scope) {
  if (scope === undefined) return undefined;
  if (scope === 'shell' || scope === 'editor') return scope;
  throw new RangeError('Unknown shortcut scope');
}

/** @param {string} key */
function canonicalKey(key) {
  if (key === ' ') return 'Space';
  const name = key.trim().toLowerCase();
  if (name === 'esc') return 'Escape';
  if (name === '+') return 'Plus';
  if (KEYS.has(name)) return KEYS.get(name);
  if (/^(?:[a-z]|f(?:[1-9]|1\d|2[0-4]))$/.test(name)) return name.toUpperCase();
  if (/^[^\s\p{C}]$/u.test(name)) return name;
  return null;
}

/** @param {unknown} input @param {string} primary */
function canonicalShortcut(input, primary) {
  if (typeof input !== 'string') return null;
  const parts = input.trim().split(/\s*\+\s*/);
  const key = canonicalKey(parts.pop());
  if (!key) return null;
  const modifiers = new Set();
  for (const part of parts) {
    const name = part.toLowerCase();
    const modifier = name === 'mod' ? primary : ALIASES.get(name);
    if (!modifier || modifiers.has(modifier)) return null;
    modifiers.add(modifier);
  }
  return [...MODIFIERS.filter((modifier) => modifiers.has(modifier)), key].join('+');
}

/** @param {unknown} value @param {string} primary */
function configuredShortcut(value, primary) {
  if (value === null) return null;
  const shortcut = canonicalShortcut(value, primary);
  if (!shortcut) throw new TypeError('Invalid shortcut binding');
  return shortcut;
}

/** @param {unknown} profileId @param {string} primary @param {unknown} overrides */
function profileBindings(profileId, primary, overrides) {
  const { id, capabilities, previewTargets } = getShellProfile(profileId);
  if (overrides !== undefined && !isRecord(overrides)) throw new TypeError('Expected shortcut overrides');
  /** @type {Binding[]} */ const bindings = [];

  /** @param {string} commandId @param {Scope} scope @param {string | null} [fallback] */
  function add(commandId, scope, fallback = null) {
    const value = overrides === undefined ? undefined : ownData(overrides, commandId);
    const shortcut = configuredShortcut(value === undefined ? fallback : value, primary);
    bindings.push(Object.freeze({ profileId: id, scope, commandId, shortcut }));
  }

  add('open-command-palette', 'shell', 'Mod+K');
  if (capabilities.inlineNewField) add('new-field', 'editor', 'Alt+Shift+N');
  if (capabilities.fieldBinding) {
    add('bind-field', 'editor');
    add('unbind-field', 'editor');
  }
  add('turn-into', 'editor', 'Alt+Shift+T');
  if (capabilities.inspector && previewTargets.some((target) => target !== 'web')) {
    add('inspect-taste', 'shell', 'Alt+Shift+I');
  }
  for (const target of previewTargets) add(`switch-surface:${target}`, 'shell');
  return bindings;
}

/** List bindings in palette order, including commands with no assigned key. A null override clears a binding.
 * Chords use Ctrl, Alt, Shift, Meta order. With no platform specified, Mod expands to Ctrl.
 * @param {string} profileId @param {Options} [options]
 */
export function listProfileShortcuts(profileId, options = {}) {
  const primary = primaryModifier(options);
  const scope = readScope(ownData(options, 'scope'));
  const bindings = profileBindings(profileId, primary, ownData(options, 'shortcuts'));
  return Object.freeze(scope === undefined ? bindings : bindings.filter((row) => row.scope === scope));
}

/** @param {object} trigger @param {unknown} key */
function snapshotShortcut(trigger, key) {
  if (typeof key !== 'string') return null;
  const name = canonicalKey(key);
  if (!name) return null;
  const modifiers = [];
  for (const [modifier, flag] of KEY_FLAGS) {
    const value = ownData(trigger, flag);
    if (value !== undefined && typeof value !== 'boolean') return null;
    if (value) modifiers.push(modifier);
  }
  return [...modifiers, name].join('+');
}

/**
 * Resolve a chord, a plain key snapshot, or a palette selection by id. Editor keys take precedence over shell keys.
 * Palette selections can address any listed command. Pass shell command ids to planShellCommand for context checks.
 * @param {string} profileId @param {unknown} trigger @param {Options} [options] @returns {Binding | null}
 */
export function resolveShortcut(profileId, trigger, options = {}) {
  const primary = primaryModifier(options);
  const scope = readScope(ownData(options, 'scope')) ?? 'editor';
  const bindings = profileBindings(profileId, primary, ownData(options, 'shortcuts'));
  let shortcut = canonicalShortcut(trigger, primary);
  if (isRecord(trigger)) {
    const id = ownData(trigger, 'id');
    const chord = ownData(trigger, 'shortcut');
    const key = ownData(trigger, 'key');
    if ([id, chord, key].filter((value) => value !== undefined).length !== 1) return null;
    if (id !== undefined) return bindings.find((row) => row.commandId === id) ?? null;
    shortcut = chord === undefined ? snapshotShortcut(trigger, key) : canonicalShortcut(chord, primary);
  }
  if (!shortcut) return null;
  const matches = bindings.filter((row) => row.shortcut === shortcut);
  const local = matches.filter((row) => row.scope === scope);
  const active = local.length ? local : matches.filter((row) => row.scope === 'shell');
  return active.length === 1 ? active[0] : null;
}

/** Group distinct commands bound to the same normalized chord in the same profile and scope, in input order.
 * @param {readonly Binding[]} bindings @param {PlatformOptions} [options] @returns {readonly Conflict[]}
 */
export function detectShortcutConflicts(bindings, options = {}) {
  const primary = primaryModifier(options);
  if (!Array.isArray(bindings)) throw new TypeError('Expected a shortcut binding list');
  /** @type {Map<string, { profileId: ShellId, scope: Scope, shortcut: string, commandIds: Set<string> }>} */
  const groups = new Map();
  for (let index = 0; index < bindings.length; index++) {
    const row = ownData(bindings, index);
    if (!isRecord(row)) throw new TypeError('Expected an own shortcut binding');
    const { id: profileId } = getShellProfile(ownData(row, 'profileId'));
    const scope = readScope(ownData(row, 'scope'));
    const commandId = ownData(row, 'commandId');
    if (!scope || typeof commandId !== 'string' || !commandId) throw new TypeError('Invalid shortcut binding');
    const shortcut = configuredShortcut(ownData(row, 'shortcut'), primary);
    if (shortcut === null) continue;

    const group = `${profileId}/${scope}/${shortcut}`;
    if (!groups.has(group)) groups.set(group, { profileId, scope, shortcut, commandIds: new Set() });
    groups.get(group).commandIds.add(commandId);
  }
  return Object.freeze([...groups.values()].filter(({ commandIds }) => commandIds.size > 1).map((group) =>
    Object.freeze({ ...group, commandIds: Object.freeze([...group.commandIds]) })));
}
