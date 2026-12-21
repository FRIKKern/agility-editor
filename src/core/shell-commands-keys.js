// Shortcut chords for shell-commands.js: one canonical spelling per chord, and conflicts between enabled rows. It
// reads only strings and rows the caller's reader already copied, with every built-in taken at load.

import { append, own, sizeOf } from './shell-commands-read.js';

const GLOBAL = globalThis, apply = GLOBAL.Reflect.apply, StringProto = GLOBAL.String.prototype;
const toLowerCase = StringProto.toLowerCase, trim = StringProto.trim, indexOfText = StringProto.indexOf;
const slice = StringProto.slice, exec = GLOBAL.RegExp.prototype.exec;

const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'];
const ALIASES = { __proto__: null, control: 'ctrl', option: 'alt', cmd: 'meta', command: 'meta' };
const KEY = /^(?:[^\s\p{C}]|[a-z][a-z0-9]*)$/u;

/** Whether `name` is a modifier. @param {string} name */
const modifier = (name) => name === 'ctrl' || name === 'alt' || name === 'shift' || name === 'meta';

/** The parts of `text` between its `+` signs, each trimmed as `\s*\+\s*` cut them. @param {string} text */
function parts(text) {
  /** @type {string[]} */ const out = [];
  let at = 0;
  for (;;) {
    const plus = apply(indexOfText, text, ['+', at]);
    const end = plus < 0 ? text.length : plus;
    append(out, apply(trim, apply(slice, text, [at, end]), []));
    if (plus < 0) return out;
    at = plus + 1;
  }
}

/** The canonical chord `shortcut` spells, or null. @param {unknown} shortcut @returns {string | null} */
export function chord(shortcut) {
  if (typeof shortcut !== 'string') return null;
  const names = parts(apply(trim, apply(toLowerCase, shortcut, []), []));
  const seen = { __proto__: null };
  let key = '';
  for (let i = 0; i < names.length; i++) {
    const name = names[i], alias = ALIASES[name], part = typeof alias === 'string' ? alias : name;
    if (i === names.length - 1) key = part;
    else if (!modifier(part) || seen[part] === true) return null;
    else seen[part] = true;
  }
  if (apply(exec, KEY, [key]) === null || modifier(key)) return null;
  let out = '';
  for (let i = 0; i < MODIFIERS.length; i++) if (seen[MODIFIERS[i]] === true) out += `${MODIFIERS[i]}+`;
  return out + key;
}

/** Conflicts between enabled rows, in row order. `rows` is a list of copied or built rows.
 * @param {unknown} rows @returns {{ shortcut: string, commandIds: unknown[] }[]} */
export function conflicts(rows) {
  /** @type {Record<string, unknown[]>} */ const groups = { __proto__: null };
  /** @type {string[]} */ const order = [];
  const size = sizeOf(rows);
  for (let i = 0; i < size; i++) {
    const row = own(rows, i), key = chord(own(row, 'shortcut'));
    if (!own(row, 'enabled') || !key) continue;
    if (groups[key] === undefined) {
      groups[key] = [];
      append(order, key);
    }
    append(groups[key], own(row, 'id'));
  }
  /** @type {{ shortcut: string, commandIds: unknown[] }[]} */ const out = [];
  for (let i = 0; i < order.length; i++) {
    const commandIds = groups[order[i]];
    if (commandIds.length > 1) append(out, { shortcut: order[i], commandIds });
  }
  return out;
}
