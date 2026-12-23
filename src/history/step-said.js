// What Undo or Redo would do, said in the present tense for its tooltip and its accessible description. A step's
// label is what was done ('Edited Heading “Harbour notes”', labels.js keeps it); the button says what it will do:
// "Undo: edit to Heading “Harbour notes”", "Redo: delete Paragraph “Shapes snap…”". A label that does not open with a
// verb it knows, such as an agent's name, is said as it is: "Undo: copy-agent".
// Only a string is a label or a title: an object or proxy is never coerced, so no getter, trap or toString runs. A
// verb is the catalog's own key, so 'constructor' or a verb planted on Object.prototype is said as it is. The
// built-ins it leans on are taken at load and matches are read by index, so a page that later replaces a String,
// RegExp or Object member or the array iterator changes nothing Undo or Redo says.
import { titleOf } from './labels.js';

/** @typedef {'undo' | 'redo'} Side */

const apply = Reflect.apply, freeze = Object.freeze, hasOwn = Object.hasOwn;
const exec = RegExp.prototype.exec, trim = String.prototype.trim, includes = String.prototype.includes;

const VERBS = /** @type {Readonly<Record<string, string>>} */ (apply(freeze, undefined, [{
  Edit: 'edit', Edited: 'edit', Typed: 'typing', Deleted: 'delete', Moved: 'move', Resized: 'resize',
  Inserted: 'insert', Duplicated: 'duplicate', Added: 'add', Removed: 'remove', Changed: 'change', Renamed: 'rename',
  Bound: 'bind', Unbound: 'unbind', Filled: 'fill', Stopped: 'stop', Restored: 'restore', Replaced: 'replace',
  Cleared: 'clear', Turned: 'turn', Followed: 'follow',
}]));

// A label's first word and what follows it; a title's side and its label.
const OPENING = /^(\S+)([\s\S]*)$/;
const TITLE = /^(Undo|Redo)(?: ([\s\S]*))?$/;

/** The present-tense verb for `word`, or undefined unless it is the catalog's own key. @param {unknown} word */
const verbOf = (word) => typeof word === 'string' && apply(hasOwn, undefined, [VERBS, word])
  ? VERBS[word] : undefined;

/** Whether `word` opens a step's label as a verb the editor knows ('Moved', 'Deleted'). @param {unknown} word */
export const isStepVerb = (word) => verbOf(word) !== undefined;

/** What Undo (or Redo) would do: "Undo: move Heading “Welcome”", or plain "Undo" when the step has no label.
 * @param {Side} side @param {string} label */
export function saidOf(side, label) {
  const verb = titleOf(side, '');
  if (typeof label !== 'string') return verb;
  /** @type {string} */ const words = apply(trim, label, []);
  /** @type {RegExpExecArray | null} */ const match = apply(exec, OPENING, [words]);
  if (match === null) return verb;
  /** @type {string} */ const past = match[1], rest = match[2];
  const now = verbOf(past);
  if (now === undefined) return `${verb}: ${words}`;
  return `${verb}: ${now}${now === 'edit' && apply(includes, rest, ['“']) ? ' to' : ''}${rest}`;
}

/** A titleOf() title said as saidOf() says it: "Undo Edited Heading “Welcome”" as "Undo: edit to Heading “Welcome”".
 * @param {string} title */
export function sayTitle(title) {
  /** @type {RegExpExecArray | null} */
  const match = typeof title === 'string' ? apply(exec, TITLE, [title]) : null;
  if (match === null) return saidOf('undo', '');
  /** @type {string | undefined} */ const label = match[2];
  return saidOf(match[1] === 'Redo' ? 'redo' : 'undo', label === undefined ? '' : label);
}
